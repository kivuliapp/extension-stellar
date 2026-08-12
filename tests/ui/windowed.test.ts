/**
 * The send sheet at scale: windowing arithmetic and the sheet's filter and
 * aggregate helpers. The sheet must behave identically at 3 rows and 1000;
 * the slice math is what makes the second case cheap.
 */

import { describe, expect, it } from "vitest";
import { windowSlice } from "../../src/ui/lib/windowed";
import { matchesFilter, summarizeSpendables } from "../../src/ui/screens/send/AssetSheet";
import type { SpendableAsset } from "../../src/ui/screens/send/flow";
import type { Account, AssetBalance } from "../../src/ui/services/types";

describe("windowSlice", () => {
  const base = { rowHeight: 56, viewport: 400, overscan: 6 };

  it("renders everything when the list fits", () => {
    const s = windowSlice({ ...base, count: 5, scrollTop: 0 });
    expect(s).toEqual({ start: 0, end: 5, topPad: 0, bottomPad: 0 });
  });

  it("renders a bounded slice of a huge list", () => {
    const s = windowSlice({ ...base, count: 1000, scrollTop: 0 });
    expect(s.start).toBe(0);
    // ceil(400/56)=8 visible + 6 overscan.
    expect(s.end).toBe(14);
    expect(s.bottomPad).toBe((1000 - 14) * 56);
  });

  it("keeps the slice centered on the scroll position with spacers summing to the total", () => {
    const count = 1000;
    const scrollTop = 500 * 56;
    const s = windowSlice({ ...base, count, scrollTop });
    expect(s.start).toBe(500 - 6);
    expect(s.end).toBe(500 + 8 + 6);
    const rendered = (s.end - s.start) * 56;
    expect(s.topPad + rendered + s.bottomPad).toBe(count * 56);
  });

  it("clamps a stale scrollTop after the list shrinks under it", () => {
    // Was scrolled to row 900, then a filter cut the list to 20 rows.
    const s = windowSlice({ ...base, count: 20, scrollTop: 900 * 56 });
    expect(s.end).toBe(20);
    expect(s.start).toBeGreaterThanOrEqual(0);
    expect(s.bottomPad).toBe(0);
  });

  it("handles an empty list", () => {
    expect(windowSlice({ ...base, count: 0, scrollTop: 0 })).toEqual({
      start: 0,
      end: 0,
      topPad: 0,
      bottomPad: 0,
    });
  });
});

const USDC_ID = `USDC:G${"B".repeat(55)}`;

function spendable(overrides: {
  label?: string;
  origin?: string;
  address?: string;
  symbol?: string;
  assetId?: string;
  amount?: string;
  fiatValue?: number | null;
}): SpendableAsset {
  const account: Account = {
    id: "acc-1",
    label: overrides.label ?? "Payment · GB7F…3C21",
    origin: overrides.origin,
    address: overrides.address ?? `GB7F${"A".repeat(48)}3C21`,
    chain: "stellar",
    kind: "standalone",
    createdAt: 0,
  };
  const asset: AssetBalance = {
    assetId: overrides.assetId ?? "xlm",
    symbol: overrides.symbol ?? "XLM",
    name: overrides.symbol ?? "Stellar Lumens",
    decimals: 7,
    amount: overrides.amount ?? "10000000",
    fiatValue: overrides.fiatValue ?? null,
    change24hPct: null,
  };
  return { account, asset };
}

describe("matchesFilter", () => {
  it("matches symbol, site label, and address substring, case-insensitively", () => {
    const s = spendable({ label: "app.stellarx.com", symbol: "USDC", assetId: USDC_ID });
    expect(matchesFilter(s, "usdc")).toBe(true);
    expect(matchesFilter(s, "stellarx")).toBe(true);
    expect(matchesFilter(s, "gb7f")).toBe(true);
    expect(matchesFilter(s, "solana")).toBe(false);
    expect(matchesFilter(s, "")).toBe(true);
  });
});

describe("summarizeSpendables", () => {
  it("counts sources and sums the XLM", () => {
    const rows = [
      spendable({ amount: "10000000" }),
      spendable({ amount: "5000000" }),
      spendable({ symbol: "USDC", assetId: USDC_ID, amount: "12345" }),
    ];
    expect(summarizeSpendables(rows, "USD")).toBe("3 sources · 1.5 XLM");
  });

  it("uses the singular for one source and skips a zero XLM total", () => {
    expect(
      summarizeSpendables([spendable({ symbol: "USDC", assetId: USDC_ID })], "USD"),
    ).toBe("1 source");
  });
});
