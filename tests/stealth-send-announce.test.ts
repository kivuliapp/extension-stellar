/**
 * A stealth payment is two halves that must agree: the transfer funds a
 * one-time account derived from the RECIPIENT's meta-address, and the
 * announcement has to describe THAT account. If they disagree the money is not
 * lost to the chain — it is lost to the recipient, which is worse, because
 * their wallet reports nothing and the sender's wallet reports success.
 *
 * The EVM build caught a real one here: an SDK announce helper that recomputes
 * against the CLIENT's own meta-address (it exists for announcing an address
 * you minted to be paid at) was used on a send, publishing the sender's
 * stealth address and view tag. Every stealth send would have been
 * undiscoverable. The Stellar port keeps both guards: a behavioral check that
 * recipient-derived material differs from self-derived material, and a source
 * tripwire on publishAnnounce.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  deriveKeysFromSignature,
  deriveStealthStellarKeypairFromStealthPrivKey,
  keysToStealthMetaAddress,
  scanAnnouncements,
  stealthMetaAddressToHex,
} from "@opaquecash/stellar/crypto";
import { stealthForEphemeral } from "../src/background/stealth";

function walletFrom(seedByte: string) {
  const ikm = `0x${seedByte.repeat(32)}` as const;
  const keys = deriveKeysFromSignature(ikm);
  const metaAddress = stealthMetaAddressToHex(
    keysToStealthMetaAddress(keys.viewingKey, keys.spendingKey).metaAddress,
  );
  return { ...keys, metaAddress };
}

const alice = walletFrom("11"); // sender
const bob = walletFrom("22"); // recipient
const ephemeral = new Uint8Array(32).fill(7);

describe("stealth send announcement", () => {
  it("announces the account the money was actually sent to", () => {
    const prepared = stealthForEphemeral(bob.metaAddress, ephemeral);

    // What the background funds is an ordinary Stellar account; what it
    // publishes is the 20-byte scanning id plus the ephemeral public key.
    expect(prepared.stealthStellarAddress).toMatch(/^G[A-Z2-7]{55}$/);
    expect(prepared.stealthAddress).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(prepared.metadata[0]).toBe(prepared.viewTag);

    // And Bob, scanning with only his keys and the published announcement,
    // must arrive at the same account AND be able to sign for it.
    const matches = scanAnnouncements({
      announcements: [
        {
          stealthAddress: prepared.stealthAddress,
          ephemeralPubKey: prepared.ephemeralPubKey,
          viewTag: prepared.viewTag,
        },
      ],
      viewingKey: bob.viewingKey,
      spendingKey: bob.spendingKey,
    });
    expect(matches).toHaveLength(1);
    expect(matches[0].stealthStellarAddress).toBe(prepared.stealthStellarAddress);
    const keypair = deriveStealthStellarKeypairFromStealthPrivKey(matches[0].stealthPrivKey);
    expect(keypair.publicKey()).toBe(prepared.stealthStellarAddress);
  });

  it("does not describe the sender's own address", () => {
    // The bug: announcing material derived from the SENDER's meta-address. It
    // looks like a valid announcement and fails only on the recipient's side.
    const toBob = stealthForEphemeral(bob.metaAddress, ephemeral);
    const toSelf = stealthForEphemeral(alice.metaAddress, ephemeral);

    expect(toSelf.stealthStellarAddress).not.toBe(toBob.stealthStellarAddress);
    // The view tag is the cheap filter a recipient applies first: with the
    // wrong one, Bob's scan discards the announcement 255 times out of 256
    // without even deriving an address.
    expect(
      toSelf.viewTag === toBob.viewTag && toSelf.stealthAddress === toBob.stealthAddress,
    ).toBe(false);

    // Bob's scanner, fed the self-derived announcement, finds nothing at all.
    const matches = scanAnnouncements({
      announcements: [
        {
          stealthAddress: toSelf.stealthAddress,
          ephemeralPubKey: toSelf.ephemeralPubKey,
          viewTag: toSelf.viewTag,
        },
      ],
      viewingKey: bob.viewingKey,
      spendingKey: bob.spendingKey,
    });
    expect(matches).toHaveLength(0);
  });

  it("recomputes the same payment from the recipient and the secret alone", () => {
    // What the retry path depends on: nothing about the payment is stored
    // except the recipient and a ladder index, so both have to be sufficient.
    const first = stealthForEphemeral(bob.metaAddress, ephemeral);
    const again = stealthForEphemeral(bob.metaAddress, ephemeral);
    expect(again.stealthStellarAddress).toBe(first.stealthStellarAddress);
    expect(again.stealthAddress).toBe(first.stealthAddress);
    expect([...again.ephemeralPubKey]).toEqual([...first.ephemeralPubKey]);
    expect(again.viewTag).toBe(first.viewTag);
  });

  it("keeps publishAnnounce deriving against the RECIPIENT meta, forever", () => {
    // The tripwire, ported: the announce leg must re-derive from its
    // recipientMeta parameter, never from the wallet's own identity. Deriving
    // against our own meta-address would announce a view tag the recipient's
    // scanner can never match, and the money would be paid but never found.
    // This fails the build the moment anyone reaches for getMetaAddress (or
    // the identity) inside publishAnnounce.
    const source = readFileSync(join(__dirname, "../src/background/send.ts"), "utf8");
    const start = source.indexOf("async function publishAnnounce(");
    expect(start).toBeGreaterThan(-1);
    const body = source.slice(start, source.indexOf("\n}", start));

    // The derivation runs against the function's own recipientMeta parameter…
    expect(body).toMatch(/stealthForEphemeral\(\s*recipientMeta/);
    // …and nothing identity-shaped is consulted inside the function.
    expect(body).not.toContain("getMetaAddress");
    expect(body).not.toContain("getIdentity");

    // And the retry path hands it the STORED recipient, so a service-worker
    // death between the legs re-derives the identical announcement.
    expect(source).toContain("publishAnnounce(keypair, entry.index, entry.recipient)");
  });
});
