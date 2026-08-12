/**
 * The scan pipeline is single-flight: every trigger (alarm tick, unlock, both
 * "Check now" buttons) joins the in-flight pass. That is correct while the pass
 * is healthy and catastrophic when it is not — one pass hung on a dead socket
 * used to absorb every later trigger forever, and only a full browser restart
 * (which forced a re-unlock, whose handler scans) ever showed the money again.
 *
 * These pin the watchdog that makes that failure self-healing: a pass past its
 * abandonment age stops being joined, the replacement runs fresh, and the
 * zombie's late write-back is fenced out of the cache it no longer owns.
 */

import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { Buffer } from "buffer";
import { xdr } from "@stellar/stellar-sdk";
import { hexToBytes } from "@opaquecash/stellar/crypto";
import { stealthForEphemeral, type StealthDerivation } from "../src/background/stealth";

const IKM = `0x${"55".repeat(32)}` as const;

const resume = vi.fn(async (): Promise<Uint8Array | null> => new Uint8Array([1]));
const getEvents = vi.fn();
const getLatestLedger = vi.fn(async () => 100_000);

interface Identity {
  viewingKey: Uint8Array;
  spendingKey: Uint8Array;
  metaAddress: Uint8Array;
  metaHex: string;
}
let identity: Identity;

vi.mock("../src/background/keyring", () => ({
  resume: () => resume(),
  requireIkmHex: async () => IKM,
  onLock: () => {},
}));
vi.mock("../src/background/opaque-session", () => ({
  getClient: async () => ({
    rpc: {
      getEvents: (req: unknown) => getEvents(req),
      getLatestLedger: () => getLatestLedger(),
    },
    config: { contracts: { stealthAnnouncer: "CANNOUNCERID" } },
  }),
  getIdentity: async () => identity,
  getMetaAddress: async () => identity.metaHex,
}));

/** Minimal chrome.storage.local/session over a Map, with JSON round-tripping. */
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

/** Horizon over fetch: fee stats and ledger reserves answer; accounts 404. */
const fetchMock = vi.fn(async (input: unknown) => {
  const url = String(input);
  if (url.includes("/fee_stats")) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        last_ledger_base_fee: "100",
        fee_charged: { p10: "100", p50: "100", p90: "200" },
      }),
    };
  }
  if (url.includes("/ledgers")) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        _embedded: {
          records: [{ base_fee_in_stroops: 100, base_reserve_in_stroops: 5_000_000 }],
        },
      }),
    };
  }
  if (/\/accounts\//.test(url)) {
    return { ok: false, status: 404, json: async () => ({}) };
  }
  throw new Error(`unexpected fetch: ${url}`);
});

/** A REAL announcement event for this wallet (see scan-cache.test.ts). */
function announcement(fill: number): { derived: StealthDerivation; event: unknown } {
  const derived = stealthForEphemeral(identity.metaHex, new Uint8Array(32).fill(fill));
  return {
    derived,
    event: {
      value: xdr.ScVal.scvVec([
        xdr.ScVal.scvU32(1),
        xdr.ScVal.scvBytes(Buffer.from(hexToBytes(derived.stealthAddress))),
        xdr.ScVal.scvString("GCALLER"),
        xdr.ScVal.scvBytes(Buffer.from(derived.ephemeralPubKey)),
        xdr.ScVal.scvBytes(Buffer.from(derived.metadata)),
      ]),
      txHash: `hash-${fill}`,
    },
  };
}

/** A getEvents page that blocks until settled — the wedged event walk. */
function pausedEvents() {
  let settle!: { release: (events: unknown[]) => void; fail: (err: Error) => void };
  const gate = new Promise<{ events: unknown[] }>((resolve, reject) => {
    settle = {
      release: (events) => resolve({ events }),
      fail: reject,
    };
  });
  getEvents.mockImplementationOnce(() => gate);
  return settle;
}

