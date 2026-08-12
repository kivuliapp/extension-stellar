/**
 * Which networks a receive address works on, and the one line that says so.
 *
 * Pure on purpose: the Receive screen renders whatever this returns, so the
 * list can grow (a mainnet row, another chain) without touching the screen.
 * Today the real build ships Stellar Testnet only; the message must name the
 * network the wallet is actually on, or the notice reads over an address the
 * wallet is not watching there.
 */

import type { ChainKey } from "../../services/types";

export interface ReceiveNetwork {
  id: string;
  /** Display name as the notice states it ("Stellar Testnet"). */
  label: string;
}

/** Display labels by network id — mirrors the built-in table in lib/config. */
const STELLAR_LABELS: Record<string, string> = {
  testnet: "Stellar Testnet",
};

/**
 * The networks the shown one-time address can receive assets on.
 *
 * An unknown or absent network id resolves to testnet, mirroring
 * `activeStellarNetwork`'s fallback: the background would be scanning testnet,
 * so that is what the notice must claim.
 */
export function receiveNetworksFor(
  _chain: ChainKey,
  activeNetworkId?: string,
): ReceiveNetwork[] {
  const id = activeNetworkId && STELLAR_LABELS[activeNetworkId] ? activeNetworkId : "testnet";
  return [{ id, label: STELLAR_LABELS[id] }];
}

/** "Use this address to receive XLM on Stellar Testnet." — grows into an
 *  "A and B" / "A, B and C" list when more networks share one address. */
export function receiveNetworkMessage(networks: ReceiveNetwork[]): string {
  const labels = networks.map((n) => n.label);
  if (labels.length === 0) return "Use this address to receive XLM.";
  const joined =
    labels.length === 1
      ? labels[0]
      : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
  return `Use this address to receive XLM on ${joined}.`;
}
