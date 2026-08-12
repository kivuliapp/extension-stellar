/**
 * Send-flow state + pure helpers. The whole flow lives in one state object owned
 * by <Send>, so stepping back never loses progress and stories can deep-link into
 * any stage via the `initial` prop.
 *
 * Stages (Figma SEND-01 → SEND-10): recipient → (asset sheet) → amount → review →
 * sending → done | failed. The token picked in the asset sheet sets the network.
 */

import { errorMessage } from "../../lib/errors";
import { formatFiat, parseUnits, truncateMiddle } from "../../lib/format";
import {
  ServiceError,
  type Account,
  type ActivityItem,
  type AddressBookEntry,
  type AssetBalance,
  type ChainKey,
  type RecipientResolution,
  type WalletService,
} from "../../services/types";

export type SendStage = "recipient" | "amount" | "review" | "sending" | "done" | "failed";

/** Which denomination the amount field is currently edited in. USD-first by design. */
export type EntryMode = "token" | "fiat";

export interface SendOutcome {
  ok: boolean;
  txHash?: string;
  chain?: ChainKey;
  /** Curated failure copy when ok is false. */
  message?: string;
  /** Redacted technical detail behind the failure; developer mode only. */
  detail?: string | null;
}

export interface SendFlowState {
  stage: SendStage;
  recipientInput: string;
  resolution: RecipientResolution | null;
  /** "Choose what to send" sheet visibility (recipient stage). */
  assetOpen: boolean;
  /** Account + asset picked in the sheet — the token sets the network. */
  accountId: string | null;
  assetId: string | null;
  /** Amount exactly as typed — token or fiat denomination per entryMode. */
  entry: string;
  entryMode: EntryMode;
  /**
   * The amount came from tapping MAX and has not been edited since. Submit
   * re-clamps such an amount against fresh fees (downward only) instead of
   * failing the send because the quote behind it went stale.
   */
  maxSend: boolean;
  outcome: SendOutcome | null;
}

export const INITIAL_FLOW: SendFlowState = {
  stage: "recipient",
  recipientInput: "",
  resolution: null,
  assetOpen: false,
  accountId: null,
  assetId: null,
  entry: "",
  entryMode: "fiat",
  maxSend: false,
  outcome: null,
};

/** Fallback when a resolution failure carries no reason (Figma SEND-01 invalid). */
export const INVALID_RECIPIENT_COPY = "That’s not a valid address. Check it and try again.";

/** Async slice for lists/quotes: skeleton while loading, Banner + retry on error. */
export type Load<T> =
  | { status: "loading" }
  | { status: "error"; message: string; offline: boolean }
  | { status: "ready"; data: T };

// The shared curated-copy helper; re-exported so every send file keeps its import.
export { errorMessage };

export function loadError(err: unknown): { status: "error"; message: string; offline: boolean } {
  return {
    status: "error",
    message: errorMessage(err),
    offline: err instanceof ServiceError && err.code === "offline",
  };
}

export function isNativeAsset(assetId: string): boolean {
  return assetId === "xlm";
}

/** Short network name the Figma frames use ("Stellar", never the RPC's testnet label). */
export function chainName(_chain: ChainKey): string {
  return "Stellar";
}

export function nativeSymbolOf(_chain: ChainKey): string {
  return "XLM";
}

export function nativeDecimalsOf(_chain: ChainKey): number {
  return 7;
}

/**
 * Mock fiat rate implied by the balance row (fiatValue ÷ units). Testnet assets
 * have no real market — this only powers the clearly-labeled estimates.
 */
export function impliedRate(asset: AssetBalance): number | null {
  if (asset.fiatValue == null) return null;
  const units = Number(asset.amount) / 10 ** asset.decimals;
  return units > 0 ? asset.fiatValue / units : null;
}

export function rawToUnitsNumber(raw: string, decimals: number): number {
  return Number(raw) / 10 ** decimals;
}

/** Raw units → plain (ungrouped) decimal string that parseUnits can re-read. */
export function rawToInput(raw: string, decimals: number): string {
  const padded = raw.padStart(decimals + 1, "0");
  const whole = (padded.slice(0, padded.length - decimals) || "0").replace(/^0+(?=\d)/, "");
  const fraction = decimals > 0 ? padded.slice(padded.length - decimals).replace(/0+$/, "") : "";
  return fraction ? `${whole}.${fraction}` : whole;
}

/** Fiat entry → token decimal string at the mock rate (clamped to asset precision). */
export function fiatToTokenEntry(
  fiatEntry: string,
  rate: number | null,
  decimals: number,
): string | null {
  if (rate == null || rate <= 0) return null;
  const value = Number(fiatEntry);
  if (!Number.isFinite(value)) return null;
  const fixed = (value / rate).toFixed(Math.min(decimals, 8));
  return fixed.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

/** Entry string (either denomination) → raw units, or a human validation error. */
export function parseEntry(
  entry: string,
  mode: EntryMode,
  rate: number | null,
  decimals: number,
): { raw: string | null; error: string | null } {
  const trimmed = entry.trim();
  if (!trimmed || trimmed === ".") return { raw: null, error: null };
  const tokenEntry = mode === "fiat" ? fiatToTokenEntry(trimmed, rate, decimals) : trimmed;
  if (tokenEntry == null)
    return { raw: null, error: "No fiat estimate for this token. Enter a token amount." };
  try {
    return { raw: parseUnits(tokenEntry, decimals), error: null };
  } catch (err) {
    return { raw: null, error: errorMessage(err, "Enter a valid amount.") };
  }
}

/** Fiat with trailing zeros trimmed — the quiet fee style ("$1.1", "<$0.01"). */
export function trimFiat(value: number | null | undefined, currency: string): string | null {
  const formatted = formatFiat(value, currency);
  return formatted ? formatted.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "") : null;
}

