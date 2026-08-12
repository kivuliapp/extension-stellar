/**
 * The keyring: owns the master secret's lifecycle. Plaintext ikm exists ONLY in this
 * module's memory while unlocked. Layers:
 *
 *  - At rest: `VaultBlob` ciphertext in chrome.storage.local (password -> PBKDF2 -> AES-GCM).
 *  - Session: because the SW dies after ~30s idle, an unlocked state must survive
 *    restarts without the password. A random non-extractable AES key lives in IndexedDB
 *    and its ciphertext of the ikm in chrome.storage.session (memory-backed, cleared on
 *    browser exit) - the app's signatureSession pattern, hardened with the password at
 *    the outer layer. Neither half alone yields the secret.
 *  - Auto-lock: a chrome.alarms timeout wipes memory + both session halves.
 *  - Brute force: failed unlocks back off exponentially after 5 attempts.
 */

import { getSettings } from "../lib/config";
import {
  entropyToIkmHex,
  entropyToRecoveryWords,
  generateEntropy,
  openVault,
  recoveryWordsToEntropy,
  sealVault,
  type VaultBlob,
} from "./vault-crypto";

const VAULT_KEY = "kivuli:vault";
const ATTEMPTS_KEY = "kivuli:unlock-attempts";
const SESSION_KEY = "kivuli:session-ct";
export const AUTOLOCK_ALARM = "kivuli:autolock";

const IDB_NAME = "kivuli-keyring";
const IDB_STORE = "session-keys";

interface VaultRecord {
  blob: VaultBlob;
  /** False until the user confirms the recovery backup; the wallet stays inert. */
  activated: boolean;
  createdAt: number;
}

interface AttemptRecord {
  count: number;
  lockedUntil: number;
}

let entropy: Uint8Array | null = null;
/** BIP-39 seed hex, derived once per unlock (PBKDF2-2048 inside mnemonicToSeedSync). */
let ikmHexCache: `0x${string}` | null = null;
const lockListeners = new Set<() => void>();

export function onLock(fn: () => void): void {
  lockListeners.add(fn);
}

export async function getVaultRecord(): Promise<VaultRecord | null> {
  return ((await chrome.storage.local.get(VAULT_KEY))[VAULT_KEY] as VaultRecord) ?? null;
}

export async function vaultStatus(): Promise<{
  initialized: boolean;
  unlocked: boolean;
  activated: boolean;
}> {
  const record = await getVaultRecord();
  return {
    initialized: record !== null,
    unlocked: (await resume()) !== null,
    activated: record?.activated ?? false,
  };
}

/** Create a fresh standalone identity (128-bit entropy -> 12-word phrase). */
export async function createVault(password: string): Promise<void> {
  if (await getVaultRecord()) throw new Error("A wallet already exists");
  if (password.length < 8) throw new Error("Password must be at least 8 characters");
  const fresh = generateEntropy();
  const blob = await sealVault(password, fresh);
  const record: VaultRecord = { blob, activated: false, createdAt: Date.now() };
  await chrome.storage.local.set({ [VAULT_KEY]: record });
  setUnlocked(fresh);
  await persistSession(fresh);
  await armAutoLock();
}

/** The 12 recovery words, derived from the in-memory secret only - never stored. */
export async function recoveryPhrase(): Promise<string[]> {
  return entropyToRecoveryWords(await requireEntropy());
}

/**
 * Settings "reveal recovery phrase": requires the password again even while unlocked
 * (MetaMask's SRP-reveal contract - an unattended unlocked popup must not leak it).
 *
 * Shares unlock()'s attempt counter: this is the same password being guessed for a
 * strictly higher prize (the phrase is permanent key compromise, an unlock is only
 * this session), so an unthrottled reveal would be a free oracle that walks around
 * the lockout on the unlock screen.
 */
export async function revealRecovery(password: string): Promise<string[]> {
  const record = await getVaultRecord();
  if (!record) throw new Error("No wallet exists yet");
  const attempts = await readAttempts();
  requireNotThrottled(attempts);
  let opened: Uint8Array;
  try {
    opened = await openVault(password, record.blob);
  } catch (err) {
    await recordFailedAttempt(attempts);
    throw err;
  }
  await chrome.storage.local.remove(ATTEMPTS_KEY);
  return entropyToRecoveryWords(opened);
}

