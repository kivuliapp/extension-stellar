/**
 * origin -> connection record. Origin strings come exclusively from `sender.origin`
 * on the runtime port (browser-supplied; a page cannot forge another site's identity).
 * Phase 1 is persistent mode only.
 *
 * At rest the map is an AES-GCM envelope under the unlock-derived key (secure-store):
 * in plaintext it is a dossier of per-origin addresses - exactly the linkage the
 * product exists to hide. Consequences of the sealing, deliberate and documented:
 *
 *  - locked reads see NO connections (eth_accounts already returned [] while locked;
 *    proxied reads and wallet_getPermissions now go dark with it);
 *  - locked writes are refused, not queued - wallet_revokePermissions from a page
 *    while locked errors rather than pretending the revoke landed;
 *  - a pre-encryption plaintext map migrates to ciphertext on the first unlocked
 *    read, which the post-unlock connection broadcast performs immediately.
 */

import type { DappEntry } from "../lib/messages";
import { secureGet, secureRemove, secureSet } from "./secure-store";

const ORIGINS_KEY = "kivuli:origins";

type OriginMap = Record<string, DappEntry>;

/**
 * Serializes every operation on the map. Two dApps connecting in the same tick
 * were already a lost-update race in the plaintext version; encryption adds the
 * one-shot migration re-write, which must not land after (and revert) a
 * concurrent recordConnection/removeConnection.
 */
let chain: Promise<unknown> = Promise.resolve();

function serialized<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn);
  chain = run.catch(() => {});
  return run;
}

/** Null means locked: the map exists but may not be opened. */
async function readMap(): Promise<OriginMap | null> {
  const res = await secureGet<OriginMap>(ORIGINS_KEY);
  return res.state === "ok" ? (res.value ?? {}) : null;
}

/** The map every writer edits; throws rather than editing what it cannot see. */
async function readMapForWrite(): Promise<OriginMap> {
  const map = await readMap();
  if (!map) throw new Error("Kivuli is locked - open the extension to unlock.");
  return map;
}

export async function getConnection(origin: string): Promise<DappEntry | null> {
  return serialized(async () => (await readMap())?.[origin] ?? null);
}

export async function isConnected(origin: string): Promise<boolean> {
  return (await getConnection(origin)) !== null;
}

export async function recordConnection(origin: string, address: string): Promise<DappEntry> {
  return serialized(async () => {
    const entry: DappEntry = { origin, mode: "persistent", address, connectedAt: Date.now() };
    const map = await readMapForWrite();
    map[origin] = entry;
    await secureSet(ORIGINS_KEY, map);
    return entry;
  });
}

/** Wallet erase: drop every dApp connection. Needs no key - it only deletes. */
export async function clearAllConnections(): Promise<void> {
  // Serialized so an in-flight write cannot re-create the map it just erased.
  await serialized(() => secureRemove(ORIGINS_KEY));
}

export async function removeConnection(origin: string): Promise<void> {
  await serialized(async () => {
    const map = await readMapForWrite();
    delete map[origin];
    await secureSet(ORIGINS_KEY, map);
  });
}

export async function listConnections(): Promise<DappEntry[]> {
  return serialized(async () => {
    const map = await readMap();
    return Object.values(map ?? {}).sort((a, b) => b.connectedAt - a.connectedAt);
  });
}
