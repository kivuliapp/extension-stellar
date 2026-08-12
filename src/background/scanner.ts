/**
 * Background inbox scanner: chrome.alarms tick -> announcement walk over the
 * stealth-announcer contract's events (Soroban getEvents) -> view-tag scan ->
 * balance reads -> persisted cache. The ledger cursor persists after every
 * successful pass, so a mid-scan SW kill is benign and no tick replays history.
 * Never uses streaming subscriptions - in-process subscriptions die with the SW.
 *
 * Chain scope follows ENABLED_CHAINS (v1: Stellar only). Reads are filtered as
 * well as writes: a cache written by a build with more chains enabled must not
 * surface notes this build cannot sweep.
 *
 * At rest the cache is an AES-GCM envelope under a key derived from the unlock
 * secret (secure-store): it is the user's full payment history, and plaintext in
 * chrome.storage.local outlives every lock. Locked reads see an empty state (the
 * popup is behind the lock screen anyway); locked writes are dropped (scan passes)
 * or refused (markSwept) - never persisted bare. A pre-encryption plaintext cache
 * migrates to ciphertext on the first unlocked read.
 */

import { scanAnnouncements, type StealthAnnouncement } from "@opaquecash/stellar/crypto";
import { scValToNative, xdr } from "@stellar/stellar-sdk";
import type { NoteTokenBalance, ReceiveAddress, ScannedOutput, ScannerState } from "../lib/messages";
import { getSettings, isChainEnabled } from "../lib/config";
import { resume } from "./keyring";
import { listReceiveAddresses, markReceiveUsed, recoverReceiveLadder } from "./receive";
import { getClient, getIdentity } from "./opaque-session";
import {
  feeStats,
  horizonAccount,
  nativeBalanceStroops,
  networkReserves,
} from "./stellar-rpc";
import { assetBalancesOfAccount } from "./tokens";
import { secureGet, secureRemove, secureSet } from "./secure-store";

export const SCAN_ALARM = "kivuli:scan";
const STATE_KEY = "kivuli:scan-cache";

/** Re-scan margin behind the saved ledger cursor; dedupe makes overlap free. */
const OVERLAP_LEDGERS = 20;

/**
 * First-scan window when no cursor exists yet. Soroban RPC keeps a bounded
 * event history (roughly a day of ledgers on the public testnet endpoint), so
 * a wider window would only be clamped anyway; a wallet created in-extension
 * cannot have announced payments older than itself, and the receive-address
 * ladder needs no events at all.
 */
const FIRST_SCAN_LOOKBACK_LEDGERS = 15_000;

/** Events per getEvents page; the walk follows cursors until a short page. */
const EVENTS_PAGE_LIMIT = 200;

/** A stealth note as the sweeper needs it: enough to rebuild the signing key. */
export interface RawStealthOutput {
  chain: "stellar";
  source: "native";
  /** The one-time Stellar account (G address). */
  stealthAddress: string;
  /** Compressed secp256k1 ephemeral pubkey, 0x-hex — rebuilds the signing key. */
  ephemeralPublicKey: string;
  /** Announce tx hash, or "" for ladder-minted addresses (nothing announced). */
  transactionHash: string;
}

interface PersistedState {
  v: 1;
  /** Stroops a note must hold to move (reserve + fee), as of the last pass. */
  dustFloor?: string;
  /** Raw outputs by id, for sweeping later. */
  outputs: Record<string, { raw: RawStealthOutput; meta: ScannedOutput }>;
  cursors: {
    /** Next ledger the announcement walk starts from. */
    nextFromLedger?: number;
  };
  lastScanAt: number | null;
  error: string | null;
}

/**
 * A FRESH object every call. A shared constant would be handed out by reference
 * and then mutated in place by the writers below, so the first pass with no
 * stored cache would leave one identity's cursor and outputs sitting in the
 * default that the NEXT identity reads after an erase.
 */
function emptyState(): PersistedState {
  return { v: 1, outputs: {}, cursors: {}, lastScanAt: null, error: null };
}

