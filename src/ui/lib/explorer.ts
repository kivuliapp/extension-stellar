/**
 * Explorer links shared ACROSS screen areas. The activity area keeps its own
 * tx-link helpers (screens/activity/lib.ts) by design — areas are built
 * concurrently and never import from each other's directories — so anything a
 * second area needs, like the connected-sites address links, lives here in
 * ui/lib instead of reaching across screens.
 */

import type { ChainKey } from "../services/types";

const DEFAULT_EXPLORER = "https://stellar.expert/explorer/testnet";

/** Named from the actual explorer in use — "View on StellarExpert" over some
 *  other host's link is a small lie that reads as a wrong network. */
export function explorerName(_chain: ChainKey, explorerUrl?: string): string {
  try {
    const host = new URL(explorerUrl ?? DEFAULT_EXPLORER).hostname;
    if (host.endsWith("stellar.expert")) return "StellarExpert";
    return host.replace(/^www\./, "");
  } catch {
    return "Explorer";
  }
}

/**
 * Full address link. Keeps the explorer's query string while inserting
 * /account/<addr> into the path (stellar.expert's account route). Callers pass
 * the ACTIVE network's explorer; the fallback matches the default network
 * (Stellar Testnet). Sibling of the activity area's txExplorerUrl.
 */
export function addressExplorerUrl(
  explorerUrl: string | undefined,
  _chain: ChainKey,
  address: string,
): string {
  const base = explorerUrl ?? DEFAULT_EXPLORER;
  try {
    const url = new URL(base);
    url.pathname = `${url.pathname.replace(/\/$/, "")}/account/${address}`;
    return url.toString();
  } catch {
    return base;
  }
}
