/**
 * The secure store is what stands between "extension storage is readable by
 * anyone with the profile directory" and the user's payment history. These tests
 * pin its contract:
 *
 *  - at rest the value is ciphertext (no plaintext survives a write);
 *  - locked means unreadable AND unwritable - never served, never stored bare;
 *  - pre-encryption plaintext migrates to ciphertext on the first unlocked read,
 *    but is NOT served while locked;
 *  - another identity's ciphertext (entropy changed underneath) reads as empty
 *    rather than decrypting or throwing;
 *  - a lock drops the derived keys, and a later unlock re-derives them.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

// Controllable keyring: `entropy` is what resume() hands back (null = locked).
let entropy: Uint8Array | null = null;
const lockListeners: Array<() => void> = [];

vi.mock("../src/background/keyring", () => ({
  resume: async () => entropy,
  onLock: (fn: () => void) => lockListeners.push(fn),
}));

function lockWallet(): void {
  entropy = null;
  for (const fn of lockListeners) fn();
}

/** Minimal chrome.storage.local over a Map with JSON round-tripping. */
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

const KEY = "kivuli:test-store";
const SECRET = { history: ["0xabcdef0123456789", "payment-to:0xdeadbeef"] };

describe("secure store", () => {
  let store: Map<string, unknown>;
  let secureStore: typeof import("../src/background/secure-store");

  beforeEach(async () => {
    vi.resetModules();
    store = installChromeStub();
    lockListeners.length = 0;
    entropy = new Uint8Array(16).fill(7);
    secureStore = await import("../src/background/secure-store");
  });

  it("round-trips a value while unlocked", async () => {
    await secureStore.secureSet(KEY, SECRET);
    const res = await secureStore.secureGet<typeof SECRET>(KEY);
    expect(res).toEqual({ state: "ok", value: SECRET });
  });

  it("stores ciphertext, not the value", async () => {
    await secureStore.secureSet(KEY, SECRET);
    const atRest = JSON.stringify(store.get(KEY));
    expect(secureStore.isEnvelope(store.get(KEY))).toBe(true);
    expect(atRest).not.toContain("0xdeadbeef");
    expect(atRest).not.toContain("history");
  });

  it("reads absent as null, not locked", async () => {
    expect(await secureStore.secureGet(KEY)).toEqual({ state: "ok", value: null });
  });

  it("reports locked instead of serving anything", async () => {
    await secureStore.secureSet(KEY, SECRET);
    lockWallet();
    expect(await secureStore.secureGet(KEY)).toEqual({ state: "locked" });
  });

  it("refuses to write while locked", async () => {
    lockWallet();
    await expect(secureStore.secureSet(KEY, SECRET)).rejects.toThrow(/locked/i);
    expect(store.get(KEY)).toBeUndefined();
  });

  it("migrates legacy plaintext to ciphertext on first unlocked read", async () => {
    store.set(KEY, SECRET); // written by a build that predates encryption
    const res = await secureStore.secureGet<typeof SECRET>(KEY);
    expect(res).toEqual({ state: "ok", value: SECRET });
    // The plaintext is gone from disk...
    expect(secureStore.isEnvelope(store.get(KEY))).toBe(true);
    expect(JSON.stringify(store.get(KEY))).not.toContain("0xdeadbeef");
    // ...and the migrated envelope still opens.
    expect(await secureStore.secureGet<typeof SECRET>(KEY)).toEqual({
      state: "ok",
      value: SECRET,
    });
  });

  it("serves legacy plaintext without rewriting when migration is deferred", async () => {
    store.set(KEY, SECRET);
    // Read paths outside their store's write serialization defer the rewrite:
    // it could land after a serialized writer's update and revert it.
    const res = await secureStore.secureGet<typeof SECRET>(KEY, { migrate: false });
    expect(res).toEqual({ state: "ok", value: SECRET });
    expect(store.get(KEY)).toEqual(SECRET);
  });

  it("does not serve legacy plaintext while locked, and leaves it for the migration", async () => {
    store.set(KEY, SECRET);
    lockWallet();
    expect(await secureStore.secureGet(KEY)).toEqual({ state: "locked" });
    // Untouched: the unlocked read is what migrates it.
    expect(store.get(KEY)).toEqual(SECRET);
  });

  it("reads another identity's ciphertext as empty", async () => {
    await secureStore.secureSet(KEY, SECRET);
    entropy = new Uint8Array(16).fill(9); // restore swapped the wallet mid-session
    expect(await secureStore.secureGet(KEY)).toEqual({ state: "ok", value: null });
  });

  it("reads tampered ciphertext as empty (GCM auth failure)", async () => {
    await secureStore.secureSet(KEY, SECRET);
    const envelope = store.get(KEY) as { enc: 1; iv: string; ct: string };
    const ct = Uint8Array.from(atob(envelope.ct), (c) => c.charCodeAt(0));
    ct[0] ^= 0xff;
    store.set(KEY, { ...envelope, ct: btoa(String.fromCharCode(...ct)) });
    expect(await secureStore.secureGet(KEY)).toEqual({ state: "ok", value: null });
  });

  it("keeps envelopes bound to their storage key", async () => {
    await secureStore.secureSet(KEY, SECRET);
    // An attacker (or a bug) copies the blob under a different key: the
    // per-key derived key must refuse it rather than decrypt out of context.
    store.set("kivuli:other-store", store.get(KEY));
    expect(await secureStore.secureGet("kivuli:other-store")).toEqual({
      state: "ok",
      value: null,
    });
  });

  it("survives a lock/unlock cycle by re-deriving the same key", async () => {
    await secureStore.secureSet(KEY, SECRET);
    const saved = entropy;
    lockWallet();
    entropy = saved; // unlock: keyring re-exposes the same entropy
    expect(await secureStore.secureGet<typeof SECRET>(KEY)).toEqual({
      state: "ok",
      value: SECRET,
    });
  });

  it("removes without needing the key", async () => {
    await secureStore.secureSet(KEY, SECRET);
    lockWallet();
    await secureStore.secureRemove(KEY);
    expect(store.get(KEY)).toBeUndefined();
  });
});
