/**
 * Issued assets ("tokens" in the UI). Unlike an EVM chain there is no
 * per-token contract read: Horizon hands every trustline balance back with
 * the account, so the imported list only decides what gets NAMED, never what
 * gets seen. These pin the CODE:ISSUER validation (a typo'd issuer must be
 * refused at import time, not rendered as a zero balance forever), the
 * Horizon-checked import, the per-network storage keying, and the raw
 * 7-decimal conversions every balance view depends on.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HorizonAccount } from "../src/background/stellar-rpc";

const ISSUER = "G" + "A".repeat(55);
const OTHER_ISSUER = "G" + "B".repeat(55);
const USDC = `USDC:${ISSUER}`;

function installChromeStub() {
  const local = new Map<string, unknown>();
  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: async (key: string) => {
          const v = local.get(key);
          return v === undefined ? {} : { [key]: JSON.parse(JSON.stringify(v)) };
        },
        set: async (items: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(items)) local.set(k, v);
        },
        remove: async (key: string | string[]) => {
          for (const k of Array.isArray(key) ? key : [key]) local.delete(k);
        },
      },
    },
  });
  return local;
}

/** Horizon /assets answers, keyed by "code:issuer"; everything else 404s. */
const knownAssets = new Set<string>();
const accounts = new Map<string, HorizonAccount>();
const fetchMock = vi.fn(async (input: unknown) => {
  const url = String(input);
  if (url.includes("/assets?")) {
    const parsed = new URL(url);
    const code = parsed.searchParams.get("asset_code") ?? "";
    const issuer = parsed.searchParams.get("asset_issuer") ?? "";
    const records = knownAssets.has(`${code}:${issuer}`) ? [{ asset_code: code }] : [];
    return { ok: true, status: 200, json: async () => ({ _embedded: { records } }) };
  }
  const account = url.match(/\/accounts\/([A-Z0-9]+)$/);
  if (account) {
    const body = accounts.get(account[1]);
    if (!body) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => body };
  }
  throw new Error(`unexpected fetch: ${url}`);
});

function horizonAccountFixture(
  native: string,
  assets: Array<{ code: string; issuer: string; balance: string }> = [],
): HorizonAccount {
  return {
    id: "G" + "C".repeat(55),
    sequence: "1",
    subentry_count: assets.length,
    num_sponsoring: 0,
    num_sponsored: 0,
    balances: [
      { asset_type: "native", balance: native },
      ...assets.map((a) => ({
        asset_type: "credit_alphanum4",
        asset_code: a.code,
        asset_issuer: a.issuer,
        balance: a.balance,
      })),
    ],
  };
}

let store: Map<string, unknown>;