/**
 * Reads for display and for the scan pass: locked (or undecryptable) collapses to
 * the empty state - the cache exists to be shown, and a locked wallet shows nothing.
 * Writers must NOT use this: overwriting the ciphertext with an "empty" state read
 * while locked would destroy the real cache, which is what readStateForWrite guards.
 * `migrate: false` because these run OUTSIDE cacheLock - a migration re-write from
 * here could land after a serialized writer's update and silently revert it.
 */
async function readState(): Promise<PersistedState> {
  const res = await secureGet<PersistedState>(STATE_KEY, { migrate: false });
  return res.state === "ok" ? (res.value ?? emptyState()) : emptyState();
}

/**
 * Null means locked: there is no state a writer may safely modify. Callers hold
 * cacheLock, so the legacy-plaintext migration this performs is serialized.
 */
async function readStateForWrite(): Promise<PersistedState | null> {
  const res = await secureGet<PersistedState>(STATE_KEY);
  return res.state === "ok" ? (res.value ?? emptyState()) : null;
}

/**
 * Serializes every read-modify-write of the cache. A scan holds its snapshot for
 * seconds; without this, a sweep that lands inside that window has its `sweptTo`
 * overwritten when the scan writes back, so the note reappears as live and
 * re-sweeping fails against an already-emptied address.
 */
let cacheLock: Promise<unknown> = Promise.resolve();

function withCache<T>(fn: (state: PersistedState) => Promise<T> | T): Promise<T> {
  const run = cacheLock.then(async () => {
    const state = await readStateForWrite();
    if (!state) throw new Error("Wallet is locked");
    const result = await fn(state);
    await secureSet(STATE_KEY, state);
    return result;
  });
  cacheLock = run.catch(() => {});
  return run;
}

/**
 * Identity generation. Bumped whenever the cache is destroyed because the wallet
 * behind it is gone. A scan pass captures it before its RPC phase and drops its
 * write-back if it changed: the pass holds an identity that no longer exists
 * here, and its results are that identity's payment history. Without the fence,
 * an erase that lands mid-pass is silently undone seconds later and the next
 * wallet inherits the previous one's notes and cursor.
 */
let cacheEpoch = 0;

/**
 * One scan pass's identity: the cache epoch it was started under, plus its own
 * monotonic id. The id is what the watchdog fences on — a pass abandoned as
 * wedged may still resolve minutes later, and without the id its write-back
 * would overwrite the newer pass's cursor and notes with older data (the exact
 * class of bug the epoch fence exists to stop, one level down).
 */
interface ScanPass {
  epoch: number;
  id: number;
}

let passSeq = 0;
/** Passes the watchdog gave up on; their writes are dropped until they settle. */
const abandonedPasses = new Set<number>();

/** True when this pass's results still belong to the wallet's current view. */
function passIsCurrent(pass: ScanPass): boolean {
  return pass.epoch === cacheEpoch && !abandonedPasses.has(pass.id);
}

/**
 * withCache, but a no-op if the identity changed (or the pass was abandoned as
 * wedged) while the caller was working. It must skip the WRITE, not just the
 * mutation: writing back an empty state would re-create the cache key that the
 * erase just removed. A wallet that LOCKED under the pass is skipped the same
 * way - the results belong to a session that is over, and there is no key to
 * encrypt them under.
 */
function withCacheIfCurrent(
  pass: ScanPass,
  fn: (state: PersistedState) => void,
): Promise<void> {
  const run = cacheLock.then(async () => {
    if (!passIsCurrent(pass)) return;
    const state = await readStateForWrite();
    if (!state) return;
    fn(state);
    try {
      await secureSet(STATE_KEY, state);
    } catch (err) {
      // Auto-lock landed between the read and this write: the pass's results
      // die with the session rather than being persisted bare. The next
      // unlocked pass re-discovers them - the cursor never advanced.
      console.warn("[kivuli] dropped a scan write the lock overtook:", err);
    }
  });
  cacheLock = run.catch(() => {});
  return run;
}

/** Wallet erase: drop outputs and cursors — they belong to the erased identity. */
export async function clearScanState(): Promise<void> {
  cacheEpoch += 1;
  // Serialized with the other writers: an in-flight withCache holds a snapshot
  // it is about to write back, and removing the key underneath it would be
  // undone the moment that write lands. Removal needs no unlock key.
  const run = cacheLock.then(() => secureRemove(STATE_KEY));
  cacheLock = run.catch(() => {});
  await run;
}

