/**
 * Receive addresses are derived from the seed, not randomly generated, and that
 * is the whole reason they survive. A wallet restored from its 12 words has none
 * of this device's storage — it regenerates the same ladder, finds the addresses
 * money was sent to, and can still spend them.
 *
 * These pin the properties that promise depends on: same seed → same addresses,
 * different index → unrelated address, different seed → nothing in common, a
 * gap-scan that actually finds a funded address it was never told about — and,
 * above all, that the SDK's recipient-side key reconstruction arrives at the
 * SAME Stellar account our sender-side derivation minted. If that round trip
 * ever breaks, every address this wallet hands out is money it cannot spend.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const IKM_A = `0x${"11".repeat(32)}` as const;
const IKM_B = `0x${"22".repeat(32)}` as const;
/** Real 66-byte meta-addresses (compressed V ‖ compressed S), derived per seed. */
let META_A: string;
let META_B: string;

let currentIkm: string = IKM_A;
let currentMeta: string = "";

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
  return local;
}

beforeEach(async () => {
  vi.resetModules();
  installChromeStub();
  // Real meta-addresses: deriveReceiveAt parses them for real, and a stubbed
  // one would only prove the test's own fixture is wrong.
  const { deriveKeysFromSignature, keysToStealthMetaAddress, stealthMetaAddressToHex } =
    await import("@opaquecash/stellar/crypto");
  const a = deriveKeysFromSignature(IKM_A);
  const b = deriveKeysFromSignature(IKM_B);
  META_A = stealthMetaAddressToHex(keysToStealthMetaAddress(a.viewingKey, a.spendingKey).metaAddress);
  META_B = stealthMetaAddressToHex(keysToStealthMetaAddress(b.viewingKey, b.spendingKey).metaAddress);
  currentIkm = IKM_A;
  currentMeta = META_A;
});

describe("receive address derivation", () => {
  it("gives the same address for the same seed and index", async () => {
    const first = await import("../src/background/receive");
    const a = await first.deriveReceiveAt(0);

    // A whole new module instance, as a restored wallet would have.
    vi.resetModules();
    installChromeStub();
    const second = await import("../src/background/receive");
    const b = await second.deriveReceiveAt(0);

    expect(b.address).toBe(a.address);
    expect(b.ephemeralPublicKey).toBe(a.ephemeralPublicKey);
  });

  it("gives an unrelated address for every index", async () => {
    const { deriveReceiveAt } = await import("../src/background/receive");
    const addresses = new Set<string>();
    for (let i = 0; i < 8; i++) addresses.add((await deriveReceiveAt(i)).address);
    expect(addresses.size).toBe(8);
  });

  it("produces a plain Stellar account address any wallet can pay", async () => {
    const { deriveReceiveAt } = await import("../src/background/receive");
    const { address } = await deriveReceiveAt(3);
    // Not a meta-address: Freighter, an exchange withdrawal, a friend — all of
    // them have to be able to paste this as an ordinary G destination.
    expect(address).toMatch(/^G[A-Z2-7]{55}$/);
  });

  it("gives a different ladder to a different seed", async () => {
    const { deriveReceiveAt } = await import("../src/background/receive");
    const mine = await deriveReceiveAt(0);
    currentIkm = IKM_B;
    currentMeta = META_B;
    const theirs = await deriveReceiveAt(0);
    expect(theirs.address).not.toBe(mine.address);
  });

  it("carries the compressed ephemeral public key a sweep needs", async () => {
    // The note stores only this; reconstructing the signing key takes nothing
    // else. 33 bytes, secp256k1-compressed.
    const { deriveReceiveAt } = await import("../src/background/receive");
    const { ephemeralPublicKey } = await deriveReceiveAt(1);
    expect(ephemeralPublicKey).toMatch(/^0x[0-9a-fA-F]{66}$/);
  });

  it("round-trips: the SDK's recipient-side key controls the derived account", async () => {
    // THE test that matters. The sender side (stealthForEphemeral, mirroring
    // the SDK's DKSAP math with our own deterministic ephemeral secret) and
    // the recipient side (reconstructStealthPrivateKey from the SDK) must
    // meet at the SAME one-time Stellar account, or every address the ladder
    // mints receives money the wallet can never sign for.
    const {
      deriveKeysFromSignature,
      deriveStealthStellarKeypairFromStealthPrivKey,
      hexToBytes,
      reconstructStealthPrivateKey,
    } = await import("@opaquecash/stellar/crypto");
    const { deriveReceiveAt } = await import("../src/background/receive");

    const { viewingKey, spendingKey } = deriveKeysFromSignature(IKM_A);
    for (const index of [0, 1, 7]) {
      const derived = await deriveReceiveAt(index);
      const stealthPrivKey = reconstructStealthPrivateKey({
        viewingKey,
        spendingKey,
        ephemeralPubKey: hexToBytes(derived.ephemeralPublicKey),
      });
      const keypair = deriveStealthStellarKeypairFromStealthPrivKey(stealthPrivKey);
      expect(keypair.publicKey()).toBe(derived.address);
    }
  });
});

