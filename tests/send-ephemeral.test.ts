/**
 * Outgoing stealth payments need an ephemeral secret, and the two obvious ways
 * to get one are both wrong: a random secret has to be written to disk so a
 * failed announcement can be retried (key material at rest), and a fixed one
 * would publish the same ephemeral public key on every payment, marking
 * unrelated recipients as paid by the same person.
 *
 * So it is derived from the seed at a per-send index. These pin the properties
 * that makes safe: recomputable, never repeated, never colliding with the
 * receive ladder's secrets — and, after a restore, restarted somewhere the
 * previous device's counter can never have reached.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const IKM = `0x${"33".repeat(32)}` as const;
let currentIkm: string = IKM;
let currentMeta = "";

vi.mock("../src/background/keyring", () => ({
  requireIkmHex: async () => currentIkm,
}));
vi.mock("../src/background/opaque-session", () => ({
  getMetaAddress: async () => currentMeta,
}));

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
        remove: async (key: string) => {
          local.delete(key);
        },
      },
    },
  });
}

beforeEach(async () => {
  vi.resetModules();
  installChromeStub();
  currentIkm = IKM;
  // A real 66-byte meta-address: deriveReceiveAt parses it for real, and a
  // stubbed one would only prove the test's own fixture is wrong.
  const { deriveKeysFromSignature, keysToStealthMetaAddress, stealthMetaAddressToHex } =
    await import("@opaquecash/stellar/crypto");
  const k = deriveKeysFromSignature(IKM);
  currentMeta = stealthMetaAddressToHex(
    keysToStealthMetaAddress(k.viewingKey, k.spendingKey).metaAddress,
  );
});

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

describe("outgoing stealth-send secrets", () => {
  it("recomputes the same secret for the same index", async () => {
    // This is what lets a failed announcement be retried — and a wallet
    // restored from its phrase finish one this device never sent — without ever
    // storing the key.
    const first = await import("../src/background/receive");
    const a = await first.deriveSendEphemeral(4);

    vi.resetModules();
    installChromeStub();
    const second = await import("../src/background/receive");
    expect(hex(await second.deriveSendEphemeral(4))).toBe(hex(a));
  });

  it("gives every index its own secret", async () => {
    const { deriveSendEphemeral } = await import("../src/background/receive");
    const seen = new Set<string>();
    for (let i = 0; i < 8; i++) seen.add(hex(await deriveSendEphemeral(i)));
    expect(seen.size).toBe(8);
  });

  it("never collides with a receive address's secret", async () => {
    // Both ladders hang off one seed; without separate domain strings, index 3
    // of one would be index 3 of the other, and an outgoing payment would
    // publish the secret behind an address the user hands out to be paid at.
    const { deriveSendEphemeral, deriveReceiveAt } = await import("../src/background/receive");
    for (let i = 0; i < 5; i++) {
      const send = hex(await deriveSendEphemeral(i));
      const receive = hex((await deriveReceiveAt(i)).ephemeralPrivateKey);
      expect(send).not.toBe(receive);
    }
  });

  it("hands out each index exactly once", async () => {
    // A repeated index means a repeated ephemeral public key on-chain, which
    // links the two recipients to one sender.
    const { nextSendIndex } = await import("../src/background/receive");
    const claimed = [];
    for (let i = 0; i < 5; i++) claimed.push(await nextSendIndex());
    expect(claimed).toEqual([0, 1, 2, 3, 4]);
  });

  it("keeps counting across a service-worker restart", async () => {
    const first = await import("../src/background/receive");
    await first.nextSendIndex();
    await first.nextSendIndex();

    // Same storage, fresh module — the counter is persisted, not in memory.
    vi.resetModules();
    const second = await import("../src/background/receive");
    expect(await second.nextSendIndex()).toBe(2);
  });

  it("starts a fresh wallet's counter at the beginning", async () => {
    const { nextSendIndex, clearSendIndex } = await import("../src/background/receive");
    await nextSendIndex();
    await clearSendIndex();
    expect(await nextSendIndex()).toBe(0);
  });

  it("restarts a RESTORED identity's counter past any real send count", async () => {
    // Zero would repeat an index the previous device already published: the
    // same seed derives the same ephemeral key, and a repeated ephemeral
    // public key on-chain marks two unrelated recipients as paid by the same
    // person. Seconds-since-2026 is monotonic across restores and far beyond
    // any count of real sends.
    const { nextSendIndex, resetSendIndexForNewIdentity } = await import(
      "../src/background/receive"
    );
    await nextSendIndex(); // the old device sent a few
    await nextSendIndex();

    const floor = Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 1000);
    await resetSendIndexForNewIdentity();
    const next = await nextSendIndex();
    expect(next).toBeGreaterThanOrEqual(floor);
    // And the counter keeps its monotonic contract from there.
    expect(await nextSendIndex()).toBe(next + 1);
  });

  it("gives a different wallet different secrets at the same index", async () => {
    const { deriveSendEphemeral } = await import("../src/background/receive");
    const mine = hex(await deriveSendEphemeral(0));
    currentIkm = `0x${"44".repeat(32)}`;
    expect(hex(await deriveSendEphemeral(0))).not.toBe(mine);
  });
});
