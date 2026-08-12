/**
 * Receive addresses you can give to anyone.
 *
 * The problem this solves: a meta-address is not something a normal sender can
 * pay. Freighter, an exchange withdrawal, a friend — all of them send to a plain
 * G… account address, and none of them will publish the announcement that
 * announcement-driven scanning needs to find the payment afterwards. A wallet
 * whose only receive surface is a meta-address cannot be paid by the world.
 *
 * So Kivuli mints the stealth address itself. Because WE choose the ephemeral
 * secret instead of a sender choosing it, we hold both halves: the address is an
 * ordinary Stellar account anyone can pay with an ordinary transfer, and we can
 * still reconstruct its signing key to move the money out. Nothing has to be
 * announced, and nothing has to be paid for.
 *
 * The ephemeral secret is derived from the wallet seed rather than randomly
 * generated, which is what keeps this recoverable: a wallet restored from its 12
 * words regenerates the same addresses at the same indices and finds the money
 * again. A random secret stored only on this device would be lost with it.
 *
 * Privacy is unchanged: each index produces an unrelated address, and the
 * derivation is opaque to anyone without the seed, so the addresses cannot be
 * linked to each other or to the meta-address.
 */

import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha2";
import type { ReceiveAddress } from "../lib/messages";
import { requireIkmHex } from "./keyring";
import { getMetaAddress } from "./opaque-session";
import { isValidScalar, stealthForEphemeral } from "./stealth";

const STATE_KEY = "kivuli:receive";

/**
 * Domain separation for the ghost-receive ladder. Changing this string changes
 * every address the wallet has ever handed out, stranding funds sent to the old
 * ones — it is part of the wallet's on-disk contract, not a tunable.
 */
const HKDF_INFO = "kivuli:ghost-receive:v1";
const HKDF_SALT = "kivuli:receive";

/**
 * The same construction for the ephemeral secrets of OUTGOING stealth payments.
 * Separately domained so the two ladders can never produce the same scalar, and
 * seed-derived for the same reason the receive ladder is: the alternative is
 * writing a private key to disk and hoping the announcement lands before
 * anything reads it.
 */
const SEND_HKDF_INFO = "kivuli:stealth-send:v1";

/**
 * How far past the last known-used index a restored wallet keeps looking before
 * concluding there is nothing more. Mirrors the gap limit an HD wallet uses:
 * addresses are handed out in order, so a run of untouched ones means the end.
 */
export const RECEIVE_GAP_LIMIT = 20;

/**
 * Unused addresses allowed to accumulate. Bounded well under RECEIVE_GAP_LIMIT
 * so a restore's gap-scan never gives up inside a run of untouched addresses and
 * miss the funded ones past it.
 */
const MAX_UNUSED = 10;

interface PersistedReceive {
  v: 1;
  /** Next index to mint. Only ever increases. */
  nextIndex: number;
  /** Every address handed out, oldest first. */
  addresses: ReceiveAddress[];
}

function emptyState(): PersistedReceive {
  return { v: 1, nextIndex: 0, addresses: [] };
}

async function readState(): Promise<PersistedReceive> {
  return (
    ((await chrome.storage.local.get(STATE_KEY))[STATE_KEY] as PersistedReceive) ?? emptyState()
  );
}

async function writeState(state: PersistedReceive): Promise<void> {
  await chrome.storage.local.set({ [STATE_KEY]: state });
}

/**
 * Serializes read-modify-write on the ladder, and fences writes against an
 * identity swap — the same two hazards the scan cache has. Without the lock a
 * mint that straddles a "mark used" write loses one of them; without the epoch a
 * long recovery can write the previous wallet's addresses back after an erase.
 */
let stateLock: Promise<unknown> = Promise.resolve();
let epoch = 0;

function withState<T>(fn: (state: PersistedReceive) => T | Promise<T>): Promise<T> {
  // Captured at CALL time, not inside the lock: a recovery walk takes minutes,
  // and reading the epoch only when its turn came would compare against a value
  // the erase had already bumped and moved past.
  const mine = epoch;
  const run = stateLock.then(async () => {
    const state = await readState();
    const result = await fn(state);
    if (mine === epoch) await writeState(state);
    return result;
  });
  stateLock = run.catch(() => {});
  return run;
}

/** Wallet erase / identity swap: these addresses belong to the previous seed. */
export async function clearReceiveState(): Promise<void> {
  epoch += 1;
  const run = stateLock.then(() => chrome.storage.local.remove(STATE_KEY));
  stateLock = run.catch(() => {});
  await run;
}

