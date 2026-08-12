/**
 * What the inbox may claim about a note, and what it may offer to do with it.
 *
 * Two different things produce a stealth address with no usable native balance,
 * and the inbox has to survive both: a note this wallet already swept (the
 * sweep leaves the account's base reserve behind, so it is never exactly zero —
 * and `sweptTo` does not survive an erase-and-restore), and an asset-only
 * payment, whose native balance was never funded past its reserve. Neither is
 * money the user can act on here; neither may be presented as "waiting".
 */

import { describe, expect, it } from "vitest";
import { isWaiting, noteState } from "../../src/ui/screens/home/lib";
import type { ScannedOutput } from "../../src/lib/messages";

const ADDR = "GDUMMYNOTEADDRESSAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA2";

function note(patch: Partial<ScannedOutput> = {}): ScannedOutput {
  return {
    id: `stellar:${ADDR}`,
    chain: "stellar",
    source: "native",
    stealthAddress: ADDR,
    txHash: "ab".repeat(32),
    balance: "1000000000", // 100 XLM
    discoveredAt: 1,
    ...patch,
  };
}

describe("noteState", () => {
  it("calls a funded note movable", () => {
    expect(noteState(note())).toBe("movable");
    expect(isWaiting(note())).toBe(true);
  });

  it("calls a note this device swept moved", () => {
    expect(noteState(note({ sweptTo: "GDESTINATION" }))).toBe("moved");
    expect(isWaiting(note({ sweptTo: "GDESTINATION" }))).toBe(false);
  });

  it("treats the reserve a sweep leaves behind as nothing to move", () => {
    // A sweep moves balance - reserve - fee, so a swept address keeps its base
    // reserve (1 XLM on a bare account). Requiring exactly "0" here meant every
    // swept note came back as waiting money after a restore wiped sweptTo.
    expect(noteState(note({ balance: "10000000", sweptTo: undefined }))).toBe(
      "nothing-to-move",
    );
    expect(isWaiting(note({ balance: "10000000" }))).toBe(false);
  });

  it("treats an empty address as nothing to move", () => {
    expect(noteState(note({ balance: "0" }))).toBe("nothing-to-move");
  });

  it("keeps a note actionable while its balance has not been read", () => {
    // null is "not priced yet", not "empty" — a note discovered seconds ago has
    // to stay visible and sweepable until its first balance lands.
    expect(noteState(note({ balance: null }))).toBe("movable");
  });

  it("keeps a payment worth more than its reserve and fee actionable", () => {
    // 2 XLM clears the fallback floor (reserve + fee = 10,000,100 stroops).
    expect(noteState(note({ balance: "20000000" }))).toBe("movable");
  });

  it("respects the scanner's live dust floor over the fallback", () => {
    // The scanner quotes reserve + fee itself; a balance above the fallback but
    // below the live floor still cannot pay for its own sweep.
    expect(noteState(note({ balance: "20000000" }), "30000000")).toBe("nothing-to-move");
  });

  it("does not choke on a malformed balance", () => {
    expect(noteState(note({ balance: "not-a-number" }))).toBe("movable");
  });
});

/**
 * Asset money must be SEEN even though this build's sweep can only move XLM: a
 * wallet whose only payment is USDC is not empty. It counts as waiting, but
 * Move is never offered for it.
 */
describe("noteState with token balances", () => {
  const usdc = {
    "USDC:GBBDISSUERAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA": {
      symbol: "USDC",
      decimals: 7,
      raw: "1500000",
    },
  };

  it("calls an asset-only payment token-only, and counts it as waiting", () => {
    const n = note({ balance: "0", tokenBalances: usdc });
    expect(noteState(n)).toBe("token-only");
    expect(isWaiting(n)).toBe(true);
  });

  it("keeps a note with movable XLM movable even when assets sit beside it", () => {
    expect(noteState(note({ tokenBalances: usdc }))).toBe("movable");
  });

  it("shows asset money at a swept address instead of calling it moved", () => {
    // The sweep moved the XLM out; the USDC never left with it.
    const n = note({ balance: "0", sweptTo: "GDESTINATION", tokenBalances: usdc });
    expect(noteState(n)).toBe("token-only");
    expect(isWaiting(n)).toBe(true);
  });

  it("ignores zero and malformed token entries", () => {
    const zero = {
      "USDC:GBBDISSUERAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA": {
        symbol: "USDC",
        decimals: 7,
        raw: "0",
      },
    };
    const bad = {
      "USDC:GBBDISSUERAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA": {
        symbol: "USDC",
        decimals: 7,
        raw: "not-a-number",
      },
    };
    expect(noteState(note({ balance: "0", tokenBalances: zero }))).toBe("nothing-to-move");
    expect(noteState(note({ balance: "0", tokenBalances: bad }))).toBe("nothing-to-move");
  });

  it("treats reserve-only XLM plus assets as token-only, not nothing-to-move", () => {
    expect(noteState(note({ balance: "10000000", tokenBalances: usdc }))).toBe("token-only");
  });
});