/**
 * Verify the passcode for a sensitive reveal that is NOT the phrase (per-address
 * private key export). Same contract as revealRecovery: the passcode is required
 * again even while unlocked, and the check shares unlock's attempt counter,
 * because it is the same password being guessed for a comparable prize and an
 * unthrottled verifier would be a free oracle around the lock screen's lockout.
 */
export async function requirePassword(password: string): Promise<void> {
  const record = await getVaultRecord();
  if (!record) throw new Error("No wallet exists yet");
  const attempts = await readAttempts();
  requireNotThrottled(attempts);
  try {
    await openVault(password, record.blob);
  } catch (err) {
    await recordFailedAttempt(attempts);
    throw err;
  }
  await chrome.storage.local.remove(ATTEMPTS_KEY);
}

export async function confirmBackup(): Promise<void> {
  const record = await getVaultRecord();
  if (!record) throw new Error("No wallet to activate");
  await chrome.storage.local.set({ [VAULT_KEY]: { ...record, activated: true } });
}

/** Discard a wallet whose backup was never confirmed (onboarding "back"). Refuses on an active wallet. */
export async function resetInactiveVault(): Promise<void> {
  const record = await getVaultRecord();
  if (!record) return;
  if (record.activated) throw new Error("Refusing to reset an activated wallet");
  await chrome.storage.local.remove([VAULT_KEY, ATTEMPTS_KEY]);
  await lock();
}

/**
 * Erase the wallet outright, activated or not — the forgot-password / danger-zone
 * path. Destroys only local state; funds stay recoverable from the phrase. The
 * caller (index.ts) clears the other domains' storage alongside.
 */
export async function eraseVault(): Promise<void> {
  await chrome.storage.local.remove([VAULT_KEY, ATTEMPTS_KEY]);
  await lock();
}

export async function restoreVault(recovery: string, password: string): Promise<void> {
  if (password.length < 8) throw new Error("Password must be at least 8 characters");
  const restored = recoveryWordsToEntropy(recovery);
  const blob = await sealVault(password, restored);
  const record: VaultRecord = { blob, activated: true, createdAt: Date.now() };
  await chrome.storage.local.set({ [VAULT_KEY]: record });
  // The lockout belonged to the passcode this restore just replaced. Leaving it
  // means the correct new passcode is refused at the next lock — with a wait of
  // up to an hour and no explanation.
  await chrome.storage.local.remove(ATTEMPTS_KEY);
  setUnlocked(restored);
  await persistSession(restored);
  await armAutoLock();
}

/**
 * Re-seal the vault under a new passcode. The secret never leaves this module:
 * the old passcode opens the blob, the new one seals the same entropy back.
 *
 * Throttled on the same counter as unlock and reveal, because it takes the same
 * guess for a comparable prize — an unthrottled "verify the current passcode"
 * endpoint would be a free oracle that walks around the lock screen's lockout.
 */
export async function changePassword(current: string, next: string): Promise<void> {
  const record = await getVaultRecord();
  if (!record) throw new Error("No wallet exists yet");
  if (next.length < 8) throw new Error("Password must be at least 8 characters");

  const attempts = await readAttempts();
  requireNotThrottled(attempts);
  let opened: Uint8Array;
  try {
    opened = await openVault(current, record.blob);
  } catch (err) {
    await recordFailedAttempt(attempts);
    throw err;
  }

  const blob = await sealVault(next, opened);
  await chrome.storage.local.set({ [VAULT_KEY]: { ...record, blob } });
  await chrome.storage.local.remove(ATTEMPTS_KEY);
  // The session layer holds the entropy, not the passcode, so an unlocked
  // wallet stays unlocked — but re-arm the timer, since this was activity.
  await armAutoLock();
}

// --- password-attempt throttling (shared by unlock and revealRecovery) ---------------

async function readAttempts(): Promise<AttemptRecord> {
  return (
    ((await chrome.storage.local.get(ATTEMPTS_KEY))[ATTEMPTS_KEY] as AttemptRecord) ?? {
      count: 0,
      lockedUntil: 0,
    }
  );
}

function requireNotThrottled(attempts: AttemptRecord): void {
  if (Date.now() < attempts.lockedUntil) {
    const wait = Math.ceil((attempts.lockedUntil - Date.now()) / 1000);
    throw new Error(`Too many attempts - try again in ${wait}s`);
  }
}