/**
 * Cursor positions for Settings -> State logs. Routed through the module (not a
 * raw storage read in index.ts) because the cache at rest is ciphertext now;
 * locked reports null, which the diagnostics render as "unknown".
 */
export async function scanCursors(): Promise<{ nextFromLedger: string | null }> {
  const state = await readState();
  return { nextFromLedger: state.cursors.nextFromLedger?.toString() ?? null };
}

export async function scannerState(): Promise<ScannerState> {
  const state = await readState();
  return {
    // Filter on read, not just on write: a cache left by a build with more chains
    // enabled would otherwise show notes this build has no way to sweep.
    outputs: Object.values(state.outputs)
      .map((o) => o.meta)
      .filter((m) => isChainEnabled(m.chain))
      .sort((a, b) => b.discoveredAt - a.discoveredAt),
    lastScanAt: state.lastScanAt,
    // The joinable pass, not a raw counter: an abandoned zombie pass may still
    // be draining somewhere, but nothing is waiting on it and the next tick
    // will run fresh, so reporting it as "scanning" would present a wedge as
    // progress.
    scanning: inFlight !== null,
    error: state.error,
    dustFloor: state.dustFloor ?? null,
  };
}

export async function getRawOutput(id: string): Promise<RawStealthOutput | null> {
  return (await readState()).outputs[id]?.raw ?? null;
}

export async function markSwept(id: string, destination: string): Promise<void> {
  await withCache((state) => {
    const entry = state.outputs[id];
    if (entry) entry.meta.sweptTo = destination;
  });
}

/**
 * Keyed by ADDRESS, not by transaction.
 *
 * A stealth address can be announced more than once — a sender retrying, two
 * transfers to the same one — and keying by tx made each announcement its own
 * note holding the SAME balance. Every one of those notes is also a spendable
 * account, so Home added the address's balance up once per announcement and
 * reported money the user does not have.
 */
export function outputId(o: Pick<RawStealthOutput, "chain" | "stealthAddress">): string {
  return `${o.chain}:${o.stealthAddress}`;
}

let inFlight: { promise: Promise<void>; pass: ScanPass; startedAt: number } | null = null;

/**
 * How long a pass may run before joiners stop trusting it. Generous on purpose:
 * a first pass over a rate-limited endpoint legitimately takes a while (paged
 * getEvents plus per-note Horizon reads), so this is a last line behind the
 * per-request timeouts, not the primary bound. Past it, the pass is abandoned —
 * its writes are fenced off and the next trigger starts fresh — so a scan that
 * somehow hangs anyway heals within one alarm period instead of requiring a
 * browser restart.
 */
const PASS_ABANDON_MS = 4 * 60_000;

/**
 * One scan pass. Concurrent callers await the in-flight pass instead of returning
 * early — scanner:scanNow after restore/unlock must report the POST-scan state,
 * not the pre-scan snapshot. Locked: no-op (the viewing key is unavailable by design).
 *
 * A pass from a previous identity is never awaited: it is fenced out of writing
 * anything, so joining it would report a scan that can no longer produce results.
 * The stale pass is left to finish on its own (it cannot corrupt the new cache).
 * A pass older than PASS_ABANDON_MS is treated the same way, plus fenced by id:
 * unlike an identity swap, the cache it would write into is still live.
 */
export function runScan(): Promise<void> {
  if (inFlight && inFlight.pass.epoch !== cacheEpoch) inFlight = null;
  if (inFlight && Date.now() - inFlight.startedAt > PASS_ABANDON_MS) {
    abandonedPasses.add(inFlight.pass.id);
    inFlight = null;
  }
  if (!inFlight) {
    const pass: ScanPass = { epoch: cacheEpoch, id: ++passSeq };
    lastScanStartedAt = Date.now();
    const promise = runScanOnce(pass).finally(() => {
      // However this pass ended, its writes are over: forget the fence entry
      // (bounded set) and free the slot if it is still ours.
      abandonedPasses.delete(pass.id);
      if (inFlight?.promise === promise) inFlight = null;
    });
    inFlight = { promise, pass, startedAt: Date.now() };
  }
  return inFlight.promise;
}

