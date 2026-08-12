/**
 * Gating for the Receive screen's live payment poll. Pure and tested on its
 * own: polling is background RPC load against a rate-limited public endpoint,
 * so exactly when it may run is a contract, not an implementation detail.
 */

import type { ChainKey, ReceiveIdentityKind } from "../../services/types";

/**
 * A few seconds, not sub-second: fast enough that a payment "appears live"
 * while the sender is still looking at their wallet, slow enough that ten
 * minutes on the Receive screen stays a trivial number of balance reads.
 */
export const RECEIVE_POLL_MS = 6_000;

export interface ReceivePollGate {
  /** The identity finished loading and an address is on screen. */
  ready: boolean;
  kind: ReceiveIdentityKind;
  chain: ChainKey;
  /** A payment already landed on the shown address this visit. */
  received: boolean;
  /** The concrete address being displayed, when there is one. */
  address: string | undefined;
}

/**
 * Poll only while: the one-time view is showing (identity views have no
 * concrete address to watch), the chain is one the background can check
 * (Stellar-only build), the address actually loaded, and money has not already
 * arrived (a hit rotates the address; the new one starts its own poll).
 */
export function shouldPollReceive(gate: ReceivePollGate): boolean {
  return (
    gate.ready &&
    gate.kind === "one-time" &&
    gate.chain === "stellar" &&
    gate.address !== undefined &&
    !gate.received
  );
}
