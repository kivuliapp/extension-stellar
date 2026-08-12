// Keyring crypto invariants (spec 1.9): wrong password fails closed, tampered
// ciphertext rejects, and the BIP-39 recovery phrase round-trips with typo detection.
import { describe, expect, it } from "vitest";
import {
  ENTROPY_LENGTH,
  RECOVERY_WORD_COUNT,
  entropyToIkmHex,
  entropyToRecoveryWords,
  generateEntropy,
  openVault,
  recoveryWordsToEntropy,
  sealVault,
} from "../src/background/vault-crypto";

describe("vault seal/open", () => {
  it("round-trips the entropy under the right password", async () => {
    const entropy = generateEntropy();
    const blob = await sealVault("correct horse", entropy);
    expect(blob.v).toBe(1);
    expect(blob.kdf.iterations).toBeGreaterThanOrEqual(600_000);
    expect(await openVault("correct horse", blob)).toEqual(entropy);
  });

  it("rejects a wrong password", async () => {
    const blob = await sealVault("right", generateEntropy());
    await expect(openVault("wrong", blob)).rejects.toThrow(/Invalid password/);
  });

  it("rejects tampered ciphertext (GCM auth)", async () => {
    const blob = await sealVault("pw123456", generateEntropy());
    const ct = Uint8Array.from(atob(blob.ct), (c) => c.charCodeAt(0));
    ct[0] ^= 0xff;
    const tampered = { ...blob, ct: btoa(String.fromCharCode(...ct)) };
    await expect(openVault("pw123456", tampered)).rejects.toThrow(/Invalid password/);
  });

  it("rejects unknown vault versions instead of guessing", async () => {
    const blob = await sealVault("pw123456", generateEntropy());
    await expect(openVault("pw123456", { ...blob, v: 2 as 1 })).rejects.toThrow(/version/);
  });
});

describe("recovery phrase (BIP-39, 12 words)", () => {
  it("round-trips entropy through the word list", () => {
    const entropy = generateEntropy();
    const words = entropyToRecoveryWords(entropy);
    expect(words).toHaveLength(RECOVERY_WORD_COUNT);
    expect(recoveryWordsToEntropy(words.join(" "))).toEqual(entropy);
  });

  it("normalizes case and whitespace on restore", () => {
    const entropy = generateEntropy();
    const sloppy = entropyToRecoveryWords(entropy)
      .map((w, i) => (i % 2 ? w.toUpperCase() : ` ${w} `))
      .join("  \n");
    expect(recoveryWordsToEntropy(sloppy)).toEqual(entropy);
  });

  it("rejects a wrong word count with a clear message", () => {
    const words = entropyToRecoveryWords(generateEntropy());
    expect(() => recoveryWordsToEntropy(words.slice(0, 11).join(" "))).toThrow(/12 words/);
  });

  it("rejects a swapped word via the checksum", () => {
    const words = entropyToRecoveryWords(generateEntropy());
    // Replace one word with a different valid list word; the checksum must catch it
    // (a ~1/16 false-accept chance per attempt, so try a few candidates).
    const candidates = ["abandon", "zoo", "wolf", "legal", "winner", "thank", "yellow"];
    const broken = candidates
      .filter((c) => c !== words[0])
      .map((c) => [c, ...words.slice(1)].join(" "));
    expect(broken.some((p) => throws(() => recoveryWordsToEntropy(p)))).toBe(true);
  });

  it("rejects words outside the BIP-39 list", () => {
    const words = entropyToRecoveryWords(generateEntropy());
    const bad = ["kivuli", ...words.slice(1)].join(" ");
    expect(() => recoveryWordsToEntropy(bad)).toThrow(/valid recovery phrase/);
  });

  it("derives a 64-byte BIP-39 seed as the SDK ikm", () => {
    const entropy = new Uint8Array(ENTROPY_LENGTH).fill(7);
    const hex = entropyToIkmHex(entropy);
    expect(hex).toMatch(/^0x[0-9a-f]{128}$/);
    // Deterministic: same entropy, same ikm.
    expect(entropyToIkmHex(entropy)).toBe(hex);
  });
});

function throws(fn: () => unknown): boolean {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}