/**
 * When the last pass STARTED, attempts included. scanIfStale debounces on this
 * rather than on lastScanAt because a persistently failing pass never advances
 * lastScanAt, and every popup open would otherwise pile a fresh pass onto an
 * endpoint that is already refusing them.
 */
let lastScanStartedAt = 0;

/**
 * Scan now if the cache is older than the configured cadence. The popup calls
 * this whenever it opens (via vault:status): the alarm is the scheduled path,
 * but "open the wallet and it checks" must hold even when the alarm's last
 * tick was throttled, wedged, or landed while the wallet was locked.
 */
export async function scanIfStale(): Promise<void> {
  const settings = await getSettings();
  const intervalMs = Math.max(0.5, settings.scanIntervalMinutes) * 60_000;
  if (Date.now() - lastScanStartedAt < intervalMs) return;
  const { lastScanAt } = await readState();
  if (lastScanAt != null && Date.now() - lastScanAt < intervalMs) return;
  void runScan();
}

/**
 * The scan does no chrome.* work between its RPC calls, and MV3's idle timer is
 * reset by extension API calls rather than by fetch — so a slow first pass over
 * a rate-limited endpoint can be killed mid-flight. A cheap periodic write keeps
 * the worker alive for the duration.
 *
 * Bounded: past the point where the watchdog has already abandoned the pass,
 * keeping the worker alive would only preserve the wedge. Letting the heartbeat
 * lapse lets MV3 reclaim the worker, and the next alarm starts clean.
 */
const HEARTBEAT_MAX_MS = 5 * 60_000;

function holdWorkerAwake(): () => void {
  const startedAt = Date.now();
  const timer = setInterval(() => {
    if (Date.now() - startedAt > HEARTBEAT_MAX_MS) {
      clearInterval(timer);
      return;
    }
    void chrome.storage.session.set({ "kivuli:scan-heartbeat": Date.now() }).catch(() => {});
  }, 20_000);
  return () => clearInterval(timer);
}

