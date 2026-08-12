/**
 * Pure vault cryptography: password -> KDF -> AES-256-GCM over the wallet's 16-byte
 * BIP-39 entropy, plus the standard 12-word recovery phrase encoding. No chrome.* here
 * so the whole file is unit-testable in Node (WebCrypto via globalThis.crypto).
 *
 * The canonical secret is 128-bit entropy; its 12-word English mnemonic is what users
 * back up (familiar wallet UX, fixed 2048-word list, built-in checksum), and the HKDF
 * ikm fed to the SDK is the BIP-39 seed of that mnemonic.
 *
 * At-rest invariant (OPQ-013): raw key bytes never touch readable storage - only this
 * versioned ciphertext blob does. The KDF params live in the blob so they can be
 * hardened later without locking existing users out (migrate on unlock).
 */

import {
  entropyToMnemonic,
  mnemonicToEntropy,
  mnemonicToSeedSync,
  validateMnemonic,
} from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";

/** 128-bit entropy -> 12 words, the size users know from MetaMask/Phantom. */
export const ENTROPY_LENGTH = 16;
export const RECOVERY_WORD_COUNT = 12;

const PBKDF2_ITERATIONS = 600_000;

export interface VaultBlob {
  v: 1;
  kdf: { algo: "PBKDF2-SHA256"; iterations: number; salt: string };
  iv: string;
  ct: string;
}

export function generateEntropy(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(ENTROPY_LENGTH));
}

/** The HKDF ikm the SDK consumes (`walletSignature`): the BIP-39 seed, hex-encoded. */
export function entropyToIkmHex(entropy: Uint8Array): `0x${string}` {
  const seed = mnemonicToSeedSync(entropyToRecoveryWords(entropy).join(" "));
  return `0x${Array.from(seed, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    material,
    { name: "AES-GCM", length: 256 },
    false, // non-extractable KEK
    ["encrypt", "decrypt"],
  );
}

export async function sealVault(password: string, entropy: Uint8Array): Promise<VaultBlob> {
  if (entropy.length !== ENTROPY_LENGTH) {
    throw new Error(`entropy must be ${ENTROPY_LENGTH} bytes`);
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(password, salt, PBKDF2_ITERATIONS);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    entropy as BufferSource,
  );
  return {
    v: 1,
    kdf: { algo: "PBKDF2-SHA256", iterations: PBKDF2_ITERATIONS, salt: toB64(salt) },
    iv: toB64(iv),
    ct: toB64(new Uint8Array(ct)),
  };
}

/** Throws on wrong password or tampered ciphertext (GCM auth failure). */
export async function openVault(password: string, blob: VaultBlob): Promise<Uint8Array> {
  if (blob.v !== 1 || blob.kdf.algo !== "PBKDF2-SHA256") {
    throw new Error(`Unsupported vault version/KDF (v=${blob.v})`);
  }
  const key = await deriveAesKey(password, fromB64(blob.kdf.salt), blob.kdf.iterations);
  let pt: ArrayBuffer;
  try {
    pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromB64(blob.iv) as BufferSource },
      key,
      fromB64(blob.ct) as BufferSource,
    );
  } catch {
    throw new Error("Invalid password");
  }
  const entropy = new Uint8Array(pt);
  if (entropy.length === 65) {
    // Pre-mnemonic dev vault (raw 65-byte ikm, never distributed).
    throw new Error("Legacy dev wallet format - reset the extension and create a new wallet");
  }
  if (entropy.length !== ENTROPY_LENGTH) throw new Error("Corrupt vault payload");
  return entropy;
}

// --- recovery phrase (BIP-39, 12 English words) ---------------------------------------

export function entropyToRecoveryWords(entropy: Uint8Array): string[] {
  return entropyToMnemonic(entropy, wordlist).split(" ");
}

/** Throws on unknown words, wrong word count, or a checksum mismatch. */
export function recoveryWordsToEntropy(phrase: string): Uint8Array {
  const normalized = phrase.trim().toLowerCase().split(/\s+/).join(" ");
  const count = normalized === "" ? 0 : normalized.split(" ").length;
  if (count !== RECOVERY_WORD_COUNT) {
    throw new Error(`Expected ${RECOVERY_WORD_COUNT} words, got ${count}`);
  }
  if (!validateMnemonic(normalized, wordlist)) {
    throw new Error("Not a valid recovery phrase - check each word against your backup");
  }
  return mnemonicToEntropy(normalized, wordlist);
}

function toB64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
