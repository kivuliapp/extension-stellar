/**
 * What this wallet has done, as a local record.
 *
 * There is no server and no indexer, so the only complete account of a send or
 * a sweep is the one written when it happens — the chain knows the transaction
 * but not which of the user's unlinkable addresses it belonged to, and asking it
 * that question across every address is exactly the correlation the wallet
 * exists to avoid.
 *
 * Which is also why "clear activity data" is a real destructive action rather
 * than a cosmetic one: this file IS the history. Nothing reconstructs it.
 */

import type { ActivityEntry } from "../lib/messages";
import { activeStellarNetwork, getSettings } from "../lib/config";

const STATE_KEY = "kivuli:activity";

/**
 * Kept small on purpose. This is a plaintext record of who the user paid, so
 * an unbounded log is an unbounded liability sitting in extension storage.
 */
const MAX_ENTRIES = 200;

async function read(): Promise<ActivityEntry[]> {
  return ((await chrome.storage.local.get(STATE_KEY))[STATE_KEY] as ActivityEntry[]) ?? [];
}

/** Entries from before the network table could only have come from testnet. */
function entryNetworkId(entry: ActivityEntry): string {
  return entry.networkId ?? "testnet";
}

/**
 * The ACTIVE network's history only. An explorer link built for the wrong
 * network is a 404 that reads as a lost payment, and mixing two lists
 * makes every amount ambiguous — the other network's entries stay stored and
 * come back when the user switches back.
 */
export async function listActivity(): Promise<ActivityEntry[]> {
  const active = activeStellarNetwork(await getSettings()).id;
  return (await read())
    .filter((e) => entryNetworkId(e) === active)
    .sort((a, b) => b.timestamp - a.timestamp);
}

export async function recordActivity(
  entry: Omit<ActivityEntry, "id" | "timestamp"> & { timestamp?: number },
): Promise<void> {
  const entries = await read();
  entries.push({
    ...entry,
    id: crypto.randomUUID(),
    timestamp: entry.timestamp ?? Date.now(),
  });
  // Newest wins when trimming: an old send matters less than a recent one, and
  // the cap is about bounding the record, not about keeping the first 200 ever.
  entries.sort((a, b) => b.timestamp - a.timestamp);
  await chrome.storage.local.set({ [STATE_KEY]: entries.slice(0, MAX_ENTRIES) });
}

/** Settle a recorded transaction once its receipt says what happened. */
export async function updateActivityStatus(
  txHash: string,
  status: ActivityEntry["status"],
): Promise<void> {
  const entries = await read();
  const entry = entries.find((e) => e.txHash === txHash);
  if (!entry || entry.status === status) return;
  entry.status = status;
  await chrome.storage.local.set({ [STATE_KEY]: entries });
}

/** Entries still waiting on a receipt — reconciled from the scan tick. Active
 *  network only: the reconciler asks the active RPC, which cannot know about the
 *  other network's transactions and would read them as forever-missing. */
export async function pendingActivity(): Promise<ActivityEntry[]> {
  const active = activeStellarNetwork(await getSettings()).id;
  return (await read()).filter(
    (e) => e.status === "pending" && entryNetworkId(e) === active,
  );
}

/** User-initiated wipe (Settings), and part of every identity swap. */
export async function clearActivity(): Promise<void> {
  await chrome.storage.local.remove(STATE_KEY);
}