async function runScanOnce(pass: ScanPass): Promise<void> {
  if (!(await resume())) return; // locked: the viewing key is unavailable by design
  let receiveCheckFailed = false;
  const release = holdWorkerAwake();
  try {
    // The receive-address half runs FIRST, outside every other failure domain.
    // It needs nothing but the stored ladder and Horizon account reads, while
    // the rest of the pass fronts it with the Soroban event walk: any early
    // failure there used to skip this half entirely, and a rate-limited
    // endpoint is the DOCUMENTED common case here. Payments from ordinary
    // wallets must not depend on the announcement walk's plumbing.
    try {
      // Retried on every pass until it completes: a restore that failed here
      // once would otherwise watch none of its previous addresses, forever.
      await ensureReceiveLadderRecovered();
      await discoverReceivePayments(pass);
    } catch (err) {
      console.warn("[kivuli] receive-address check failed", err);
      receiveCheckFailed = true;
    }

    const client = await getClient();
    const identity = await getIdentity();

    // What it currently costs to move a note out of a stealth address. Read
    // from the chain rather than assumed: the reserve and fee schedule are
    // network parameters, and being wrong here either hides a payment the user
    // could spend or presents an already-swept address's reserve as money
    // waiting.
    const dustFloor = await currentMoveCostStroops();

    // Snapshot the tip BEFORE scanning so the next pass overlaps rather than gaps.
    const tip = await client.rpc.getLatestLedger();

    const before = await readState();
    const fromLedger = before.cursors.nextFromLedger
      ? before.cursors.nextFromLedger
      : Math.max(tip - FIRST_SCAN_LOOKBACK_LEDGERS, 1);

    // Discovery and the cursor commit together, BEFORE balances. Advancing only
    // after the balance pass meant one rate-limited balance read wedged the
    // scanner: the cursor never moved, so every tick re-scanned the whole first
    // window and hit the same limit — worse each time, and permanently stuck.
    const announcements = await fetchAnnouncements(client, fromLedger, tip);
    const matches = scanAnnouncements({
      announcements: announcements.map((a) => a.announcement),
      viewingKey: identity.viewingKey,
      spendingKey: identity.spendingKey,
    });

    await withCacheIfCurrent(pass, (state) => {
      for (const match of matches) {
        const found = announcements.find(
          (a) => a.announcement === match.announcement,
        );
        const raw: RawStealthOutput = {
          chain: "stellar",
          source: "native",
          stealthAddress: match.stealthStellarAddress,
          ephemeralPublicKey: bytesToHex(match.announcement.ephemeralPubKey),
          transactionHash: found?.txHash ?? "",
        };
        const id = outputId(raw);
        if (state.outputs[id]) continue;
        state.outputs[id] = {
          raw,
          meta: {
            id,
            chain: "stellar",
            source: "native",
            stealthAddress: raw.stealthAddress,
            txHash: raw.transactionHash,
            balance: null,
            discoveredAt: Date.now(),
          },
        };
      }
      state.cursors.nextFromLedger = Math.max(tip - OVERLAP_LEDGERS, 1);
      if (dustFloor != null) state.dustFloor = dustFloor;
      state.lastScanAt = Date.now();
      // A pass whose receive-address half failed has NOT checked everywhere the
      // user's money can be; saying "checked, nothing new" would be a lie the
      // header renders as a healthy connection.
      state.error = receiveCheckFailed
        ? "Couldn't check your receive addresses: the network endpoint didn't answer."
        : null;
    });

    // Balances are refreshed every tick anyway, so a failure here is a stale
    // number, not a lost payment — it must not fail the pass or undo the cursor.
    try {
      if (!passIsCurrent(pass)) return; // wallet gone; its balances are not ours to read
      // Swept notes are re-read too. An address can be paid again — a saved
      // withdrawal address in an exchange does exactly that — and skipping them
      // meant the second payment was invisible forever.
      const live = Object.values((await readState()).outputs).filter((o) =>
        isChainEnabled(o.meta.chain),
      );
      for (const entry of live) {
        if (!passIsCurrent(pass)) return;
        let account: Awaited<ReturnType<typeof horizonAccount>>;
        try {
          account = await horizonAccount(entry.meta.stealthAddress);
        } catch {
          continue; // one unreadable account leaves that note's number stale
        }
        const balance = nativeBalanceStroops(account);
        const tokenBalances = assetBalancesOfAccount(account);
        await withCacheIfCurrent(pass, (state) => {
          const current = state.outputs[entry.meta.id];
          if (!current || balance == null) return;
          current.meta.balance = balance.toString();
          if (hasTokenMoney(tokenBalances)) current.meta.tokenBalances = tokenBalances;
          else delete current.meta.tokenBalances;
          // Money at an address we already swept is a NEW payment, not the
          // old one coming back: clear the mark so it is spendable again.
          // "New" means more than the stranded reserve a sweep leaves behind.
          if (current.meta.sweptTo && state.dustFloor && balance > BigInt(state.dustFloor)) {
            delete current.meta.sweptTo;
            current.meta.discoveredAt = Date.now();
          }
        });
      }
    } catch (err) {
      console.warn("[kivuli] balance refresh failed; amounts may be stale", err);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[kivuli] scan failed:", err);
    await withCacheIfCurrent(pass, (state) => {
      state.error = message;
    });
  } finally {
    release();
  }
}

interface FoundAnnouncement {
  announcement: StealthAnnouncement;
  txHash: string;
}

/**
 * Walk the stealth-announcer contract's `Announcement` events from `fromLedger`.
 * The topic is a 2-tuple (Symbol("Announcement"), event version), so the filter
 * needs the wildcard second slot. Soroban RPC keeps a bounded window of events;
 * a request that falls off the retained range is retried from the oldest ledger
 * the endpoint still serves rather than failing the pass.
 */
async function fetchAnnouncements(
  client: Awaited<ReturnType<typeof getClient>>,
  fromLedger: number,
  tip: number,
): Promise<FoundAnnouncement[]> {
  const contractId = client.config.contracts.stealthAnnouncer;
  const topicFilter = [xdr.ScVal.scvSymbol("Announcement").toXDR("base64"), "*"];
  const found: FoundAnnouncement[] = [];

  let cursor: string | undefined;
  let startLedger: number | undefined = Math.min(fromLedger, tip);
  for (;;) {
    let response;
    try {
      response = await client.rpc.getEvents({
        ...(cursor ? { cursor } : { startLedger }),
        filters: [
          { type: "contract", contractIds: [contractId], topics: [topicFilter] },
        ],
        limit: EVENTS_PAGE_LIMIT,
      } as Parameters<typeof client.rpc.getEvents>[0]);
    } catch (err) {
      // "startLedger must be within the ledger range" — the cursor fell behind
      // the endpoint's retention window (long lock, long offline stretch).
      // Resume from the window's edge: announcements older than that are
      // findable only by the receive ladder or a re-announce, and failing the
      // whole pass would take the ladder's discoveries down with it.
      const message = err instanceof Error ? err.message : String(err);
      const range = /ledger range:?\s*(\d+)/i.exec(message);
      if (!cursor && range && Number(range[1]) > (startLedger ?? 0)) {
        startLedger = Number(range[1]);
        continue;
      }
      throw err;
    }

    const events = response.events ?? [];
    for (const event of events) {
      const decoded = decodeAnnouncementEvent(event);
      if (decoded) found.push(decoded);
    }
    const nextCursor =
      (response as { cursor?: string }).cursor ??
      (events.length > 0
        ? (events[events.length - 1] as { pagingToken?: string }).pagingToken
        : undefined);
    if (events.length < EVENTS_PAGE_LIMIT || !nextCursor) break;
    cursor = nextCursor;
    startLedger = undefined;
  }
  return found;
}

/** Event value is the 5-tuple (scheme_id, stealth_address, caller, ephemeral_pub_key, metadata). */
function decodeAnnouncementEvent(event: {
  value: xdr.ScVal;
  txHash?: string;
}): FoundAnnouncement | null {
  try {
    const tuple = scValToNative(event.value) as unknown[];
    if (!Array.isArray(tuple) || tuple.length < 5) return null;
    const [schemeId, stealthAddress, , ephemeralPubKey, metadata] = tuple as [
      bigint,
      Uint8Array,
      string,
      Uint8Array,
      Uint8Array,
    ];
    if (BigInt(schemeId) !== 1n) return null;
    const eph = new Uint8Array(ephemeralPubKey);
    const meta = new Uint8Array(metadata);
    if (eph.length !== 33 || meta.length < 1) return null;
    return {
      announcement: {
        stealthAddress: bytesToHex(new Uint8Array(stealthAddress)),
        ephemeralPubKey: eph,
        viewTag: meta[0],
      },
      txHash: event.txHash ?? "",
    };
  } catch {
    return null; // a malformed announcement is somebody else's bug, not a wedge
  }
}

function bytesToHex(bytes: Uint8Array): `0x${string}` {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return `0x${s}`;
}

/** Minimum reserve of a bare account plus one fee — what a sweep really costs. */
async function currentMoveCostStroops(): Promise<string | null> {
  try {
    const [{ baseReserve }, fees] = await Promise.all([networkReserves(), feeStats()]);
    return (2n * baseReserve + fees.normal).toString();
  } catch {
    return null; // keep the previous floor rather than inventing one
  }
}

/**
 * Rebuild the receive ladder for a wallet restored from its phrase.
 *
 * The addresses themselves are re-derivable from the seed, but which of them
 * were ever handed out is device state that a restore does not carry. So we ask
 * the chain: a Stellar account exists once it has ever been funded, and a sweep
 * leaves it in place (no merge), so existence is exactly the durable "was ever
 * paid" marker the walk needs — without it their history would silently vanish.
 */
export async function recoverReceiveAddresses(): Promise<number> {
  if (!(await resume())) return 0;
  return recoverReceiveLadder(async (address) => {
    const account = await withRetry(() => horizonAccount(address));
    return account !== null;
  });
}

/**
 * Recovery makes ~40 rapid calls against an endpoint that rate-limits, and a
 * single rejection used to discard the whole walk — leaving a restored wallet
 * watching nothing, with no path that ever tries again.
 */
async function withRetry<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 250 * 2 ** i));
    }
  }
  throw lastError;
}

