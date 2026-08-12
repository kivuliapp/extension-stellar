/**
 * Send budgeting: what a send costs, what "send everything" means on a chain
 * with minimum balances, and how a MAX send survives its quote going stale
 * between review and submit.
 *
 * Stellar's twist over an EVM chain: an account cannot spend below its
 * reserve, so every budget subtracts the reserve alongside the fee, and a
 * createAccount below the destination's own minimum fails on-chain no matter
 * how much the sender holds. These pin that arithmetic, the Horizon
 * result-code detection of "cannot afford it", and the single silent
 * downward re-clamp a MAX send gets.
 */

import { describe, expect, it, vi } from "vitest";
import {
  formatTokenUnits,
  isInsufficientFundsError,
  maxSendableStroops,
  resolveSendValue,
  resolveTokenSendValue,
  sendWithReclamp,
  tokenSendBlockerCopy,
  totalSendCost,
  type SendCosts,
} from "../src/background/send-budget";
import { HorizonError } from "../src/background/stellar-rpc";

/** A plain send from an account holding nothing but its 2-unit reserve. */
function costs(overrides: Partial<SendCosts> = {}): SendCosts {
  return {
    fee: 100n,
    announceFee: 0n,
    reserve: 10_000_000n, // 1 XLM at the current 0.5 XLM base reserve
    newAccountMinimum: 0n,
    ...overrides,
  };
}

describe("send cost arithmetic", () => {
  it("totals the transfer fee plus the announce reserve", () => {
    expect(totalSendCost(costs())).toBe(100n);
    expect(totalSendCost(costs({ announceFee: 500_000n }))).toBe(500_100n);
  });

  it("keeps the source's reserve out of every MAX", () => {
    // The reserve is unspendable by protocol; a MAX that included it would
    // submit an amount Horizon rejects with op_underfunded every time.
    const c = costs();
    expect(maxSendableStroops(30_000_000n, c)).toBe(30_000_000n - 10_000_000n - 100n);
  });

  it("reports zero sendable when reserve plus fee eat the whole balance", () => {
    const c = costs();
    expect(maxSendableStroops(10_000_100n, c)).toBe(0n);
    expect(maxSendableStroops(10_000_099n, c)).toBe(0n); // never negative
    expect(maxSendableStroops(10_000_101n, c)).toBe(1n);
  });

  it("reserves the announce leg only for stealth sends", () => {
    const stealth = costs({ announceFee: 500_000n });
    const balance = 30_000_000n;
    expect(maxSendableStroops(balance, stealth)).toBe(
      balance - stealth.reserve - stealth.fee - stealth.announceFee,
    );
  });
});

describe("resolveSendValue", () => {
  const balance = 30_000_000n; // 3 XLM

  it("clamps a MAX send down to what the fresh budget allows", () => {
    const c = costs();
    const staleAmount = balance - 50n; // stale quote left too little for the fee
    const res = resolveSendValue({ requested: staleAmount, max: true, balance, costs: c });
    expect(res).toEqual({ kind: "ok", value: maxSendableStroops(balance, c) });
  });

  it("never clamps a MAX send upward past the reviewed amount", () => {
    // The user approved a number on the review screen; sending MORE than it
    // because the balance grew would move money they never signed off on.
    const c = costs();
    const res = resolveSendValue({ requested: 1_000n, max: true, balance, costs: c });
    expect(res).toEqual({ kind: "ok", value: 1_000n });
  });

  it("reports nothing-to-send when a MAX resolves to zero", () => {
    const c = costs();
    const res = resolveSendValue({
      requested: 5n,
      max: true,
      balance: c.reserve + c.fee,
      costs: c,
    });
    expect(res).toEqual({ kind: "nothing-to-send" });
  });

  it("never adjusts an exact amount, in either direction", () => {
    // Quietly sending less than the user typed is worse than refusing.
    const c = costs();
    expect(resolveSendValue({ requested: 1_000n, max: false, balance, costs: c })).toEqual({
      kind: "ok",
      value: 1_000n,
    });
    const ceiling = maxSendableStroops(balance, c);
    expect(resolveSendValue({ requested: balance, max: false, balance, costs: c })).toEqual({
      kind: "insufficient",
      missing: balance - ceiling,
    });
  });

  it("refuses a createAccount below the new account's own minimum", () => {
    // Funding a fresh account with less than its base reserve fails on-chain
    // (op_low_reserve) regardless of what the sender can afford.
    const c = costs({ newAccountMinimum: 10_000_000n });
    const res = resolveSendValue({ requested: 5_000_000n, max: false, balance, costs: c });
    expect(res).toEqual({ kind: "below-account-minimum", minimum: 10_000_000n });
  });

  it("applies the new-account minimum to a clamped MAX too", () => {
    // A MAX from a nearly-empty source can clamp BELOW the destination's
    // minimum; submitting it anyway would fail at the last step.
    const c = costs({ newAccountMinimum: 10_000_000n });
    const res = resolveSendValue({
      requested: 5_000_000n,
      max: true,
      balance: c.reserve + c.fee + 5_000_000n,
      costs: c,
    });
    expect(res).toEqual({ kind: "below-account-minimum", minimum: 10_000_000n });
  });
});