beforeEach(() => {
  vi.resetModules();
  store = installChromeStub();
  knownAssets.clear();
  accounts.clear();
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("asset id validation", () => {
  it("parses a well-formed CODE:ISSUER", async () => {
    const { parseAssetId, assetIdOf } = await import("../src/background/tokens");
    expect(parseAssetId(USDC)).toEqual({ code: "USDC", issuer: ISSUER });
    expect(assetIdOf("USDC", ISSUER)).toBe(USDC);
    // Codes run 1 to 12 alphanumeric characters on-chain.
    expect(parseAssetId(`X:${ISSUER}`).code).toBe("X");
    expect(parseAssetId(`ABCDEFGHIJKL:${ISSUER}`).code).toBe("ABCDEFGHIJKL");
  });

  it("refuses malformed codes and issuers with one actionable message", async () => {
    const { parseAssetId } = await import("../src/background/tokens");
    const bad = [
      "USDC", // no issuer at all
      `:${ISSUER}`, // empty code
      `ABCDEFGHIJKLM:${ISSUER}`, // 13-character code
      `US-D:${ISSUER}`, // non-alphanumeric code
      "USDC:0x1111111111111111111111111111111111111111", // an EVM address is not an issuer
      "USDC:GABC", // truncated strkey
      `USDC:${ISSUER.toLowerCase()}`, // strkeys are upper-case base32
    ];
    for (const id of bad) {
      expect(() => parseAssetId(id), id).toThrow(/CODE:ISSUER/);
    }
  });
});

describe("importing assets", () => {
  it("imports an asset Horizon knows and stores it under the active network", async () => {
    knownAssets.add(USDC);
    const { importToken, listTokens, importedTokenCount } = await import(
      "../src/background/tokens"
    );

    const token = await importToken(USDC);
    expect(token).toMatchObject({ id: USDC, code: "USDC", issuer: ISSUER, decimals: 7 });

    expect((await listTokens()).map((t) => t.id)).toEqual([USDC]);
    expect(await importedTokenCount()).toBe(1);
    // Keyed per network: the same issuer G address means a DIFFERENT asset on
    // a different network, so a global list would lie after a network switch.
    expect(store.has("kivuli:tokens:testnet")).toBe(true);
    expect(store.has("kivuli:tokens")).toBe(false);
  });

  it("refuses an asset Horizon has never seen, and stores nothing", async () => {
    const { importToken, importedTokenCount } = await import("../src/background/tokens");
    await expect(importToken(`FAKE:${OTHER_ISSUER}`)).rejects.toThrow(/No such asset/);
    expect(await importedTokenCount()).toBe(0);
    expect(store.has("kivuli:tokens:testnet")).toBe(false);
  });

  it("refuses a malformed id before ever touching the network", async () => {
    const { importToken } = await import("../src/background/tokens");
    await expect(importToken("USDC:not-an-issuer")).rejects.toThrow(/CODE:ISSUER/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("imports the same asset once, however many times it is added", async () => {
    knownAssets.add(USDC);
    const { importToken, listTokens } = await import("../src/background/tokens");
    await importToken(USDC);
    await importToken(USDC);
    expect((await listTokens()).map((t) => t.id)).toEqual([USDC]);
  });

  it("removes an imported asset", async () => {
    knownAssets.add(USDC);
    const { importToken, removeToken, listTokens } = await import("../src/background/tokens");
    await importToken(USDC);
    await removeToken(USDC);
    expect(await listTokens()).toEqual([]);
  });

  it("migrates the pre-network global list into the active network once", async () => {
    store.set("kivuli:tokens", [
      { id: USDC, code: "USDC", issuer: ISSUER, symbol: "USDC", name: "USDC", decimals: 7 },
    ]);
    const { listTokens } = await import("../src/background/tokens");
    expect((await listTokens()).map((t) => t.id)).toEqual([USDC]);
    expect(store.has("kivuli:tokens")).toBe(false);
    expect(store.has("kivuli:tokens:testnet")).toBe(true);
  });

  it("clears every network's list on a wallet erase", async () => {
    knownAssets.add(USDC);
    const { importToken, clearTokens, listTokens } = await import("../src/background/tokens");
    await importToken(USDC);
    await clearTokens();
    expect(await listTokens()).toEqual([]);
    expect(store.has("kivuli:tokens:testnet")).toBe(false);
  });

  it("ships no curated list: testnet has no registry worth endorsing", async () => {
    const { curatedTokens } = await import("../src/background/tokens");
    expect(curatedTokens()).toEqual([]);
  });
});

describe("assetBalancesOfAccount", () => {
  it("skips the native line and zero balances, converts 7-decimal raw units", async () => {
    const { assetBalancesOfAccount } = await import("../src/background/tokens");
    const balances = assetBalancesOfAccount(
      horizonAccountFixture("3.0000000", [
        { code: "USDC", issuer: ISSUER, balance: "12.5" },
        { code: "EMPT", issuer: OTHER_ISSUER, balance: "0.0000000" },
      ]),
    );
    // The zero-balance trustline is noise, not money; native is its own field.
    expect(balances).toEqual({
      [USDC]: { symbol: "USDC", decimals: 7, raw: "125000000" },
    });
  });

  it("reports undefined for missing accounts and asset-free accounts", async () => {
    const { assetBalancesOfAccount } = await import("../src/background/tokens");
    expect(assetBalancesOfAccount(null)).toBeUndefined();
    expect(assetBalancesOfAccount(horizonAccountFixture("1.0000000"))).toBeUndefined();
  });
});

describe("accountBalances", () => {
  const ADDRESS = "G" + "C".repeat(55);

  it("returns native stroops plus every positive asset line", async () => {
    accounts.set(
      ADDRESS,
      horizonAccountFixture("2.5000000", [{ code: "USDC", issuer: ISSUER, balance: "0.15" }]),
    );
    const { accountBalances } = await import("../src/background/tokens");
    expect(await accountBalances(ADDRESS)).toEqual({
      native: "25000000",
      tokens: { [USDC]: "1500000" },
    });
  });

  it("reads an unfunded account as zero, not as an error", async () => {
    const { accountBalances } = await import("../src/background/tokens");
    expect(await accountBalances(ADDRESS)).toEqual({ native: "0", tokens: {} });
  });
});