/**
 * Has this wallet ever walked its ladder? A restored wallet has addresses it
 * cannot know about until it does, so the walk has to happen — and has to
 * happen AGAIN if it failed, which is why the answer is persisted rather than
 * assumed from the restore having run once.
 */
const LADDER_RECOVERED_KEY = "kivuli:receive-recovered";

export async function ensureReceiveLadderRecovered(): Promise<void> {
  const done = (await chrome.storage.local.get(LADDER_RECOVERED_KEY))[LADDER_RECOVERED_KEY];
  if (done === true) return;
  // Only marked when the walk actually ran. A locked wallet returns without
  // looking at anything, and recording that as "recovered" would leave a
  // restored wallet permanently blind to the addresses it handed out before.
  if (!(await resume())) return;
  await recoverReceiveAddresses();
  await markLadderRecovered();
}

/** Fresh wallets set this directly: there is nothing to recover. */
export async function markLadderRecovered(): Promise<void> {
  await chrome.storage.local.set({ [LADDER_RECOVERED_KEY]: true });
}

/** Cleared with the rest of the identity so the next wallet walks its own. */
export async function clearLadderRecoveryMark(): Promise<void> {
  await chrome.storage.local.remove(LADDER_RECOVERED_KEY);
}

/**
 * Check the addresses this wallet handed out, and turn anything sitting at one
 * into an inbox note.
 *
 * This is what makes Kivuli payable by the world. Announcement scanning finds
 * only what a protocol-aware sender published; nobody else announces anything,
 * so without this a payment from Freighter or an exchange would arrive at a
 * perfectly valid address and never be seen. A balance read needs no
 * cooperation from the sender at all.
 *
 * The note carries the ephemeral PUBLIC key, which is the only thing sweeping
 * needs to reconstruct the signing key — so money found this way is spendable
 * on exactly the same path as an announced payment.
 */