describe("resolveTokenSendValue", () => {
  const c = costs();
  const nativeEnough = c.reserve + c.fee; // exactly covers fee above reserve

  it("gates on the XLM side first: fees are native-only", () => {
    // A source stuffed with assets but short on XLM cannot pay the fee, and
    // the shortfall reported is XLM, not asset units.
    const res = resolveTokenSendValue({
      requested: 1n,
      max: false,
      tokenBalance: 1_000_000n,
      nativeBalance: nativeEnough - 40n,
      costs: c,
    });
    expect(res).toEqual({ kind: "insufficient-native", missing: 40n });
  });

  it("clamps a MAX to the token balance, never above the requested amount", () => {
    const clamped = resolveTokenSendValue({
      requested: 2_000_000n,
      max: true,
      tokenBalance: 1_500_000n,
      nativeBalance: nativeEnough,
      costs: c,
    });
    expect(clamped).toEqual({ kind: "ok", value: 1_500_000n });

    const reviewed = resolveTokenSendValue({
      requested: 100n,
      max: true,
      tokenBalance: 1_500_000n,
      nativeBalance: nativeEnough,
      costs: c,
    });
    expect(reviewed).toEqual({ kind: "ok", value: 100n });
  });

  it("refuses an exact amount above the token balance, naming the gap", () => {
    const res = resolveTokenSendValue({
      requested: 2_000_000n,
      max: false,
      tokenBalance: 1_500_000n,
      nativeBalance: nativeEnough,
      costs: c,
    });
    expect(res).toEqual({ kind: "insufficient-token", missing: 500_000n });
  });

  it("reports nothing-to-send for a MAX over an empty token balance", () => {
    const res = resolveTokenSendValue({
      requested: 1n,
      max: true,
      tokenBalance: 0n,
      nativeBalance: nativeEnough,
      costs: c,
    });
    expect(res).toEqual({ kind: "nothing-to-send" });
  });
});

describe("formatTokenUnits and blocker copy", () => {
  it("renders 7-decimal raw units the way Horizon does", () => {
    expect(formatTokenUnits(125_000_000n, 7)).toBe("12.5");
    expect(formatTokenUnits(1n, 7)).toBe("0.0000001");
    expect(formatTokenUnits(0n, 7)).toBe("0");
    expect(formatTokenUnits(42n, 0)).toBe("42");
  });

  it("writes each blocker in the asset's own units", () => {
    expect(tokenSendBlockerCopy({ kind: "ok", value: 1n }, "USDC", 7)).toBeUndefined();
    expect(tokenSendBlockerCopy({ kind: "nothing-to-send" }, "USDC", 7)).toContain("USDC");
    expect(
      tokenSendBlockerCopy({ kind: "insufficient-token", missing: 5_000_000n }, "USDC", 7),
    ).toContain("0.5 USDC");
    expect(
      tokenSendBlockerCopy({ kind: "insufficient-native", missing: 1n }, "USDC", 7),
    ).toMatch(/XLM/);
  });
});

