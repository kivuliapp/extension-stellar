/**
 * The export-key list is a join: accounts × spendable balances → only the
 * addresses actually holding money. An empty address in this list is noise at
 * best and a scare at worst, and a funded one MISSING from it means the user
 * cannot get their key out — both directions matter.
 */

import { describe, expect, it } from "vitest";
import { fundedAddressRows } from "../../src/ui/screens/settings/export-key-lib";
import type { Account, AssetBalance } from "../../src/ui/services/types";

function account(partial: Partial<Account> & { id: string }): Account {
  return {
    label: partial.id,
    address: `G${"A".repeat(55)}`,
    chain: "stellar",
    kind: "standalone",
    createdAt: 0,
    ...partial,
  };
}

function xlm(amount: string): AssetBalance {
  return {
    assetId: "xlm",
    symbol: "XLM",
    name: "Stellar Lumens",
    decimals: 7,
    amount,
    fiatValue: null,
    change24hPct: null,
  };
}

const USDC_ID = `USDC:G${"B".repeat(55)}`;

function usdc(amount: string): AssetBalance {
  return {
    assetId: USDC_ID,
    symbol: "USDC",
    name: "USD Coin",
    decimals: 7,
    amount,
    fiatValue: null,
    change24hPct: null,
    address: USDC_ID,
  };
}

describe("fundedAddressRows", () => {
  const note = account({
    id: "note:1",
    label: "Payment · GBBD…3C21",
    address: `G${"C".repeat(55)}`,
    kind: "standalone",
  });
  const site = account({
    id: "dapp:https://app.example.org",
    label: "app.example.org",
    address: `G${"D".repeat(55)}`,
    kind: "dapp-persistent",
    origin: "https://app.example.org",
  });

  it("keeps only addresses with a positive balance", () => {
    const rows = fundedAddressRows([note, site], {
      [note.id]: [xlm("500000000")],
      [site.id]: [xlm("0")],
    });
    expect(rows.map((r) => r.id)).toEqual([note.id]);
  });

  it("counts asset-only money as funded", () => {
    // Money that arrived as USDC is still money; hiding the address because its
    // XLM line reads zero would deny the key to exactly the note that needs it.
    const rows = fundedAddressRows([note], { [note.id]: [xlm("0"), usdc("120000000")] });
    expect(rows).toHaveLength(1);
    expect(rows[0].balanceLabel).toBe("12 USDC");
  });

  it("labels every positive balance and skips the zero ones", () => {
    const rows = fundedAddressRows([site], {
      [site.id]: [xlm("4200000"), usdc("0"), usdc("15000000")],
    });
    expect(rows[0].balanceLabel).toBe("0.42 XLM · 1.5 USDC");
  });

  it("maps account kinds onto the two warning shapes", () => {
    const rows = fundedAddressRows([note, site], {
      [note.id]: [xlm("1")],
      [site.id]: [xlm("1")],
    });
    expect(rows.find((r) => r.id === note.id)?.kind).toBe("payment");
    expect(rows.find((r) => r.id === site.id)?.kind).toBe("site-wallet");
  });

  it("treats a missing balance entry as empty, never as an error", () => {
    expect(fundedAddressRows([note], {})).toEqual([]);
  });

  it("refuses to be fooled by malformed amounts", () => {
    const rows = fundedAddressRows([note], {
      [note.id]: [{ ...xlm("1"), amount: "not-a-number" }],
    });
    expect(rows).toEqual([]);
  });

  it("preserves the incoming account order", () => {
    const rows = fundedAddressRows([site, note], {
      [note.id]: [xlm("1")],
      [site.id]: [xlm("1")],
    });
    expect(rows.map((r) => r.id)).toEqual([site.id, note.id]);
  });
});
