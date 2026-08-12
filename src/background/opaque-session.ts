/**
 * Builds and caches the Opaque Stellar client and the wallet's stealth
 * identity. The client is stateless plumbing (config, RPC, contract bindings);
 * the identity (viewing key, spending key, meta-address) derives from the
 * vault seed and is what actually finds and spends stealth money. Per-dApp
 * signers are separate, from derivation.ts.
 *
 * The stealth path is pure TypeScript in `@opaquecash/stellar` — no WASM to
 * initialize, so building is cheap; the caching here exists for identity
 * hygiene, not speed.
 */

import { OpaqueClient } from "@opaquecash/stellar";
import {
  deriveKeysFromSignature,
  keysToStealthMetaAddress,
  stealthMetaAddressToHex,
} from "@opaquecash/stellar/crypto";
import { activeStellarNetwork, getSettings, horizonUrl, sorobanRpcUrl } from "../lib/config";
import { onLock, requireIkmHex } from "./keyring";

/** The wallet's stealth identity: everything scanning and sweeping needs. */
export interface StealthIdentity {
  viewingKey: Uint8Array;
  spendingKey: Uint8Array;
  metaAddress: Uint8Array;
  metaHex: string;
}

let client: OpaqueClient | null = null;
let identity: StealthIdentity | null = null;
let building: Promise<StealthIdentity> | null = null;
/**
 * Bumped by every invalidation. A build captures the secret before an await,
 * so one started before a lock/erase/restore can still resolve after it — and
 * caching that result would hand the NEXT wallet an identity holding the
 * previous wallet's viewing key, which then scans and sweeps as them.
 */
let generation = 0;

onLock(() => {
  invalidateClient();
});

/** Drop the cached client + identity (RPC settings change, identity replaced, lock). */
export function invalidateClient(): void {
  client = null;
  identity = null;
  building = null;
  generation += 1;
}

export async function getClient(): Promise<OpaqueClient> {
  if (client) return client;
  const settings = await getSettings();
  const network = activeStellarNetwork(settings);
  const built = new OpaqueClient({
    network: network.id,
    rpcUrls: [sorobanRpcUrl(settings)],
    horizonUrls: [horizonUrl(settings)],
  });
  client = built;
  return built;
}

export async function getIdentity(): Promise<StealthIdentity> {
  if (identity) return identity;
  const mine = generation;
  const pending = (building ??= buildIdentity());
  let built: StealthIdentity;
  try {
    built = await pending;
  } finally {
    // Always let go of a settled build. Holding a REJECTED promise here would
    // wedge the wallet permanently: every later caller short-circuits onto the
    // same failure, so one transient locked-vault error means no meta-address,
    // no scanning and no sweeps until the worker happens to die — which the
    // popup's keepalive pings prevent while the user retries.
    if (building === pending) building = null;
  }
  if (mine !== generation) {
    // The identity changed under us. Build again for whoever is unlocked now,
    // rather than caching an identity for a wallet that no longer exists here.
    return getIdentity();
  }
  identity = built;
  return identity;
}

async function buildIdentity(): Promise<StealthIdentity> {
  const walletSignature = await requireIkmHex();
  const { viewingKey, spendingKey } = deriveKeysFromSignature(walletSignature);
  const { metaAddress } = keysToStealthMetaAddress(viewingKey, spendingKey);
  return {
    viewingKey,
    spendingKey,
    metaAddress,
    metaHex: stealthMetaAddressToHex(metaAddress),
  };
}

export async function getMetaAddress(): Promise<string> {
  return (await getIdentity()).metaHex;
}