// --- chain-neutral recipient resolution ------------------------------------------------

/** Chains an input shape could plausibly live on, most likely first. */
export function inferChains(_input: string): ChainKey[] {
  // Every recipient shape this build accepts (G address, meta-address, @handle)
  // lives on the one enabled chain; the fan-out shape stays so a second chain
  // slots back in without touching the callers.
  return ["stellar"];
}

/**
 * The recipient field is chain-neutral (the token picked later sets the network),
 * but resolveRecipient wants a chain — try every plausible one, first valid wins.
 */
export async function resolveAnyChain(
  service: WalletService,
  input: string,
): Promise<RecipientResolution> {
  let first: RecipientResolution | null = null;
  for (const chain of inferChains(input)) {
    const res = await service.resolveRecipient(input, chain);
    if (res.status === "valid") return res;
    first ??= res;
  }
  return first!;
}

/** Chains that can actually deliver to this resolved recipient (gates asset rows). */
export function eligibleChains(res: RecipientResolution | null): ChainKey[] {
  if (!res || res.status !== "valid") return [];
  return ["stellar"];
}

/** Friendly identity for headers and result lines: "@jordan", "GBBD…3C21". */
export function recipientDisplay(res: RecipientResolution | null): string {
  if (!res) return "";
  return res.displayName ?? (res.resolved ? truncateMiddle(res.resolved, 6, 4) : res.input);
}

// --- spendable assets (one identity, many wallets under the hood) ----------------------

export interface SpendableAsset {
  account: Account;
  asset: AssetBalance;
}

/**
 * Aggregate every wallet's balances into one calm token list. One row per
 * (chain, asset), backed by the wallet holding the most of it; zero balances hidden;
 * sorted by fiat value so the most sendable money is on top.
 */
/**
 * Every funded source, listed separately — one row per account AND asset, not
 * one row per asset.
 *
 * Collapsing to the largest balance per asset would make the wallet choose
 * which address pays, and in a wallet whose addresses are deliberately
 * unlinkable that is not a detail to hide: paying a merchant from the wallet
 * bound to another site, or from a payment a third party sent you, are
 * different acts with different disclosure. The user has to see which one they
 * are spending.
 */
export function buildSpendables(
  accounts: Account[],
  balancesByAccount: Record<string, AssetBalance[]>,
): SpendableAsset[] {
  const spendable: SpendableAsset[] = [];
  for (const account of accounts) {
    for (const asset of balancesByAccount[account.id] ?? []) {
      if (asset.amount === "0") continue;
      spendable.push({ account, asset });
    }
  }
  return spendable.sort(
    (a, b) =>
      (b.asset.fiatValue ?? 0) - (a.asset.fiatValue ?? 0) ||
      a.asset.symbol.localeCompare(b.asset.symbol) ||
      // Largest first within one asset: the source most likely to cover the
      // amount, without hiding the others.
      (BigInt(b.asset.amount) > BigInt(a.asset.amount) ? 1 : -1),
  );
}

// --- recents ---------------------------------------------------------------------------

export interface RecentRecipient {
  key: string;
  label: string;
  /** "@jordan · GB2f…9D44" — name first when we know one. */
  detail: string | null;
  /** What tapping the row types into the field. */
  input: string;
  avatarSeed: string;
}

function looksLikeName(value: string): boolean {
  return value.startsWith("@");
}

/** Contacts first (they carry human labels), then unique recent send counterparties. */
export function buildRecents(
  contacts: AddressBookEntry[],
  activity: ActivityItem[],
  limit = 4,
): RecentRecipient[] {
  const out: RecentRecipient[] = [];
  const seen = new Set<string>();
  for (const c of contacts) {
    const key = c.address.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const short = truncateMiddle(c.address, 6, 4);
    out.push({
      key: `ct-${c.id}`,
      label: c.label,
      detail: c.memo ? `${c.memo} · ${short}` : short,
      input: c.memo && looksLikeName(c.memo) ? c.memo : c.address,
      avatarSeed: c.address,
    });
  }
  for (const item of activity) {
    if (item.kind !== "send" || !item.counterparty) continue;
    const key = item.counterparty.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const named = looksLikeName(item.counterparty);
    out.push({
      key: `act-${item.id}`,
      label: named ? item.counterparty : truncateMiddle(item.counterparty, 8, 6),
      detail: null,
      input: item.counterparty,
      avatarSeed: item.counterparty,
    });
  }
  return out.slice(0, limit);
}

// --- failure copy ----------------------------------------------------------------------

/**
 * "Broadcast failed: the network rejected it." → calm banner sentence + mono reason
 * line (Figma SEND-10). Messages without a "head: detail" shape stay whole.
 */
export function splitFailure(message: string): { summary: string; reason: string | null } {
  const idx = message.indexOf(": ");
  if (idx <= 0) return { summary: message, reason: null };
  const head = message.slice(0, idx).trim();
  const reason = message.slice(idx + 2).trim().replace(/\.+$/, "");
  return { summary: head.endsWith(".") ? head : `${head}.`, reason };
}
