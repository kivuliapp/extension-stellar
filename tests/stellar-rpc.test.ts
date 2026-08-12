/**
 * The Horizon access layer: amount conversions that must never lose a stroop,
 * the reserve arithmetic every budget hangs off, the fee floor, and the error
 * shaping that turns Horizon's result-code soup into something the rest of
 * the wallet can classify (send-budget string-matches these codes, so the
 * shape here IS an API).
 *
 * No network: fetch is stubbed and restored. The endpoints come from settings
 * resolution, which is what the override test pins.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  HorizonError,
  STROOPS_PER_XLM,
  feeStats,
  horizonAccount,
  minimumBalanceStroops,
  nativeBalanceStroops,
  networkReserves,
  stroopsToXlm,
  submitTransaction,
  xlmToStroops,
  type HorizonAccount,
} from "../src/background/stellar-rpc";

/** chrome.storage.local over a Map: getSettings resolves the Horizon base URL. */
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

type StubResponse = { ok: boolean; status: number; json: () => Promise<unknown> };

function respond(status: number, body: unknown): StubResponse {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function respondUnparseable(status: number): StubResponse {
  return {
    ok: false,
    status,
    json: async () => {
      throw new Error("not json");
    },
  };
}

const fetchMock = vi.fn<(url: string, init?: unknown) => Promise<StubResponse>>();

beforeEach(() => {
  installChromeStub();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", (input: unknown, init?: unknown) => fetchMock(String(input), init));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("amount conversions", () => {
  it("round-trips every sample without losing a stroop", () => {
    for (const [xlm, stroops] of [
      ["0", 0n],
      ["0.0000001", 1n],
      ["1", STROOPS_PER_XLM],
      ["1.5", 15_000_000n],
      ["12.3456789", 123_456_789n],
      ["-1.5", -15_000_000n],
      ["-0.0000001", -1n],
    ] as const) {
      expect(xlmToStroops(xlm)).toBe(stroops);
      expect(stroopsToXlm(stroops)).toBe(xlm);
    }
  });

  it("pads and trims fractional digits the way Horizon renders them", () => {
    expect(xlmToStroops("2.5000000")).toBe(25_000_000n);
    expect(stroopsToXlm(25_000_000n)).toBe("2.5"); // trailing zeros trimmed
    expect(stroopsToXlm(20_000_000n)).toBe("2"); // whole numbers lose the dot
  });

  it("keeps the sign on sub-XLM negatives", () => {
    // "-0.5" splits into whole "-0": naive BigInt math drops the sign and
    // reports money ARRIVING for a debit.
    expect(xlmToStroops("-0.5")).toBe(-5_000_000n);
    expect(stroopsToXlm(-5_000_000n)).toBe("-0.5");
  });
});

describe("minimumBalanceStroops", () => {
  const RESERVE = 5_000_000n; // current testnet base reserve, 0.5 XLM

  it("charges a bare account exactly two reserve units", () => {
    // A plain stealth account holds no trustlines: 2 units = 1 XLM. This is
    // the number every "can this note move" check subtracts.
    expect(
      minimumBalanceStroops(
        { subentry_count: 0, num_sponsoring: 0, num_sponsored: 0 },
        RESERVE,
      ),
    ).toBe(10_000_000n);
  });

  it("adds subentries and sponsoring, subtracts sponsored", () => {
    expect(
      minimumBalanceStroops(
        { subentry_count: 2, num_sponsoring: 1, num_sponsored: 1 },
        RESERVE,
      ),
    ).toBe((2n + 2n) * RESERVE);
  });
});

describe("feeStats", () => {
  it("clamps every tier up to the ledger base fee", () => {
    // Horizon's p10 can sit BELOW the base fee when the network is idle; a
    // transaction submitted at that fee is rejected outright, so the floor
    // must win.
    fetchMock.mockResolvedValueOnce(
      respond(200, {
        last_ledger_base_fee: "100",
        fee_charged: { p10: "10", p50: "150", p90: "400" },
      }),
    );
    return feeStats().then((stats) => {
      expect(stats).toEqual({ slow: 100n, normal: 150n, fast: 400n });
    });
  });

  it("reads from the settings-resolved Horizon endpoint", async () => {
    fetchMock.mockResolvedValueOnce(
      respond(200, {
        last_ledger_base_fee: "100",
        fee_charged: { p10: "100", p50: "100", p90: "100" },
      }),
    );
    await feeStats();
    expect(fetchMock.mock.calls[0][0]).toBe("https://horizon-testnet.stellar.org/fee_stats");
  });

  it("honors a user's Horizon override", async () => {
    const local = installChromeStub();
    local.set("kivuli:settings", {
      v: 1,
      scanIntervalMinutes: 2,
      autoLockMinutes: 30,
      horizonUrls: { testnet: "https://horizon.example/base/" },
    });
    fetchMock.mockResolvedValueOnce(
      respond(200, {
        last_ledger_base_fee: "100",
        fee_charged: { p10: "100", p50: "100", p90: "100" },
      }),
    );
    await feeStats();
    // Trailing slashes trimmed so the path never doubles up.
    expect(fetchMock.mock.calls[0][0]).toBe("https://horizon.example/base/fee_stats");
  });
});

describe("networkReserves", () => {
  it("reads the latest ledger's base fee and reserve", async () => {
    fetchMock.mockResolvedValueOnce(
      respond(200, {
        _embedded: {
          records: [{ base_fee_in_stroops: 100, base_reserve_in_stroops: 5_000_000 }],
        },
      }),
    );
    expect(await networkReserves()).toEqual({ baseFee: 100n, baseReserve: 5_000_000n });
  });

  it("throws a HorizonError when Horizon returns no ledgers", async () => {
    fetchMock.mockResolvedValueOnce(respond(200, { _embedded: { records: [] } }));
    await expect(networkReserves()).rejects.toBeInstanceOf(HorizonError);
  });
});

describe("horizonAccount", () => {
  const G = "G" + "A".repeat(55);

  it("maps 404 to null: unfunded means the account does not exist yet", async () => {
    fetchMock.mockResolvedValueOnce(respond(404, { status: 404 }));
    expect(await horizonAccount(G)).toBeNull();
    expect(nativeBalanceStroops(null)).toBeNull();
  });

  it("returns the account and its native balance in stroops", async () => {
    const account: HorizonAccount = {
      id: G,
      sequence: "123",
      subentry_count: 0,
      num_sponsoring: 0,
      num_sponsored: 0,
      balances: [{ asset_type: "native", balance: "12.3456789" }],
    };
    fetchMock.mockResolvedValueOnce(respond(200, account));
    const read = await horizonAccount(G);
    expect(read?.sequence).toBe("123");
    expect(nativeBalanceStroops(read)).toBe(123_456_789n);
  });

  it("shapes any other failure as a HorizonError with its status", async () => {
    fetchMock.mockResolvedValueOnce(respond(429, {}));
    await expect(horizonAccount(G)).rejects.toMatchObject({
      name: "HorizonError",
      status: 429,
    });
  });
});

describe("submitTransaction", () => {
  it("posts the envelope form-encoded and returns the hash", async () => {
    fetchMock.mockResolvedValueOnce(respond(200, { hash: "abc123" }));
    expect(await submitTransaction("AAAA+/=")).toEqual({ hash: "abc123" });
    const [url, init] = fetchMock.mock.calls[0] as [string, { method: string; body: string }];
    expect(url).toBe("https://horizon-testnet.stellar.org/transactions");
    expect(init.method).toBe("POST");
    // Base64 XDR carries "+" and "="; unencoded they corrupt the form field.
    expect(init.body).toBe(`tx=${encodeURIComponent("AAAA+/=")}`);
  });

  it("joins extras.result_codes into the message and preserves them", async () => {
    // The message is what a human sees; resultCodes is what
    // isInsufficientFundsError and the retry logic classify on. Both must
    // survive.
    fetchMock.mockResolvedValueOnce(
      respond(400, {
        extras: {
          result_codes: { transaction: "tx_failed", operations: ["op_underfunded"] },
        },
      }),
    );
    const err = await submitTransaction("AAAA").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HorizonError);
    const horizonErr = err as HorizonError;
    expect(horizonErr.message).toBe("Transaction failed: tx_failed, op_underfunded.");
    expect(horizonErr.status).toBe(400);
    expect(horizonErr.resultCodes).toEqual({
      transaction: "tx_failed",
      operations: ["op_underfunded"],
    });
  });

  it("falls back to the HTTP status when the body is unparseable", async () => {
    fetchMock.mockResolvedValueOnce(respondUnparseable(503));
    await expect(submitTransaction("AAAA")).rejects.toThrow(
      "Transaction submission failed (HTTP 503).",
    );
  });

  it("treats a 200 without a hash as a failure, never a success", async () => {
    // A proxy that answers 200 with an error page must not be reported as a
    // submitted transaction the history then polls forever.
    fetchMock.mockResolvedValueOnce(respond(200, { detail: "gateway error" }));
    await expect(submitTransaction("AAAA")).rejects.toBeInstanceOf(HorizonError);
  });
});