describe("isInsufficientFundsError", () => {
  it("recognizes Horizon result codes on a HorizonError", () => {
    expect(
      isInsufficientFundsError(
        new HorizonError("Transaction failed: tx_failed, op_underfunded.", 400, {
          transaction: "tx_failed",
          operations: ["op_underfunded"],
        }),
      ),
    ).toBe(true);
    expect(
      isInsufficientFundsError(
        new HorizonError("Transaction failed: tx_insufficient_balance.", 400, {
          transaction: "tx_insufficient_balance",
        }),
      ),
    ).toBe(true);
    expect(
      isInsufficientFundsError(
        new HorizonError("Transaction failed: tx_failed, op_low_reserve.", 400, {
          transaction: "tx_failed",
          operations: ["op_low_reserve"],
        }),
      ),
    ).toBe(true);
  });

  it("recognizes the codes in a plain message that never carried resultCodes", () => {
    expect(isInsufficientFundsError(new Error("tx_failed, op_underfunded"))).toBe(true);
    expect(isInsufficientFundsError(new Error("op_low_reserve"))).toBe(true);
  });

  it("says no to everything else", () => {
    expect(isInsufficientFundsError(new Error("User rejected the request."))).toBe(false);
    expect(isInsufficientFundsError(new Error("tx_bad_seq"))).toBe(false);
    expect(
      isInsufficientFundsError(
        new HorizonError("Transaction failed: tx_bad_seq.", 400, { transaction: "tx_bad_seq" }),
      ),
    ).toBe(false);
    expect(isInsufficientFundsError("weird throw")).toBe(false);
  });
});

describe("sendWithReclamp", () => {
  const insufficient = new HorizonError("Transaction failed: tx_failed, op_underfunded.", 400, {
    transaction: "tx_failed",
    operations: ["op_underfunded"],
  });

  it("submits once when nothing drifts", async () => {
    const submit = vi.fn().mockResolvedValue("hash1");
    const refreshCeiling = vi.fn();
    const out = await sendWithReclamp({ max: false, value: 1_000n, refreshCeiling, submit });
    expect(out).toEqual({ result: "hash1", value: 1_000n });
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith(1_000n);
    expect(refreshCeiling).not.toHaveBeenCalled();
  });

  it("re-clamps a MAX send once, downward, when Horizon says underfunded", async () => {
    // The incident this guards: a MAX quoted minutes ago loses a race with a
    // fee bump or another spend from the same source; one refreshed retry
    // converts an opaque last-step failure into the send the user asked for.
    const submit = vi.fn().mockRejectedValueOnce(insufficient).mockResolvedValueOnce("hash2");
    const refreshCeiling = vi.fn().mockResolvedValue(900n);
    const out = await sendWithReclamp({ max: true, value: 1_000n, refreshCeiling, submit });
    expect(refreshCeiling).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledTimes(2);
    expect(submit).toHaveBeenLastCalledWith(900n);
    expect(out).toEqual({ result: "hash2", value: 900n });
  });

  it("never retries a non-MAX send: the user named an exact figure", async () => {
    const submit = vi.fn().mockRejectedValue(insufficient);
    const refreshCeiling = vi.fn();
    await expect(
      sendWithReclamp({ max: false, value: 1_000n, refreshCeiling, submit }),
    ).rejects.toThrow(/op_underfunded/);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(refreshCeiling).not.toHaveBeenCalled();
  });

  it("does not retry failures that are not about funds", async () => {
    const submit = vi.fn().mockRejectedValue(new Error("tx_bad_seq"));
    const refreshCeiling = vi.fn();
    await expect(
      sendWithReclamp({ max: true, value: 1_000n, refreshCeiling, submit }),
    ).rejects.toThrow("tx_bad_seq");
    expect(submit).toHaveBeenCalledTimes(1);
    expect(refreshCeiling).not.toHaveBeenCalled();
  });

  it("surfaces the original failure when the fresh ceiling is not lower", async () => {
    // A ceiling at or above the failed value means the refresh learned
    // nothing; re-broadcasting the same number would just fail again.
    const submit = vi.fn().mockRejectedValue(insufficient);
    const refreshCeiling = vi.fn().mockResolvedValue(1_000n);
    await expect(
      sendWithReclamp({ max: true, value: 1_000n, refreshCeiling, submit }),
    ).rejects.toThrow(/op_underfunded/);
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("surfaces the original failure when nothing is sendable anymore", async () => {
    const submit = vi.fn().mockRejectedValue(insufficient);
    const refreshCeiling = vi.fn().mockResolvedValue(0n);
    await expect(
      sendWithReclamp({ max: true, value: 1_000n, refreshCeiling, submit }),
    ).rejects.toThrow(/op_underfunded/);
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("retries exactly once, then lets the failure surface", async () => {
    const submit = vi.fn().mockRejectedValue(insufficient);
    const refreshCeiling = vi.fn().mockResolvedValue(900n);
    await expect(
      sendWithReclamp({ max: true, value: 1_000n, refreshCeiling, submit }),
    ).rejects.toThrow(/op_underfunded/);
    expect(submit).toHaveBeenCalledTimes(2);
    expect(refreshCeiling).toHaveBeenCalledTimes(1);
  });
});
