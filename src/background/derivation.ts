/**
 * Per-origin key derivation. Each dApp origin gets its own ed25519 Stellar
 * account, derived from the vault seed through HKDF with the origin as the
 * domain separator — deterministic, so the connect prompt can show the real
 * address before consent, and recording nothing.
 *
 * The dappRoot is cached in SW memory while unlocked and wiped on lock;
 * per-request key material is derived on demand and never stored.
 */

import { Buffer } from "buffer";
import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha2";
import { Keypair } from "@stellar/stellar-sdk";
import { onLock, requireIkmHex } from "./keyring";

const ROOT_SALT = "kivuli:dapp-stellar:v1";
const utf8 = (s: string) => new TextEncoder().encode(s);

function ikmHexToBytes(ikmHex: string): Uint8Array {
  const clean = ikmHex.startsWith("0x") ? ikmHex.slice(2) : ikmHex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/**
 * Canonical origin form used as the HKDF domain separator: lowercase
 * scheme://host[:port], no path, no trailing slash. Two spellings of one
 * origin must never derive two different wallets.
 */
export function normalizeOrigin(origin: string): string {
  try {
    const u = new URL(origin);
    return `${u.protocol}//${u.host}`.toLowerCase();
  } catch {
    return origin.trim().toLowerCase().replace(/\/+$/, "");
  }
}

let dappRoot: Uint8Array | null = null;
let generation = 0;

onLock(() => {
  invalidateDappRoot();
});

/**
 * Drop the cached root. Lock does this via the listener above, but a restore
 * replaces the identity WITHOUT locking — and a stale root would keep deriving
 * per-site wallets from the wallet that was just replaced.
 */
export function invalidateDappRoot(): void {
  dappRoot = null;
  generation += 1;
}

async function getDappRoot(): Promise<Uint8Array> {
  if (dappRoot) return dappRoot;
  // Generation-checked because the await below straddles a possible identity
  // swap: a derivation that captured the REPLACED wallet's ikm must not write
  // its root into the cache after invalidateDappRoot ran.
  const mine = generation;
  const root = hkdf(sha256, ikmHexToBytes(await requireIkmHex()), utf8(ROOT_SALT), utf8("root"), 32);
  if (mine !== generation) return getDappRoot();
  dappRoot = root;
  return root;
}

async function ed25519SeedFor(origin: string): Promise<Uint8Array> {
  const root = await getDappRoot();
  return hkdf(sha256, root, utf8(ROOT_SALT), utf8(`origin:${normalizeOrigin(origin)}`), 32);
}

export async function stellarAddressFor(origin: string): Promise<string> {
  return (await stellarKeypairFor(origin)).publicKey();
}

/** A signing keypair for this origin. Use and drop; never persist. */
export async function stellarKeypairFor(origin: string): Promise<Keypair> {
  const seed = await ed25519SeedFor(origin);
  return Keypair.fromRawEd25519Seed(Buffer.from(seed));
}

/**
 * The per-origin secret key (S… strkey), for the passcode-gated export in
 * Settings. Derived on demand and never stored; the caller is responsible for
 * having re-verified the passcode first (keyring.requirePassword).
 */
export async function stellarSecretFor(origin: string): Promise<string> {
  return (await stellarKeypairFor(origin)).secret();
}
