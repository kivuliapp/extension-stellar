/**
 * The one settings-write path, network switches included. Extracted from the SW
 * entry so every consent surface lands on identical consequences: a network
 * switch always means settings write, client invalidation, scan-cache clear,
 * networkChanged to every open page, and a re-scan. v1 ships a single built-in
 * network (Stellar testnet), so the switch path is exercised only when a new
 * network row lands in lib/config — the wiring stays because removing it is how
 * the consequences drift apart.
 */

import {
  activeStellarNetwork,
  getSettings,
  isStellarNetworkId,
  setSettings,
  type Settings,
} from "../lib/config";
import { applyStoredToolbarMode } from "../lib/side-panel";
import { invalidateClient } from "./opaque-session";
import { clearScanState, ensureScanAlarm, runScan } from "./scanner";
import { broadcastToOrigin, portOrigins } from "./ports";

/**
 * Settings writes, including the network switch. `sorobanRpcUrl` and
 * `horizonUrl` arrive as the popup's endpoint fields and are stored per
 * network — an endpoint silently reused on another network would answer every
 * request with errors.
 */
export async function applySettingsPatch(patch: Record<string, unknown>): Promise<Settings> {
  const prev = await getSettings();
  const mapped: Record<string, unknown> = { ...patch };

  if ("stellarNetworkId" in mapped && !isStellarNetworkId(mapped.stellarNetworkId)) {
    throw new Error("Unknown network.");
  }
  // The override belongs to the network the patch targets: on a combined
  // switch+override write it keys to the NEW network, not the outgoing one.
  const target = isStellarNetworkId(mapped.stellarNetworkId)
    ? mapped.stellarNetworkId
    : activeStellarNetwork(prev).id;
  if ("sorobanRpcUrl" in mapped) {
    const raw = mapped.sorobanRpcUrl;
    const value = typeof raw === "string" ? raw.trim() : "";
    const urls = { ...prev.sorobanRpcUrls };
    if (value) urls[target] = value;
    else delete urls[target];
    delete mapped.sorobanRpcUrl;
    mapped.sorobanRpcUrls = urls;
  }
  if ("horizonUrl" in mapped) {
    const raw = mapped.horizonUrl;
    const value = typeof raw === "string" ? raw.trim() : "";
    const urls = { ...prev.horizonUrls };
    if (value) urls[target] = value;
    else delete urls[target];
    delete mapped.horizonUrl;
    mapped.horizonUrls = urls;
  }

  const next = await setSettings(mapped);
  invalidateClient(); // RPC endpoint or network may have changed

  // Flip the toolbar the moment the setting lands, not at the next SW start.
  // Reads back the persisted value so the applied state can never disagree
  // with what a reopened popup shows.
  if ("openInSidePanel" in mapped) await applyStoredToolbarMode();

  const prevNetwork = activeStellarNetwork(prev);
  const nextNetwork = activeStellarNetwork(next);
  if (prevNetwork.id !== nextNetwork.id) {
    // The scan cache is one network's view of the chain: balances, cursors and
    // notes read on the other network would render as money that isn't there.
    // Notes come back by re-scanning - the receive-address ladder persists and
    // is re-checked on the first pass of the new network.
    await clearScanState();
    // Every connected page is now on a different network. Tell them so.
    for (const origin of portOrigins()) {
      broadcastToOrigin(origin, "networkChanged", nextNetwork.networkPassphrase);
    }
    void runScan();
  }
  await ensureScanAlarm();
  return next;
}
