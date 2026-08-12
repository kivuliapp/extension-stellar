/**
 * Deterministic-ephemeral DKSAP helpers. The SDK's sender-side helper
 * (`computeStealthAddressAndViewTag`) generates a RANDOM ephemeral key per
 * call; the receive and send ladders need the same math against an ephemeral
 * key the wallet derived from its seed, so a restore can regenerate every
 * address and no key ever needs storing. The math below mirrors
 * `@opaquecash/stellar`'s dksap.ts exactly (keccak of the compressed ECDH
 * point, view tag = sH[0], P_stealth = P_spend + sH·G) and is covered by a
 * round-trip test against the SDK's recipient-side reconstruction.
 */

import { secp256k1 as CURVE } from "@noble/curves/secp256k1";
import { keccak_256 } from "@noble/hashes/sha3";
import {
  bytesToBigInt,
  bytesToHex,
  deriveStealthStellarAddress,
  parseStealthMetaAddress,
} from "@opaquecash/stellar/crypto";

/** secp256k1 group order; ephemeral secrets must be valid scalars in (0, n). */
export const SECP256K1_N =
  0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

export function isValidScalar(bytes: Uint8Array): boolean {
  const s = bytesToBigInt(bytes);
  return s > 0n && s < SECP256K1_N;
}

export interface StealthDerivation {
  /** 20-byte announce id ("0x" + 40 hex) — the scanning checksum, not money. */
  stealthAddress: string;
  /** The one-time Stellar account (G address) the money actually goes to. */
  stealthStellarAddress: string;
  /** 33-byte compressed ephemeral pubkey, published in the announcement. */
  ephemeralPubKey: Uint8Array;
  viewTag: number;
  /** Announcement metadata; metadata[0] is the view tag. */
  metadata: Uint8Array;
}

/**
 * Sender-side stealth derivation with a caller-supplied ephemeral secret.
 * Works against ANY meta-address: the wallet's own (receive ladder) or a
 * recipient's (stealth send ladder).
 */
export function stealthForEphemeral(
  recipientMetaAddressHex: string,
  ephemeralPriv: Uint8Array,
): StealthDerivation {
  if (ephemeralPriv.length !== 32) throw new Error("Ephemeral private key must be 32 bytes.");
  if (!isValidScalar(ephemeralPriv)) throw new Error("Ephemeral private key is not a valid scalar.");

  const { viewPubKey, spendPubKey } = parseStealthMetaAddress(
    recipientMetaAddressHex as `0x${string}`,
  );
  const ephemeralPubKey = CURVE.getPublicKey(ephemeralPriv, true);

  // shared = e·V, hashed to the per-payment tweak.
  const V = CURVE.ProjectivePoint.fromHex(viewPubKey);
  const scalar = bytesToBigInt(ephemeralPriv) % CURVE.CURVE.n;
  if (scalar === 0n) throw new Error("Invalid ephemeral scalar");
  const shared = V.multiply(scalar).toRawBytes(true);
  const sH = keccak_256(shared);
  const viewTag = sH[0];

  // P_stealth = P_spend + sH·G
  const sHMod = bytesToBigInt(sH) % CURVE.CURVE.n;
  if (sHMod === 0n) throw new Error("Invalid scalar from hash");
  const P_stealth = CURVE.ProjectivePoint.fromHex(spendPubKey).add(
    CURVE.ProjectivePoint.BASE.multiply(sHMod),
  );
  const uncompressed = P_stealth.toRawBytes(false);
  const stealthAddress = "0x" + bytesToHex(keccak_256(uncompressed.slice(1)).slice(12));

  return {
    stealthAddress,
    stealthStellarAddress: deriveStealthStellarAddress(uncompressed),
    ephemeralPubKey,
    viewTag,
    metadata: new Uint8Array([viewTag]),
  };
}
