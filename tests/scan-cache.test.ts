/**
 * The scan cache is per-identity state written by a pass that can outlive the
 * identity. These tests pin the two ways that goes wrong:
 *
 *  - a pass that is still running when the wallet is erased must not write its
 *    results back (they are the erased wallet's payment history, and the next
 *    wallet would inherit both the notes and the ledger cursor);
 *  - the cache at rest is ciphertext under the unlock secret, unreadable and
 *    unwritable while locked, with pre-encryption plaintext migrating rather
 *    than being lost or served bare.
 *
 * The pass under test is the real one: Soroban getEvents pages decoded into
 * announcements, the REAL view-tag scan over a REAL identity, and Horizon
 * account reads for balances. Only the transports (opaque-session's client,
 * fetch) are stubbed.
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
  // secure-store registers a lock listener to drop its derived keys.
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

const STATE_KEY = "kivuli:scan-cache";

/** Minimal chrome.storage.local/session over a Map, with JSON round-tripping. */
function installChromeStub() {
  const local = new Map<string, unknown>();
  const session = new Map<string, unknown>();
  const area = (store: Map<string, unknown>) => ({
    get: async (key: string) => {
      const value = store.get(key);
      // Real chrome.storage serializes: every read is a fresh structure. A test
      // that hands back the same object reference would hide the bug this file
      // exists to catch.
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

/**
 * A REAL announcement event for this wallet, as the stealth-announcer contract
 * emits it: the 5-tuple (scheme_id, stealth_address, caller, ephemeral_pub_key,
 * metadata). The view-tag scan inside the pass then matches it for real.
 */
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

/** A getEvents page that blocks until settled, standing in for a slow event walk. */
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

/**
 * Wait until the pass has actually reached its event walk. The getEvents call
 * sits behind several awaits, so acting before it lands would test a pass that
 * has not started rather than one the erase has to interrupt. Macrotask ticks,
 * not bare microtasks: the encrypted cache reads resolve WebCrypto promises,
 * which a microtask-only spin can never advance past.
 */
async function eventsStarted(calls: number): Promise<void> {
  for (let i = 0; i < 200 && getEvents.mock.calls.length < calls; i++) {
    await new Promise((r) => setTimeout(r, 0));
  }
}

async function buildIdentity(): Promise<Identity> {
  const { deriveKeysFromSignature, keysToStealthMetaAddress, stealthMetaAddressToHex } =
    await import("@opaquecash/stellar/crypto");
  const { viewingKey, spendingKey } = deriveKeysFromSignature(IKM);
  const { metaAddress } = keysToStealthMetaAddress(viewingKey, spendingKey);
  return { viewingKey, spendingKey, metaAddress, metaHex: stealthMetaAddressToHex(metaAddress) };
}

let store: Map<string, unknown>;

beforeEach(async () => {
  vi.resetModules();
  store = installChromeStub().local;
  // The ladder walk already ran; these tests are about the announcement pass
  // and its cache, not the recovery walk (which has its own suite).
  store.set("kivuli:receive-recovered", true);
  resume.mockResolvedValue(new Uint8Array([1]));
  getEvents.mockReset();
  getLatestLedger.mockClear();
  getLatestLedger.mockResolvedValue(100_000);
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  identity = await buildIdentity();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("scan cache identity fencing", () => {
  it("drops the write-back of a pass that was running when the wallet was erased", async () => {
    const { runScan, clearScanState } = await import("../src/background/scanner");

    const { release } = pausedEvents();
    const pass = runScan();
    await eventsStarted(1);

    await clearScanState(); // user wipes the wallet mid-pass
    release([announcement(0xaa).event]);
    await pass;

    expect(store.get(STATE_KEY)).toBeUndefined();
  });

  it("keeps the write-back of a pass that outlives nothing", async () => {
    const { runScan, scannerState, getRawOutput } = await import("../src/background/scanner");

    const { derived, event } = announcement(0xbb);
    getEvents.mockResolvedValueOnce({ events: [event] });
    await runScan();

    // Through the module: the cache at rest is ciphertext now. The REAL scan
    // matched the announcement and keyed the note by its one-time account.
    const outputs = (await scannerState()).outputs;
    expect(outputs.map((o) => o.id)).toEqual([`stellar:${derived.stealthStellarAddress}`]);
    // The raw half carries what a sweep needs to rebuild the signing key.
    const raw = await getRawOutput(`stellar:${derived.stealthStellarAddress}`);
    expect(raw?.ephemeralPublicKey).toMatch(/^0x[0-9a-fA-F]{66}$/);
    expect(raw?.transactionHash).toBe("hash-187");
  });

  it("starts the next identity from a clean slate, not the erased one's cursor", async () => {
    const { runScan, clearScanState } = await import("../src/background/scanner");

    // Wallet A: one full pass, which persists a cursor near the tip.
    getEvents.mockResolvedValueOnce({ events: [] });
    await runScan();
    expect(store.get(STATE_KEY)).toBeDefined();

    await clearScanState();

    // Wallet B, same service-worker instance: the cursor must be absent, so
    // the pass falls back to the first-scan lookback instead of resuming A's
    // tip.
    getEvents.mockResolvedValueOnce({ events: [] });
    await runScan();
    const [request] = getEvents.mock.calls[1] as [{ startLedger?: number }];
    expect(request.startLedger).toBe(100_000 - 15_000);
  });

  it("does not join a stale pass when the identity changed under it", async () => {
    const { runScan, clearScanState, scannerState } = await import("../src/background/scanner");

    const { release } = pausedEvents();
    const stale = runScan();
    await eventsStarted(1);
    await clearScanState();

    const fresh = announcement(0xdd);
    getEvents.mockResolvedValueOnce({ events: [fresh.event] });
    const freshPass = runScan();
    expect(freshPass).not.toBe(stale);

    await freshPass;
    release([announcement(0xaa).event]);
    await stale;

    // The fresh pass's note survives; the stale pass adds nothing.
    expect((await scannerState()).outputs.map((o) => o.id)).toEqual([
      `stellar:${fresh.derived.stealthStellarAddress}`,
    ]);
  });

  it("filters cached notes from chains this build has disabled", async () => {
    // A cache written by a build with more chains enabled must neither show
    // notes this build cannot sweep nor spend Horizon reads refreshing them.
    store.set(STATE_KEY, {
      v: 1,
      outputs: {
        "ethereum:0xstealth": {
          raw: {
            chain: "ethereum",
            source: "native",
            stealthAddress: "0xstealth",
            transactionHash: "0xtx",
            ephemeralPublicKey: "0x02aa",
          },
          meta: {
            id: "ethereum:0xstealth",
            chain: "ethereum",
            source: "native",
            stealthAddress: "0xstealth",
            txHash: "0xtx",
            balance: "42",
            discoveredAt: 1,
          },
        },
      },
      cursors: {},
      lastScanAt: null,
      error: null,
    });

    const { runScan, scannerState } = await import("../src/background/scanner");
    getEvents.mockResolvedValueOnce({ events: [] });
    await runScan();

    expect((await scannerState()).outputs).toEqual([]);
    const balanceReads = fetchMock.mock.calls
      .map((c) => String(c[0]))
      .filter((u) => u.includes("/accounts/"));
    expect(balanceReads).toEqual([]);
  });

  it("records a scan failure without resurrecting an erased cache", async () => {
    const { runScan, clearScanState } = await import("../src/background/scanner");

    const { fail } = pausedEvents();
    const pass = runScan();
    await eventsStarted(1);
    await clearScanState();
    fail(new Error("rate limited"));
    await pass;

    expect(store.get(STATE_KEY)).toBeUndefined();
  });
});

/**
 * The cache is the user's full payment history; these pin that it is ciphertext
 * at rest, unreadable and unwritable while locked, and that a pre-encryption
 * plaintext cache survives (encrypted) rather than being lost or served bare.
 */
describe("scan cache encryption at rest", () => {
  /** A plaintext cache as a pre-encryption build would have written it. */
  function legacyState() {
    return {
      v: 1,
      outputs: {
        "stellar:GLEGACYADDRESS": {
          raw: {
            chain: "stellar",
            source: "native",
            stealthAddress: "GLEGACYADDRESS",
            transactionHash: "legacytx",
            ephemeralPublicKey: `0x02${"ab".repeat(32)}`,
          },
          meta: {
            id: "stellar:GLEGACYADDRESS",
            chain: "stellar",
            source: "native",
            stealthAddress: "GLEGACYADDRESS",
            txHash: "legacytx",
            balance: "42",
            discoveredAt: 1,
          },
        },
      },
      cursors: { nextFromLedger: 123 },
      lastScanAt: 5,
      error: null,
    };
  }

  it("persists ciphertext: no address or txHash survives in storage", async () => {
    const { runScan } = await import("../src/background/scanner");
    const { isEnvelope } = await import("../src/background/secure-store");

    const { derived, event } = announcement(0xee);
    getEvents.mockResolvedValueOnce({ events: [event] });
    await runScan();

    const atRest = store.get(STATE_KEY);
    expect(isEnvelope(atRest)).toBe(true);
    const serialized = JSON.stringify(atRest);
    expect(serialized).not.toContain(derived.stealthStellarAddress);
    expect(serialized).not.toContain("outputs");
  });

  it("migrates a legacy plaintext cache to ciphertext and keeps its notes", async () => {
    store.set(STATE_KEY, legacyState());
    const { runScan, scannerState } = await import("../src/background/scanner");
    const { isEnvelope } = await import("../src/background/secure-store");

    getEvents.mockResolvedValueOnce({ events: [] });
    await runScan();

    // The note the old build discovered is still there...
    const outputs = (await scannerState()).outputs;
    expect(outputs.map((o) => o.id)).toContain("stellar:GLEGACYADDRESS");
    // ...its ledger cursor was honored (no first-scan lookback re-walk)...
    const [request] = getEvents.mock.calls[0] as [{ startLedger?: number }];
    expect(request.startLedger).toBe(123);
    // ...and the plaintext is gone from disk.
    expect(isEnvelope(store.get(STATE_KEY))).toBe(true);
    expect(JSON.stringify(store.get(STATE_KEY))).not.toContain("GLEGACYADDRESS");
  });

  it("shows an empty state while locked instead of decrypting", async () => {
    const { runScan, scannerState, getRawOutput } = await import("../src/background/scanner");

    const { derived, event } = announcement(0xbb);
    getEvents.mockResolvedValueOnce({ events: [event] });
    await runScan();
    expect((await scannerState()).outputs).toHaveLength(1);

    resume.mockResolvedValue(null); // locked
    const locked = await scannerState();
    expect(locked.outputs).toEqual([]);
    expect(await getRawOutput(`stellar:${derived.stealthStellarAddress}`)).toBeNull();
    // The ciphertext itself is untouched - unlock gets the history back.
    expect(store.get(STATE_KEY)).toBeDefined();
  });

  it("refuses markSwept while locked rather than writing plaintext", async () => {
    const { runScan, markSwept, scannerState } = await import("../src/background/scanner");

    const { derived, event } = announcement(0xcc);
    getEvents.mockResolvedValueOnce({ events: [event] });
    await runScan();
    const id = `stellar:${derived.stealthStellarAddress}`;

    resume.mockResolvedValue(null); // locked
    await expect(markSwept(id, "GDEST")).rejects.toThrow(/locked/i);

    resume.mockResolvedValue(new Uint8Array([1])); // unlock: nothing was corrupted
    const note = (await scannerState()).outputs.find((o) => o.id === id);
    expect(note?.sweptTo).toBeUndefined();
  });

  it("does not serve a legacy plaintext cache while locked", async () => {
    store.set(STATE_KEY, legacyState());
    resume.mockResolvedValue(null); // locked

    const { scannerState } = await import("../src/background/scanner");
    expect((await scannerState()).outputs).toEqual([]);
    // Left as-is for the first unlocked read to migrate.
    expect(store.get(STATE_KEY)).toEqual(legacyState());
  });
});
