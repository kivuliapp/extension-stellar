/**
 * Issued assets ("tokens" in the UI): classic Stellar assets identified by
 * CODE:ISSUER. Unlike an EVM chain there is no per-token contract read —
 * Horizon returns every trustline balance with the account — so listing is a
 * display concern, not a discovery one. The imported list exists so the UI
 * knows which assets the user cares to see named, and it is stored per
 * network: an issuer G address means a different asset on a different network.
 *
 * v1 ships no curated list. Stellar testnet has no canonical asset registry,
 * and shipping a hand-picked one would put this build in the business of
 * endorsing issuers. Users import the assets they expect.
 */

import type { AccountBalances, NoteTokenBalance, TokenInfo } from "../lib/messages";
import { activeStellarNetwork, getSettings } from "../lib/config";
import { horizonAccount, horizonGet, nativeBalanceStroops, type HorizonAccount } from "./stellar-rpc";

const LEGACY_KEY = "kivuli:tokens";

function storageKey(networkId: string): string {
  return `kivuli:tokens:${networkId}`;
}

async function activeNetworkId(): Promise<string> {
  return activeStellarNetwork(await getSettings()).id;
}

/** Canonical asset id. Codes are case-sensitive on-chain; issuers are strkeys. */
export function assetIdOf(code: string, issuer: string): string {
  return `${code}:${issuer}`;
}

export function parseAssetId(assetId: string): { code: string; issuer: string } {
  const [code, issuer] = assetId.split(":");
  if (!code || !/^[A-Za-z0-9]{1,12}$/.test(code) || !/^G[A-Z2-7]{55}$/.test(issuer ?? "")) {
    throw new Error("Asset ids look like CODE:ISSUER (a code and the issuer's G address).");
  }
  return { code, issuer };
}

/** v1 curates nothing; the export stays so callers and tests keep one shape. */
export function curatedTokens(): TokenInfo[] {
  return [];
}

async function readImported(): Promise<TokenInfo[]> {
  const key = storageKey(await activeNetworkId());
  const stored = (await chrome.storage.local.get(key))[key] as TokenInfo[] | undefined;
  if (stored) return stored;
  // Pre-network builds stored one global list; adopt it into the active
  // network once and leave the legacy key behind.
  const legacy = (await chrome.storage.local.get(LEGACY_KEY))[LEGACY_KEY] as
    | TokenInfo[]
    | undefined;
  if (legacy && legacy.length > 0) {
    await chrome.storage.local.set({ [key]: legacy });
    await chrome.storage.local.remove(LEGACY_KEY);
    return legacy;
  }
  return [];
}

/** Curated + imported, imported last, deduped by asset id. */
export async function listTokens(): Promise<TokenInfo[]> {
  const imported = await readImported();
  const seen = new Set<string>();
  const out: TokenInfo[] = [];
  for (const token of [...curatedTokens(), ...imported]) {
    if (seen.has(token.id)) continue;
    seen.add(token.id);
    out.push(token);
  }
  return out;
}

export async function importedTokenCount(): Promise<number> {
  return (await readImported()).length;
}

/**
 * Import an asset by CODE:ISSUER. Validated against Horizon's asset index so a
 * typo'd issuer is refused at import time, not rendered as a zero balance
 * forever.
 */
export async function importToken(assetId: string): Promise<TokenInfo> {
  const { code, issuer } = parseAssetId(assetId.trim());
  const page = await horizonGet<{ _embedded: { records: unknown[] } }>(
    `/assets?asset_code=${encodeURIComponent(code)}&asset_issuer=${encodeURIComponent(issuer)}&limit=1`,
  );
  if (page._embedded.records.length === 0) {
    throw new Error("No such asset on this network. Check the code and issuer.");
  }
  const token: TokenInfo = {
    id: assetIdOf(code, issuer),
    code,
    issuer,
    symbol: code,
    name: code,
    decimals: 7,
  };
  const imported = await readImported();
  if (!imported.some((t) => t.id === token.id)) {
    imported.push(token);
    const key = storageKey(await activeNetworkId());
    await chrome.storage.local.set({ [key]: imported });
  }
  return token;
}

export async function removeToken(assetId: string): Promise<void> {
  const imported = await readImported();
  const key = storageKey(await activeNetworkId());
  await chrome.storage.local.set({
    [key]: imported.filter((t) => t.id !== assetId),
  });
}

/** Wallet erase: imported assets belong to the erased identity's view. */
export async function clearTokens(): Promise<void> {
  const keys = [LEGACY_KEY, ...["testnet"].map(storageKey)];
  await chrome.storage.local.remove(keys);
}

/**
 * Every non-native balance of a Horizon account, keyed by asset id. Horizon
 * hands these back with the account — no per-asset round trips — so unlike the
 * EVM build there is no curation gate on what gets SEEN.
 */
export function assetBalancesOfAccount(
  account: HorizonAccount | null,
): Record<string, NoteTokenBalance> | undefined {
  if (!account) return undefined;
  const out: Record<string, NoteTokenBalance> = {};
  for (const line of account.balances) {
    if (line.asset_type === "native") continue;
    if (!line.asset_code || !line.asset_issuer) continue;
    const raw = horizonAmountToRaw(line.balance);
    if (raw <= 0n) continue; // only positive balances are recorded
    out[assetIdOf(line.asset_code, line.asset_issuer)] = {
      symbol: line.asset_code,
      decimals: 7,
      raw: raw.toString(),
    };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Horizon "12.3456789" → raw 7-decimal units. */
function horizonAmountToRaw(amount: string): bigint {
  const [whole = "0", frac = ""] = amount.split(".");
  return BigInt(whole) * 10_000_000n + BigInt((frac + "0000000").slice(0, 7) || "0");
}

/** Native + asset balances of one account, for the UI's account views. */
export async function accountBalances(address: string): Promise<AccountBalances> {
  const account = await horizonAccount(address);
  const tokens: Record<string, string> = {};
  const balances = assetBalancesOfAccount(account);
  if (balances) {
    for (const [id, line] of Object.entries(balances)) tokens[id] = line.raw;
  }
  return {
    native: (nativeBalanceStroops(account) ?? 0n).toString(),
    tokens,
  };
}