describe("handing addresses out", () => {
  it("keeps offering the same address until something arrives", async () => {
    const { currentReceiveAddress, markReceiveUsed } = await import("../src/background/receive");
    const first = await currentReceiveAddress();
    expect((await currentReceiveAddress()).address).toBe(first.address);

    await markReceiveUsed(first.index);
    const next = await currentReceiveAddress();
    expect(next.address).not.toBe(first.address);
    expect(next.index).toBe(first.index + 1);
  });

  it("stops extending the ladder well before a restore's gap limit", async () => {
    // Every untouched address is an index a restore has to scan past; minting
    // without limit would eventually push funded addresses beyond the gap.
    const { mintReceiveAddress, listReceiveAddresses, RECEIVE_GAP_LIMIT } = await import(
      "../src/background/receive"
    );
    for (let i = 0; i < 30; i++) await mintReceiveAddress();
    const held = await listReceiveAddresses();
    expect(held.length).toBeLessThan(RECEIVE_GAP_LIMIT);
  });

  it("never hands the same address to two people once the cap is reached", async () => {
    // At the cap it returns the address already on screen, never an older one
    // that someone else may be holding — two payers on one address is the
    // on-chain link this ladder exists to prevent.
    const { mintReceiveAddress, listReceiveAddresses } = await import(
      "../src/background/receive"
    );
    const handedOut: string[] = [];
    for (let i = 0; i < 30; i++) handedOut.push((await mintReceiveAddress()).address);
    const held = await listReceiveAddresses();
    const newest = held[held.length - 1].address;
    // Everything past the cap is the newest address repeating, never a recycled
    // earlier one.
    const distinct = [...new Set(handedOut)];
    expect(distinct.length).toBe(held.length);
    expect(handedOut[handedOut.length - 1]).toBe(newest);
  });

  it("forgets everything on an identity swap", async () => {
    const { currentReceiveAddress, clearReceiveState, listReceiveAddresses } = await import(
      "../src/background/receive"
    );
    await currentReceiveAddress();
    await clearReceiveState();
    expect(await listReceiveAddresses()).toEqual([]);
  });
});

describe("recovering the ladder after a restore", () => {
  it("never re-issues an index a previous install may have handed out", async () => {
    // The dangerous case: a restore that only re-adopts FUNDED indices would
    // hand index 3 to a new payer while the old device had already given it to
    // someone who has not paid yet — putting two payers on one address.
    const { deriveReceiveAt, recoverReceiveLadder, mintReceiveAddress } = await import(
      "../src/background/receive"
    );
    const handedOutBefore = new Set<string>();
    for (let i = 0; i < 6; i++) handedOutBefore.add((await deriveReceiveAt(i)).address);

    const funded = (await deriveReceiveAt(1)).address;
    await recoverReceiveLadder(async (a) => a === funded);

    const next = await mintReceiveAddress();
    expect(handedOutBefore.has(next.address)).toBe(false);
  });

  it("watches unpaid addresses inside the scanned window", async () => {
    // An index below the last funded one may be in someone's hands unpaid; drop
    // it and their payment is never discovered.
    const { deriveReceiveAt, recoverReceiveLadder, listReceiveAddresses } = await import(
      "../src/background/receive"
    );
    const funded = (await deriveReceiveAt(4)).address;
    await recoverReceiveLadder(async (a) => a === funded);
    const known = (await listReceiveAddresses()).map((a) => a.index);
    for (const i of [0, 1, 2, 3, 4]) expect(known).toContain(i);
  });

  it("finds a funded address the device was never told about", async () => {
    const { deriveReceiveAt, recoverReceiveLadder, listReceiveAddresses } = await import(
      "../src/background/receive"
    );
    // Someone paid index 3 on another device; this one has no record of it.
    const funded = (await deriveReceiveAt(3)).address;
    const recovered = await recoverReceiveLadder(async (address) => address === funded);

    expect(recovered).toBe(1);
    const known = await listReceiveAddresses();
    expect(known.map((a) => a.index)).toContain(3);
    expect(known.find((a) => a.index === 3)?.used).toBe(true);
  });

  it("stops after the gap limit when nothing has ever been paid", async () => {
    const { recoverReceiveLadder, RECEIVE_GAP_LIMIT } = await import(
      "../src/background/receive"
    );
    let probes = 0;
    const recovered = await recoverReceiveLadder(async () => {
      probes += 1;
      return false;
    });
    expect(recovered).toBe(0);
    expect(probes).toBe(RECEIVE_GAP_LIMIT);
  });

  it("keeps looking past a gap when a later address was used", async () => {
    const { deriveReceiveAt, recoverReceiveLadder } = await import("../src/background/receive");
    const funded = new Set([
      (await deriveReceiveAt(0)).address,
      (await deriveReceiveAt(15)).address,
    ]);
    const recovered = await recoverReceiveLadder(async (a) => funded.has(a));
    expect(recovered).toBe(2);
  });
});