/**
 * The 32-byte ephemeral secret for one index. secp256k1 rejects zero and
 * anything at or above the curve order; HKDF makes that astronomically
 * unlikely, but "astronomically unlikely" is not "impossible", so a rejected
 * scalar walks to the next counter rather than throwing at the user.
 */
function ephemeralSecretFor(
  ikmHex: `0x${string}`,
  index: number,
  info: string = HKDF_INFO,
): Uint8Array {
  const ikm = hexToBytes(ikmHex);
  for (let attempt = 0; attempt < 8; attempt++) {
    const secret = hkdf(
      sha256,
      ikm,
      new TextEncoder().encode(HKDF_SALT),
      new TextEncoder().encode(`${info}:${index}:${attempt}`),
      32,
    );
    if (isValidScalar(secret)) return secret;
  }
  throw new Error("Could not derive a key for this index");
}

/**
 * The ephemeral secret for one outgoing stealth payment.
 *
 * Every send must use its OWN index. The ephemeral public key is published in
 * the announcement, so two payments sharing one would be visibly the same
 * sender — linking two recipients who have nothing else in common.
 */
export async function deriveSendEphemeral(index: number): Promise<Uint8Array> {
  return ephemeralSecretFor(await requireIkmHex(), index, SEND_HKDF_INFO);
}

const SEND_INDEX_KEY = "kivuli:send-index";

/** Claim the next send index. Monotonic, and never reused within a wallet. */
export async function nextSendIndex(): Promise<number> {
  // Serialized: two sends racing here would read the same value and publish the
  // same ephemeral public key, which links their two recipients on-chain.
  const run = stateLock.then(async () => {
    const current =
      ((await chrome.storage.local.get(SEND_INDEX_KEY))[SEND_INDEX_KEY] as number | undefined) ?? 0;
    await chrome.storage.local.set({ [SEND_INDEX_KEY]: current + 1 });
    return current;
  });
  stateLock = run.catch(() => {});
  return run;
}

/**
 * Restart the send counter somewhere it cannot collide with wherever the
 * previous device reached.
 *
 * Zero would be wrong: a restored wallet has the same seed, so index 0 derives
 * the ephemeral key an earlier send already published — and a repeated
 * ephemeral public key on-chain marks two unrelated recipients as paid by the
 * same person. Seconds-since-2026 is monotonic across restores and far past any
 * count of real sends, and the index is only ever an HKDF input, so a large one
 * costs nothing.
 */
export async function resetSendIndexForNewIdentity(): Promise<void> {
  const epochSeconds = Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 1000);
  await chrome.storage.local.set({ [SEND_INDEX_KEY]: Math.max(0, epochSeconds) });
}

/** Fresh wallet: nothing has ever been published, so start at the beginning. */
export async function clearSendIndex(): Promise<void> {
  await chrome.storage.local.remove(SEND_INDEX_KEY);
}

