/**
 * When the Receive screen may poll the displayed address. Polling is RPC load
 * against a rate-limited public endpoint, so the gate is a contract: only the
 * one-time view, only a chain the background can check, only a loaded address,
 * and never re-polling an address a payment already landed on (the rotation
 * gives the fresh address its own poll).
 */

import { describe, expect, it } from "vitest";
import { RECEIVE_POLL_MS, shouldPollReceive, type ReceivePollGate } from "../../src/ui/screens/receive/poll";

function gate(patch: Partial<ReceivePollGate> = {}): ReceivePollGate {
  return {
    ready: true,
    kind: "one-time",
    chain: "stellar",
    received: false,
    address: `G${"AB".repeat(27)}A`,
    ...patch,
  };
}

describe("shouldPollReceive", () => {
  it("polls the loaded one-time Stellar address", () => {
    expect(shouldPollReceive(gate())).toBe(true);
  });

  it("does not poll while the identity is still loading", () => {
    expect(shouldPollReceive(gate({ ready: false, address: undefined }))).toBe(false);
  });

  it("does not poll identity views, which have no concrete address to watch", () => {
    expect(shouldPollReceive(gate({ kind: "handle" }))).toBe(false);
    expect(shouldPollReceive(gate({ kind: "kivuli-name" }))).toBe(false);
  });

  it("does not poll without an address even when the view claims ready", () => {
    expect(shouldPollReceive(gate({ address: undefined }))).toBe(false);
  });

  it("stops once a payment landed on the shown address", () => {
    expect(shouldPollReceive(gate({ received: true }))).toBe(false);
  });

  it("keeps the cadence in whole seconds, not a hammering sub-second loop", () => {
    expect(RECEIVE_POLL_MS).toBeGreaterThanOrEqual(3_000);
    expect(RECEIVE_POLL_MS).toBeLessThanOrEqual(15_000);
  });
});