/**
 * How many already-used addresses to re-check per tick. Every address ever
 * handed out stays watchable — an exchange can withdraw to a saved address
 * years later — but polling all of them every two minutes grows without bound
 * against an endpoint that rate-limits, so the older ones take turns.
 */
const USED_ADDRESSES_PER_TICK = 5;
let usedCursor = 0;

async function discoverReceivePayments(pass: ScanPass): Promise<void> {
  const all = await listReceiveAddresses();
  if (all.length === 0) return;

  // Unused addresses are the ones someone is holding right now, so they are
  // checked every time; used ones rotate.
  const unused = all.filter((a) => !a.used);
  const used = all.filter((a) => a.used);
  const slice: typeof used = [];
  for (let i = 0; i < Math.min(USED_ADDRESSES_PER_TICK, used.length); i++) {
    slice.push(used[(usedCursor + i) % used.length]);
  }
  if (used.length > 0) usedCursor = (usedCursor + slice.length) % used.length;
  const addresses = [...unused, ...slice];

  const funded: FundedReceive[] = [];
  let failures = 0;
  for (const entry of addresses) {
    if (!passIsCurrent(pass)) return;
    try {
      // One Horizon read answers both questions: XLM and every issued asset.
      // An asset-only payment funds no meaningful XLM; without the asset half
      // it would never become a note.
      const account = await horizonAccount(entry.address);
      const balance = nativeBalanceStroops(account);
      const tokenBalances = assetBalancesOfAccount(account);
      if ((balance != null && balance > 0n) || hasTokenMoney(tokenBalances)) {
        funded.push({ entry, balance: (balance ?? 0n).toString(), tokenBalances });
      }
    } catch {
      // One unreadable address must not stop the others — but a pass where they
      // all failed has checked nothing, and must not read as "nothing arrived".
      failures += 1;
    }
  }
  if (failures === addresses.length) {
    throw new Error("None of the receive addresses could be checked: the network endpoint didn't answer.");
  }
  await recordFundedReceives(pass, funded);
}

interface FundedReceive {
  entry: ReceiveAddress;
  balance: string;
  /** Issued-asset money at the address; undefined when the read failed. */
  tokenBalances?: Record<string, NoteTokenBalance>;
}

function hasTokenMoney(tokenBalances: Record<string, NoteTokenBalance> | undefined): boolean {
  return tokenBalances != null && Object.keys(tokenBalances).length > 0;
}

