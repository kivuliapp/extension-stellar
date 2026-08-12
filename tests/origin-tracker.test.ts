/**
 * The origin -> address map is the linkage the product exists to hide: which
 * sites this user visits, and which (deliberately unlinkable) address each one
 * was given. These tests pin its at-rest contract:
 *
 *  - ciphertext on disk - no origin or address survives a write in the clear;
 *  - locked means invisible (reads) and immutable (writes refuse, never queue);
 *  - a pre-encryption plaintext map migrates to ciphertext on the first
 *    unlocked read and keeps every connection;
 *  - erase works in every lock state (it only deletes).
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

let entropy: Uint8Array | null = null;

vi.mock("../src/background/keyring", () => ({
  resume: async () => entropy,
  onLock: () => {},
}));

function installChromeStub() {
  const local = new Map<string, unknown>();
  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: async (key: string) => {
          const value = local.get(key);
          return value === undefined ? {} : { [key]: JSON.parse(JSON.stringify(value)) };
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

const ORIGINS_KEY = "kivuli:origins";
const ORIGIN = "https://app.example.com";
const ADDRESS = "0x1111111111111111111111111111111111111111";

describe("origin tracker encryption", () => {
  let store: Map<string, unknown>;
  let tracker: typeof import("../src/background/origin-tracker");

  beforeEach(async () => {
    vi.resetModules();
    store = installChromeStub();
    entropy = new Uint8Array(16).fill(3);
    tracker = await import("../src/background/origin-tracker");
  });

  it("records, reads back, and lists a connection while unlocked", async () => {
    const entry = await tracker.recordConnection(ORIGIN, ADDRESS);
    expect(entry.address).toBe(ADDRESS);
    expect(await tracker.getConnection(ORIGIN)).toMatchObject({ origin: ORIGIN, address: ADDRESS });
    expect(await tracker.isConnected(ORIGIN)).toBe(true);
    expect(await tracker.listConnections()).toHaveLength(1);
  });

  it("stores ciphertext: neither the origin nor the address is on disk in the clear", async () => {
    await tracker.recordConnection(ORIGIN, ADDRESS);
    const atRest = JSON.stringify(store.get(ORIGINS_KEY));
    expect(atRest).not.toContain("example.com");
    expect(atRest).not.toContain(ADDRESS.slice(2, 12));
  });

  it("shows no connections while locked", async () => {
    await tracker.recordConnection(ORIGIN, ADDRESS);
    entropy = null; // locked
    expect(await tracker.getConnection(ORIGIN)).toBeNull();
    expect(await tracker.isConnected(ORIGIN)).toBe(false);
    expect(await tracker.listConnections()).toEqual([]);
    // The ciphertext survives - unlock gets the connections back.
    expect(store.get(ORIGINS_KEY)).toBeDefined();
  });

  it("gets the connections back after a relock cycle", async () => {
    await tracker.recordConnection(ORIGIN, ADDRESS);
    const saved = entropy;
    entropy = null;
    expect(await tracker.listConnections()).toEqual([]);
    entropy = saved;
    expect(await tracker.listConnections()).toHaveLength(1);
  });

  it("refuses writes while locked instead of pretending they landed", async () => {
    await tracker.recordConnection(ORIGIN, ADDRESS);
    entropy = null; // locked
    await expect(tracker.recordConnection("https://other.example", ADDRESS)).rejects.toThrow(
      /locked/i,
    );
    await expect(tracker.removeConnection(ORIGIN)).rejects.toThrow(/locked/i);
    entropy = new Uint8Array(16).fill(3); // unlock: the map is exactly as it was
    expect((await tracker.listConnections()).map((c) => c.origin)).toEqual([ORIGIN]);
  });

  it("migrates a legacy plaintext map to ciphertext on first unlocked read", async () => {
    store.set(ORIGINS_KEY, {
      [ORIGIN]: { origin: ORIGIN, mode: "persistent", address: ADDRESS, connectedAt: 7 },
    });
    const { isEnvelope } = await import("../src/background/secure-store");

    const listed = await tracker.listConnections();
    expect(listed).toHaveLength(1);
    expect(listed[0].address).toBe(ADDRESS);
    // The plaintext dossier is gone from disk...
    expect(isEnvelope(store.get(ORIGINS_KEY))).toBe(true);
    expect(JSON.stringify(store.get(ORIGINS_KEY))).not.toContain("example.com");
    // ...and the migrated envelope still opens.
    expect(await tracker.getConnection(ORIGIN)).toMatchObject({ address: ADDRESS });
  });

  it("does not serve a legacy plaintext map while locked", async () => {
    const legacy = {
      [ORIGIN]: { origin: ORIGIN, mode: "persistent", address: ADDRESS, connectedAt: 7 },
    };
    store.set(ORIGINS_KEY, legacy);
    entropy = null; // locked
    expect(await tracker.listConnections()).toEqual([]);
    // Left as-is for the first unlocked read to migrate.
    expect(store.get(ORIGINS_KEY)).toEqual(legacy);
  });

  it("erases in any lock state", async () => {
    await tracker.recordConnection(ORIGIN, ADDRESS);
    entropy = null; // locked - the erase ceremony must still clear everything
    await tracker.clearAllConnections();
    expect(store.get(ORIGINS_KEY)).toBeUndefined();
  });

  it("reads another identity's ciphertext as an empty map", async () => {
    await tracker.recordConnection(ORIGIN, ADDRESS);
    entropy = new Uint8Array(16).fill(9); // restored a different wallet
    expect(await tracker.listConnections()).toEqual([]);
  });

  it("keeps both of two connections recorded in the same tick", async () => {
    // Unserialized read-modify-write would have the second write clobber the
    // first (each started from the same empty snapshot).
    await Promise.all([
      tracker.recordConnection(ORIGIN, ADDRESS),
      tracker.recordConnection("https://second.example", ADDRESS),
    ]);
    expect((await tracker.listConnections()).map((c) => c.origin).sort()).toEqual([
      ORIGIN,
      "https://second.example",
    ]);
  });

  it("does not let the legacy migration revert a concurrent write", async () => {
    store.set(ORIGINS_KEY, {
      [ORIGIN]: { origin: ORIGIN, mode: "persistent", address: ADDRESS, connectedAt: 7 },
    });
    // The disconnect races the first read (which performs the migration); the
    // serialized chain must leave the removal in force, not the migrated copy.
    await Promise.all([tracker.listConnections(), tracker.removeConnection(ORIGIN)]);
    expect(await tracker.listConnections()).toEqual([]);
  });
});
