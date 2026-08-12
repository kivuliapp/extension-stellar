/**
 * The event-driven half of receive discovery: a minted address must be
 * checkable IMMEDIATELY, not on the next alarm tick. The original bug: a
 * payment sent to a freshly minted address stayed invisible until a full
 * browser restart, because the only recurring trigger was the 2-minute alarm
 * and its pass could wedge or be skipped entirely. These pin the targeted
 * Horizon check that mint, popup open, and the Receive fast poll now use:
 * one /accounts read, no client, no cursor.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HorizonAccount } from "../src/background/stellar-rpc";

const IKM = `0x${"11".repeat(32)}` as const;
const resume = vi.fn(async (): Promise<Uint8Array | null> => new Uint8Array([1]));
let currentMeta = "";

vi.mock("../src/background/keyring", () => ({
  resume: () => resume(),
  requireIkmHex: async () => IKM,
  onLock: () => {},
}));
vi.mock("../src/background/opaque-session", () => ({
  getMetaAddress: async () => currentMeta,
  getClient: async () => {
    throw new Error("the targeted check must not build the client");
  },
  getIdentity: async () => {
    throw new Error("the targeted check must not need the identity");
  },
}));

function installChromeStub() {
  const local = new Map<string, unknown>();
  const session = new Map<string, unknown>();
  const area = (store: Map<string, unknown>) => ({
    get: async (key: string) => {
      const value = store.get(key);
      return value === undefined ? {} : { [key]: JSON.parse(JSON.stringify(value)) };
    },
    set: async (items: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(items)) store.set(k, v);
    },
    remove: async (key: string | string[]) => {
      for (const k of Array.isArray(key) ? key : [key]) store.delete(k);
    },
  });
  vi.stubGlobal("chrome", {
    storage: { local: area(local), session: area(session) },
    alarms: { create: async () => {}, clear: async () => {} },
  });
  return { local };
}

const ISSUER = "G" + "A".repeat(55);

/** Horizon /accounts answers by address; absent means 404 (unfunded). */
const accounts = new Map<string, HorizonAccount>();
const fetchMock = vi.fn(async (input: unknown) => {
  const url = String(input);
  const m = url.match(/\/accounts\/([A-Z0-9]+)$/);
  if (!m) throw new Error(`unexpected fetch: ${url}`);
  const body = accounts.get(m[1]);
  if (!body) return { ok: false, status: 404, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => body };
});

function fund(
  address: string,
  nativeXlm: string,
  assets: Array<{ code: string; balance: string }> = [],
) {
  accounts.set(address, {
    id: address,
    sequence: "1",
    subentry_count: assets.length,
    num_sponsoring: 0,
    num_sponsored: 0,
    balances: [
      { asset_type: "native", balance: nativeXlm },
      ...assets.map((a) => ({
        asset_type: "credit_alphanum4",
        asset_code: a.code,
        asset_issuer: ISSUER,
        balance: a.balance,
      })),
    ],
  });
}

