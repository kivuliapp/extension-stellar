/**
 * Fee display must never pass through Number. The bug class this pins: a fee
 * quote rendered via Number → toPrecision comes out in exponential notation
 * for small values. The formatter is bigint fixed-point off the stroop string:
 * full precision, trimmed to two significant fraction digits, with a floor
 * sentinel for anything below one stroop.
 */

import { describe, expect, it } from "vitest";
import { formatFeeXlm } from "../../src/ui/lib/format";

describe("formatFeeXlm", () => {
  it("renders the base network fee in plain decimals", () => {
    // 100 stroops — the classic per-operation base fee.
    expect(formatFeeXlm("100")).toBe("0.00001");
  });

  it("never yields exponential notation across fee magnitudes", () => {
    for (const stroops of ["1", "100", "500000", "123456789", "50000000000"]) {
      expect(formatFeeXlm(stroops)).not.toMatch(/[eE]/);
    }
  });

  it("trims to two significant fraction digits without rounding", () => {
    // 0.0129999 trims to 0.012, never rounds up to 0.013.
    expect(formatFeeXlm("129999")).toBe("0.012");
    expect(formatFeeXlm("12345678")).toBe("1.23");
    // Significance is counted in the fraction, so leading zeros are kept.
    expect(formatFeeXlm("10000024")).toBe("1.0000024");
  });

  it("drops a trailing zero inside the significant pair", () => {
    // 0.0000020 → the second significant digit is a zero; "0.000002" is exact.
    expect(formatFeeXlm("20")).toBe("0.000002");
  });

  it("renders whole-XLM fees without a fraction", () => {
    expect(formatFeeXlm("10000000")).toBe("1");
    expect(formatFeeXlm("20000000")).toBe("2");
  });

  it("renders the one-stroop floor exactly", () => {
    // One stroop IS 0.0000001 XLM — representable, never the sentinel.
    expect(formatFeeXlm("1")).toBe("0.0000001");
  });

  it("reads zero, junk, and absence as no quote", () => {
    expect(formatFeeXlm("0")).toBeNull();
    expect(formatFeeXlm("0x64")).toBeNull();
    expect(formatFeeXlm("1e-7")).toBeNull();
    expect(formatFeeXlm("")).toBeNull();
    expect(formatFeeXlm(undefined)).toBeNull();
  });
});
