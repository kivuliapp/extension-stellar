/**
 * v1 ships Stellar-only. This is a deliberate scope tripwire, not an incidental
 * assertion: the extension injects a Freighter-compatible Stellar provider and
 * nothing else, so a chain with no provider surface produces inbox notes no
 * dApp here can use.
 *
 * If you are enabling a chain, updating this test is step one — steps two and
 * three are the surfaces listed in the failure message below.
 */

import { describe, expect, it } from "vitest";
import { ENABLED_CHAINS, isChainEnabled } from "../src/lib/config";

const ENABLE_CHECKLIST = `
Enabling a chain means more than flipping ENABLED_CHAINS. Check:
  - src/inpage: does a provider for this chain get injected at all?
  - src/background/derivation.ts: per-origin keys for this chain's curve
  - src/lib/messages.ts: ScannedOutput["chain"] must model it
  - src/ui screens: asset word, decimals, explorer links
  - src/lib/config.ts: a network table entry with working RPC defaults
`;

describe("v1 chain scope", () => {
  it("ships Stellar only", () => {
    expect(ENABLED_CHAINS, ENABLE_CHECKLIST).toEqual(["stellar"]);
  });

  it("recognizes enabled chains and rejects everything else", () => {
    expect(isChainEnabled("stellar")).toBe(true);
    expect(isChainEnabled("ethereum")).toBe(false);
    expect(isChainEnabled("solana")).toBe(false);
    expect(isChainEnabled("")).toBe(false);
  });

  it("does not match on prefixes or casing", () => {
    // The scan cache keys outputs as "<chain>:<address>"; a sloppy check that
    // accepted "stellar:G…" would let a whole cache key through as a chain.
    expect(isChainEnabled("stellar:GABCDEF")).toBe(false);
    expect(isChainEnabled("Stellar")).toBe(false);
  });
});