beforeEach(async () => {
  vi.resetModules();
  installChromeStub();
  resume.mockResolvedValue(new Uint8Array([1]));
  accounts.clear();
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  const { deriveKeysFromSignature, keysToStealthMetaAddress, stealthMetaAddressToHex } =
    await import("@opaquecash/stellar/crypto");
  const keys = deriveKeysFromSignature(IKM);
  currentMeta = stealthMetaAddressToHex(
    keysToStealthMetaAddress(keys.viewingKey, keys.spendingKey).metaAddress,
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("checkReceiveAddress", () => {
  it("finds money on a just-minted address without a scan pass", async () => {
    const { mintReceiveAddress, currentReceiveAddress, listReceiveAddresses } = await import(
      "../src/background/receive"
    );
    const { checkReceiveAddress, scannerState } = await import("../src/background/scanner");

    const minted = await mintReceiveAddress();

    // Nothing there yet: no note, and the address stays on offer.
    expect(await checkReceiveAddress(minted.address)).toEqual({ funded: false });
    expect((await scannerState()).outputs).toHaveLength(0);

    // A payment lands (10 XLM). The very next targeted check must surface it
    // as an inbox note and retire the address, with no event walk involved.
    fund(minted.address, "10.0000000");
    expect(await checkReceiveAddress(minted.address)).toEqual({ funded: true });

    const outputs = (await scannerState()).outputs;
    expect(outputs.map((o) => o.id)).toEqual([`stellar:receive:${minted.address}`]);
    expect(outputs[0].balance).toBe("100000000");

    const ladder = await listReceiveAddresses();
    expect(ladder.find((a) => a.index === minted.index)?.used).toBe(true);
    expect((await currentReceiveAddress()).address).not.toBe(minted.address);
  });

  it("refuses an address the ladder never handed out, without a Horizon read", async () => {
    // This is a discovery path for the wallet's OWN addresses, not a balance
    // oracle a page could probe arbitrary accounts through.
    const { mintReceiveAddress } = await import("../src/background/receive");
    const { checkReceiveAddress } = await import("../src/background/scanner");

    await mintReceiveAddress();
    const stranger = "G" + "B".repeat(55);
    expect(await checkReceiveAddress(stranger)).toEqual({ funded: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns quietly while locked instead of touching the network", async () => {
    const { mintReceiveAddress } = await import("../src/background/receive");
    const minted = await mintReceiveAddress();

    const { checkReceiveAddress } = await import("../src/background/scanner");
    resume.mockResolvedValue(null);
    expect(await checkReceiveAddress(minted.address)).toEqual({ funded: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("joins concurrent checks of the same address into one read", async () => {
    // The Receive screen polls fast against an endpoint that rate-limits; a
    // slow answer must absorb the next poll, not queue an identical read.
    const { mintReceiveAddress } = await import("../src/background/receive");
    const { checkReceiveAddress } = await import("../src/background/scanner");
    const minted = await mintReceiveAddress();

    type FetchResult = Awaited<ReturnType<typeof fetchMock>>;
    let release!: (v: FetchResult) => void;
    fetchMock.mockImplementationOnce(() => new Promise<FetchResult>((r) => (release = r)));

    const first = checkReceiveAddress(minted.address);
    // Give the first check time to reach its (gated) balance read, then pile
    // a second poll on: it must join, not queue another read.
    await new Promise((r) => setTimeout(r, 10));
    const second = checkReceiveAddress(minted.address);
    expect(second).toBe(first);

    release({ ok: false, status: 404, json: async () => ({}) });
    await first;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("turns an asset-only payment into a note even though no XLM arrived", async () => {
    // Horizon returns every trustline balance with the account, so ONE read
    // answers both questions; an asset-only payment must not stay invisible
    // because the native balance never moved.
    const { mintReceiveAddress, listReceiveAddresses } = await import(
      "../src/background/receive"
    );
    const { checkReceiveAddress, scannerState } = await import("../src/background/scanner");
    const minted = await mintReceiveAddress();

    // 0.15 USDC lands; the sponsor covered the reserve, XLM shows zero.
    fund(minted.address, "0.0000000", [{ code: "USDC", balance: "0.1500000" }]);
    expect(await checkReceiveAddress(minted.address)).toEqual({ funded: true });

    const outputs = (await scannerState()).outputs;
    expect(outputs).toHaveLength(1);
    expect(outputs[0].balance).toBe("0");
    expect(outputs[0].tokenBalances).toEqual({
      [`USDC:${ISSUER}`]: { symbol: "USDC", decimals: 7, raw: "1500000" },
    });
    const ladder = await listReceiveAddresses();
    expect(ladder.find((a) => a.index === minted.index)?.used).toBe(true);
  });

  it("re-checks a paid address and updates the note balance", async () => {
    const { mintReceiveAddress } = await import("../src/background/receive");
    const { checkReceiveAddress, scannerState } = await import("../src/background/scanner");
    const minted = await mintReceiveAddress();

    fund(minted.address, "10.0000000");
    await checkReceiveAddress(minted.address);
    fund(minted.address, "20.0000000"); // the exchange pays the saved address again
    await checkReceiveAddress(minted.address);

    const outputs = (await scannerState()).outputs;
    expect(outputs).toHaveLength(1);
    expect(outputs[0].balance).toBe("200000000");
  });
});