/** Escalates to a timed lockout once past 5 misses, doubling up to an hour. */
async function recordFailedAttempt(attempts: AttemptRecord): Promise<void> {
  const count = attempts.count + 1;
  const lockedUntil = count >= 5 ? Date.now() + Math.min(2 ** (count - 5), 3600) * 1000 : 0;
  await chrome.storage.local.set({ [ATTEMPTS_KEY]: { count, lockedUntil } });
}

export async function unlock(password: string): Promise<void> {
  const record = await getVaultRecord();
  if (!record) throw new Error("No wallet exists yet");

  const attempts = await readAttempts();
  requireNotThrottled(attempts);

  let opened: Uint8Array;
  try {
    opened = await openVault(password, record.blob);
  } catch (err) {
    await recordFailedAttempt(attempts);
    throw err;
  }
  setUnlocked(opened);
  await chrome.storage.local.remove(ATTEMPTS_KEY);
  await persistSession(opened);
  await armAutoLock();
}

export async function lock(): Promise<void> {
  entropy = null;
  ikmHexCache = null;
  lastTouchAt = 0; // the debounce belongs to the session that just ended
  await chrome.storage.session.remove(SESSION_KEY);
  await deleteSessionKey();
  await chrome.alarms.clear(AUTOLOCK_ALARM);
  for (const fn of lockListeners) fn();
}

function setUnlocked(secret: Uint8Array): void {
  entropy = secret;
  ikmHexCache = null;
}

/**
 * Re-hydrate the unlocked state after an SW restart via the session layer.
 * Returns null when locked (never throws).
 */
export async function resume(): Promise<Uint8Array | null> {
  if (entropy) return entropy;
  try {
    const stored = (await chrome.storage.session.get(SESSION_KEY))[SESSION_KEY] as
      | { iv: string; ct: string }
      | undefined;
    if (!stored) return null;
    const key = await getSessionKey(false);
    if (!key) return null;
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromB64(stored.iv) as BufferSource },
      key,
      fromB64(stored.ct) as BufferSource,
    );
    setUnlocked(new Uint8Array(pt));
    return entropy;
  } catch {
    return null;
  }
}

async function requireEntropy(): Promise<Uint8Array> {
  const secret = await resume();
  if (!secret) throw new Error("Wallet is locked");
  return secret;
}

/** The SDK-facing ikm (`walletSignature`): BIP-39 seed hex of the wallet mnemonic. */
export async function requireIkmHex(): Promise<`0x${string}`> {
  const secret = await requireEntropy();
  ikmHexCache ??= entropyToIkmHex(secret);
  return ikmHexCache;
}

/**
 * Push the auto-lock deadline out; call on user-visible activity. Debounced:
 * the popup routes every message through this (an open UI IS activity), and
 * re-creating the alarm dozens of times per screen would be pure churn against
 * a deadline measured in minutes.
 */
let lastTouchAt = 0;

export async function touchActivity(): Promise<void> {
  const now = Date.now();
  if (now - lastTouchAt < 30_000) return;
  if (await resume()) {
    lastTouchAt = now;
    await armAutoLock();
  }
}

async function armAutoLock(): Promise<void> {
  const settings = await getSettings();
  await chrome.alarms.create(AUTOLOCK_ALARM, { delayInMinutes: settings.autoLockMinutes });
}

// --- session layer (IDB non-extractable key + storage.session ciphertext) -------------

async function persistSession(secret: Uint8Array): Promise<void> {
  const key = await getSessionKey(true);
  if (!key) return;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    secret as BufferSource,
  );
  await chrome.storage.session.set({
    [SESSION_KEY]: { iv: toB64(iv), ct: toB64(new Uint8Array(ct)) },
  });
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getSessionKey(createIfMissing: boolean): Promise<CryptoKey | null> {
  const db = await openDb();
  try {
    const existing = await idbGet<CryptoKey>(db, "current");
    if (existing) return existing;
    if (!createIfMissing) return null;
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    await idbPut(db, "current", key);
    return key;
  } finally {
    db.close();
  }
}

async function deleteSessionKey(): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete("current");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

function idbGet<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const req = db.transaction(IDB_STORE).objectStore(IDB_STORE).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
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