/** Wait until the pass has actually reached its event walk (macrotask ticks). */
async function eventsStarted(calls: number): Promise<void> {
  for (let i = 0; i < 200 && getEvents.mock.calls.length < calls; i++) {
    await new Promise((r) => setTimeout(r, 0));
  }
}

/** Shift Date.now forward without faking timers (the tests await real ticks). */
function travel(ms: number): void {
  const realNow = Date.now.bind(Date);
  vi.spyOn(Date, "now").mockImplementation(() => realNow() + ms);
}

async function buildIdentity(): Promise<Identity> {
  const { deriveKeysFromSignature, keysToStealthMetaAddress, stealthMetaAddressToHex } =
    await import("@opaquecash/stellar/crypto");
  const { viewingKey, spendingKey } = deriveKeysFromSignature(IKM);
  const { metaAddress } = keysToStealthMetaAddress(viewingKey, spendingKey);
  return { viewingKey, spendingKey, metaAddress, metaHex: stealthMetaAddressToHex(metaAddress) };
}

describe("scan watchdog", () => {
  beforeEach(async () => {
    vi.resetModules();
    const { local } = installChromeStub();
    // Ladder recovery already ran; these tests are about the pass machinery,
    // not the recovery walk (which has its own suite).
    local.set("kivuli:receive-recovered", true);
    resume.mockResolvedValue(new Uint8Array([1]));
    getEvents.mockReset();
    getLatestLedger.mockClear();
    getLatestLedger.mockResolvedValue(100_000);
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
    identity = await buildIdentity();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("joins a healthy in-flight pass instead of starting a second one", async () => {
    const { runScan } = await import("../src/background/scanner");

    const { release } = pausedEvents();
    const first = runScan();
    await eventsStarted(1);

    expect(runScan()).toBe(first);
    release([]);
    await first;
    expect(getEvents.mock.calls.length).toBe(1);
  });

  it("abandons a pass past the watchdog age and runs the next trigger fresh", async () => {
    const { runScan, scannerState } = await import("../src/background/scanner");

    const { release } = pausedEvents();
    const wedged = runScan();
    await eventsStarted(1);

    travel(5 * 60_000); // well past PASS_ABANDON_MS

    const fresh = announcement(0xf1);
    getEvents.mockResolvedValueOnce({ events: [fresh.event] });
    const freshPass = runScan();
    expect(freshPass).not.toBe(wedged);
    await freshPass;

    expect((await scannerState()).outputs.map((o) => o.id)).toEqual([
      `stellar:${fresh.derived.stealthStellarAddress}`,
    ]);

    // The zombie finally resolves — minutes late, with stale results. Its
    // write-back must be dropped, or it overwrites the newer pass's view.
    release([announcement(0xaa).event]);
    await wedged;
    expect((await scannerState()).outputs.map((o) => o.id)).toEqual([
      `stellar:${fresh.derived.stealthStellarAddress}`,
    ]);
  });

  it("stops reporting 'scanning' once the wedged pass was abandoned", async () => {
    const { runScan, scannerState } = await import("../src/background/scanner");

    const { release } = pausedEvents();
    void runScan();
    await eventsStarted(1);
    expect((await scannerState()).scanning).toBe(true);

    travel(5 * 60_000);
    getEvents.mockResolvedValueOnce({ events: [] });
    await runScan();

    // The zombie is still hanging somewhere, but nothing joins it and nothing
    // waits on it — presenting it as an active scan would dress the wedge up
    // as progress.
    expect((await scannerState()).scanning).toBe(false);
    release([]);
  });

  it("keeps a failed zombie from overwriting the fresh pass's error state", async () => {
    const { runScan, scannerState } = await import("../src/background/scanner");

    const { fail } = pausedEvents();
    const wedged = runScan();
    await eventsStarted(1);

    travel(5 * 60_000);
    getEvents.mockResolvedValueOnce({ events: [announcement(0x0c).event] });
    await runScan();
    expect((await scannerState()).error).toBeNull();

    fail(new Error("socket finally died"));
    await wedged;
    expect((await scannerState()).error).toBeNull();
  });
});