function hexToBytes(hex: string): Uint8Array {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToHex(bytes: Uint8Array): `0x${string}` {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return `0x${s}`;
}

/** Address + ephemeral material for one index, derived from the seed alone. */
export interface DerivedReceive {
  index: number;
  address: string;
  ephemeralPrivateKey: Uint8Array;
  ephemeralPublicKey: `0x${string}`;
}

export async function deriveReceiveAt(index: number): Promise<DerivedReceive> {
  const ikmHex = await requireIkmHex();
  const metaAddress = await getMetaAddress();
  const ephemeralPrivateKey = ephemeralSecretFor(ikmHex, index);
  // The same derivation a sender would run, with our own secret in place of a
  // random one — so the result is an ordinary stealth account, indistinguishable
  // on-chain from one a sender minted.
  const { stealthStellarAddress, ephemeralPubKey } = stealthForEphemeral(
    metaAddress,
    ephemeralPrivateKey,
  );
  return {
    index,
    address: stealthStellarAddress,
    ephemeralPrivateKey,
    ephemeralPublicKey: bytesToHex(ephemeralPubKey),
  };
}

/** Every address handed out so far, for the scanner to watch. */
export async function listReceiveAddresses(): Promise<ReceiveAddress[]> {
  return (await readState()).addresses;
}

/**
 * The address to show on Receive: the newest one nothing has arrived at yet, or
 * a freshly minted one. Reusing an untouched address is deliberate — minting on
 * every glance would spray the ladder with gaps and make a restore's gap-scan
 * give up before reaching the funded ones.
 */
export async function currentReceiveAddress(): Promise<ReceiveAddress> {
  const state = await readState();
  const unused = state.addresses.filter((a) => !a.used);
  const newest = unused[unused.length - 1];
  if (newest) return newest;
  return mintReceiveAddress();
}

/**
 * Mint the next address.
 *
 * Capped only to keep a restore's gap-scan viable — every unused address is a
 * gap it has to look past. At the cap this returns the NEWEST unused address
 * (the one already on screen) rather than an older one: an address that was
 * shown to somebody must never be handed to somebody else, or their two
 * payments land on one address and are linked on-chain, which is the single
 * thing this wallet exists to prevent.
 */
export async function mintReceiveAddress(): Promise<ReceiveAddress> {
  const derived = await deriveNext();
  return withState((state) => {
    const unused = state.addresses.filter((a) => !a.used);
    if (unused.length >= MAX_UNUSED) return unused[unused.length - 1];
    if (!derived || derived.index < state.nextIndex) {
      // Another mint won the race and took our index; hand back what it made.
      const newest = state.addresses[state.addresses.length - 1];
      if (newest && !newest.used) return newest;
    }
    const entry: ReceiveAddress = {
      index: derived.index,
      address: derived.address,
      ephemeralPublicKey: derived.ephemeralPublicKey,
      createdAt: Date.now(),
      used: false,
    };
    state.addresses.push(entry);
    state.nextIndex = Math.max(state.nextIndex, derived.index + 1);
    return entry;
  });
}

/** Derive outside the lock: this is CPU work, and the lock guards storage. */
async function deriveNext(): Promise<DerivedReceive> {
  const { nextIndex } = await readState();
  return deriveReceiveAt(nextIndex);
}

/** Mark an address as having received something; it stops being offered. */
export async function markReceiveUsed(index: number): Promise<void> {
  await withState((state) => {
    const entry = state.addresses.find((a) => a.index === index);
    if (entry) entry.used = true;
  });
}

/**
 * Rebuild the ladder after a restore. The addresses live only on the device that
 * handed them out, so a restored wallet knows none of them — it walks indices
 * from zero, keeping every one that has ever been paid, and stops after
 * RECEIVE_GAP_LIMIT consecutive untouched addresses.
 *
 * `hasHistory` is injected so this stays testable and chain-agnostic: the caller
 * decides what "has ever been paid" costs (a balance read, a nonce, an indexer).
 */
export async function recoverReceiveLadder(
  hasHistory: (address: string) => Promise<boolean>,
): Promise<number> {
  const before = await readState();
  const known = new Set(before.addresses.map((a) => a.index));
  const found: ReceiveAddress[] = [];
  let index = 0;
  let gap = 0;
  let recovered = 0;
  let lastFunded = -1;

  while (gap < RECEIVE_GAP_LIMIT) {
    const derived = await deriveReceiveAt(index);
    const used = await hasHistory(derived.address);
    if (used) gap = 0;
    else gap += 1;

    if (!known.has(index)) {
      // Adopted whether or not it has been paid. An index below the last funded
      // one may well have been handed to someone who has not paid YET, and the
      // only two ways to treat it are both wrong if we drop it: unwatched, so
      // their payment is never found, and unclaimed, so it gets handed to
      // somebody else later and links the two of them.
      found.push({
        index,
        address: derived.address,
        ephemeralPublicKey: derived.ephemeralPublicKey,
        createdAt: Date.now(),
        used,
      });
      if (used) {
        recovered += 1;
        lastFunded = index;
      }
    }
    index += 1;
  }

  // Everything past the last funded index is the trailing gap the scan needed
  // to prove it had reached the end — not addresses anyone is holding. Adopting
  // them would leave the wallet sitting at its unused-address cap, where "New
  // address" silently stops minting.
  const adopted = found.filter((entry) => entry.index <= lastFunded);

  await withState((state) => {
    const have = new Set(state.addresses.map((a) => a.index));
    for (const entry of adopted) if (!have.has(entry.index)) state.addresses.push(entry);
    state.addresses.sort((a, b) => a.index - b.index);
    // Past the ENTIRE scanned window, not just the last funded index: anything
    // inside it may already be in someone's hands, and re-issuing it is the
    // linkage this ladder exists to avoid. Burning a few indices costs nothing.
    state.nextIndex = Math.max(state.nextIndex, index);
  });
  return recovered;
}