/** Turn money found at ladder addresses into inbox notes, and retire the addresses. */
async function recordFundedReceives(pass: ScanPass, funded: FundedReceive[]): Promise<void> {
  if (funded.length === 0) return;

  await withCacheIfCurrent(pass, (state) => {
    for (const { entry, balance, tokenBalances } of funded) {
      // Keyed on the address, not a transaction: the wallet learns about this
      // money from its balance, and several transfers may have funded it.
      const id = `stellar:receive:${entry.address}`;
      const existing = state.outputs[id];
      if (existing) {
        // Money at an address we already swept means somebody paid it AGAIN —
        // a saved address in an exchange's withdrawal list does exactly this.
        // Keeping `sweptTo` would hide the new payment from the inbox, the
        // balance refresh and the send sources, permanently. XLM only: a sweep
        // never moves issued assets, so asset balances say nothing about
        // whether the swept XLM came back. "Again" means more than the
        // stranded reserve the sweep left behind.
        const floor = BigInt(state.dustFloor ?? "0");
        if (existing.meta.sweptTo && BigInt(balance) > floor) {
          delete existing.meta.sweptTo;
          existing.meta.discoveredAt = Date.now();
        }
        existing.meta.balance = balance;
        if (tokenBalances != null) {
          // Assets newly landing on a known note are a new payment: resurface
          // it instead of leaving it buried at its old discovery time.
          if (!hasTokenMoney(existing.meta.tokenBalances) && hasTokenMoney(tokenBalances)) {
            existing.meta.discoveredAt = Date.now();
          }
          if (hasTokenMoney(tokenBalances)) existing.meta.tokenBalances = tokenBalances;
          else delete existing.meta.tokenBalances;
        }
        continue;
      }
      state.outputs[id] = {
        raw: {
          chain: "stellar",
          source: "native",
          stealthAddress: entry.address,
          transactionHash: "",
          ephemeralPublicKey: entry.ephemeralPublicKey,
        },
        meta: {
          id,
          chain: "stellar",
          source: "native",
          stealthAddress: entry.address,
          txHash: "",
          balance,
          ...(hasTokenMoney(tokenBalances) ? { tokenBalances } : {}),
          discoveredAt: Date.now(),
        },
      };
    }
  });

  // Stop offering an address once money has landed on it.
  for (const { entry } of funded) await markReceiveUsed(entry.index);
}

/**
 * Targeted, immediate check of ONE ladder address: the event-driven half of
 * discovery. Called the moment an address is minted or shown (money can land
 * the second the QR is on screen) and polled by the Receive screen while it is
 * visible, so an incoming payment appears live instead of waiting out the
 * alarm. One Horizon read, no client, no cursor: cheap enough to run often
 * against a rate-limited endpoint.
 *
 * Addresses the ladder never handed out are refused without an RPC call: this
 * is a discovery path for the wallet's own addresses, not a balance oracle.
 */
const addressChecks = new Map<string, Promise<{ funded: boolean }>>();

export function checkReceiveAddress(address: string): Promise<{ funded: boolean }> {
  const key = address.toUpperCase();
  // Single-flight per address: a fast poll with a slow endpoint must join the
  // in-flight check, not stack a queue of identical reads behind it.
  const existing = addressChecks.get(key);
  if (existing) return existing;
  const run = checkReceiveAddressOnce(address).finally(() => {
    addressChecks.delete(key);
  });
  addressChecks.set(key, run);
  return run;
}

async function checkReceiveAddressOnce(address: string): Promise<{ funded: boolean }> {
  if (!(await resume())) return { funded: false }; // locked: nothing to write into
  const pass: ScanPass = { epoch: cacheEpoch, id: ++passSeq };
  const entry = (await listReceiveAddresses()).find(
    (a) => a.address.toUpperCase() === address.toUpperCase(),
  );
  if (!entry) return { funded: false };
  const account = await horizonAccount(entry.address);
  const balance = nativeBalanceStroops(account);
  const tokenBalances = assetBalancesOfAccount(account);
  if ((balance == null || balance <= 0n) && !hasTokenMoney(tokenBalances)) {
    return { funded: false };
  }
  await recordFundedReceives(pass, [
    { entry, balance: (balance ?? 0n).toString(), tokenBalances },
  ]);
  return { funded: true };
}

export async function ensureScanAlarm(): Promise<void> {
  const settings = await getSettings();
  await chrome.alarms.create(SCAN_ALARM, {
    periodInMinutes: Math.max(0.5, settings.scanIntervalMinutes),
  });
}
