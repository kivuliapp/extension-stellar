/**
 * Encrypted-at-rest wrapper around chrome.storage.local for values that ARE the
 * user's private history (the scan cache, the origin -> address map). At rest they
 * are AES-256-GCM envelopes; the keys are HKDF-derived from the wallet entropy the
 * keyring holds while unlocked, so:
 *
 *  - locked means unreadable: `secureGet` reports "locked" rather than serving
 *    anything, and `secureSet` refuses to write what it could not re-open;
 *  - nothing new is persisted: the derived CryptoKeys are non-extractable,
 *    re-derived on demand after an MV3 service-worker restart via keyring.resume(),
 *    and never written anywhere;
 *  - an identity change invalidates everything: keys are fenced to a fingerprint
 *    of the current entropy, so a restore mid-session derives fresh keys and the
 *    previous wallet's ciphertext simply stops decrypting (its callers see "no
 *    data", which is also what the erase/restore paths enforce by clearing).
 *
 * Legacy plaintext (values written before this module existed) migrates one-shot
 * on the first UNLOCKED read: the plaintext is returned to the caller and its
 * encrypted envelope replaces it on disk. While locked, legacy plaintext is not
 * served either - readable-on-disk is not the same as "the wallet may show it".
 *
 * Domain separation: each storage key gets its own derived key (the storage key
 * is folded into the HKDF info), so an envelope copied from one key to another
 * fails GCM authentication instead of decrypting in the wrong context.
 */

import { onLock, resume } from "./keyring";

/** What an encrypted value looks like in chrome.storage.local. */
interface Envelope {
  enc: 1;
  iv: string;
  ct: string;
}

export type SecureReadResult<T> =
  | { state: "ok"; value: T | null }
  | { state: "locked" };

export const LOCKED_WRITE_MESSAGE = "Wallet is locked";

export function isEnvelope(value: unknown): value is Envelope {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as Envelope).enc === 1 &&
    typeof (value as Envelope).iv === "string" &&
    typeof (value as Envelope).ct === "string"
  );
}

/**
 * Derived keys, fenced to the identity they came from. The fingerprint is a
 * SHA-256 of the entropy - held only in memory, compared on every use, so a
 * restore that swaps the entropy under a running worker can never keep
 * encrypting new data under the replaced wallet's key.
 */
let derived: { fingerprint: string; keys: Map<string, CryptoKey> } | null = null;

// Locking wipes the keyring's entropy; drop our derived material with it rather
// than holding decryption capability for a wallet the user just locked.
onLock(() => {
  derived = null;
});

async function storeKey(storageKey: string): Promise<CryptoKey | null> {
  const entropy = await resume();
  if (!entropy) {
    derived = null;
    return null;
  }
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", entropy as BufferSource));
  const fingerprint = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
  if (!derived || derived.fingerprint !== fingerprint) {
    derived = { fingerprint, keys: new Map() };
  }
  const cached = derived.keys.get(storageKey);
  if (cached) return cached;
  const master = await crypto.subtle.importKey("raw", entropy as BufferSource, "HKDF", false, [
    "deriveKey",
  ]);
  const key = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(32),
      info: new TextEncoder().encode(`kivuli:secure-store:v1:${storageKey}`),
    },
    master,
    { name: "AES-GCM", length: 256 },
    false, // never extractable - the handle is all any caller gets
    ["encrypt", "decrypt"],
  );
  derived.keys.set(storageKey, key);
  return key;
}

async function seal(key: CryptoKey, value: unknown): Promise<Envelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    new TextEncoder().encode(JSON.stringify(value)) as BufferSource,
  );
  return { enc: 1, iv: toB64(iv), ct: toB64(new Uint8Array(ct)) };
}

/**
 * Read a value, decrypting it under the unlock-derived key.
 *
 *  - locked -> { state: "locked" } (never the data, plaintext-legacy included);
 *  - absent -> value null;
 *  - undecryptable (another identity's ciphertext, or corruption) -> value null:
 *    the sane recovery is "no data", and the next write replaces the blob;
 *  - legacy plaintext -> returned, and re-written as ciphertext first.
 *
 * `migrate: false` returns legacy plaintext WITHOUT the re-write. It is for read
 * paths that run outside their store's write serialization: their migration write
 * could land after (and silently revert) a serialized writer's update. The value
 * still encrypts promptly - every writer migrates on its next pass.
 */
export async function secureGet<T>(
  storageKey: string,
  opts: { migrate?: boolean } = {},
): Promise<SecureReadResult<T>> {
  const stored = (await chrome.storage.local.get(storageKey))[storageKey];
  const key = await storeKey(storageKey);
  if (!key) return { state: "locked" };
  if (stored === undefined) return { state: "ok", value: null };

  if (!isEnvelope(stored)) {
    // One-shot migration: first unlocked read of a pre-encryption value.
    if (opts.migrate !== false) {
      await chrome.storage.local.set({ [storageKey]: await seal(key, stored) });
    }
    return { state: "ok", value: stored as T };
  }

  try {
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromB64(stored.iv) as BufferSource },
      key,
      fromB64(stored.ct) as BufferSource,
    );
    return { state: "ok", value: JSON.parse(new TextDecoder().decode(pt)) as T };
  } catch {
    // GCM auth failure: a different identity's data, or corruption. Either way
    // it is not this wallet's to show; treat as absent and let writes replace it.
    console.warn(`[kivuli] could not decrypt ${storageKey}; treating as empty`);
    return { state: "ok", value: null };
  }
}

/** Encrypt-then-write. Throws while locked: what we cannot re-open, we do not store. */
export async function secureSet(storageKey: string, value: unknown): Promise<void> {
  const key = await storeKey(storageKey);
  if (!key) throw new Error(LOCKED_WRITE_MESSAGE);
  await chrome.storage.local.set({ [storageKey]: await seal(key, value) });
}

/** Deletion needs no key - the erase paths run in every lock state. */
export async function secureRemove(storageKey: string): Promise<void> {
  await chrome.storage.local.remove(storageKey);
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
