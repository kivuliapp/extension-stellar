/**
 * Activity-screen helpers — pure. Self-contained on purpose: the home screen has
 * sibling helpers (screens/home/lib.ts) but areas are built concurrently, so this
 * dir carries its own copies of the tiny shared bits (day grouping, labels).
 */

import type { ActivityItem, ActivityKind, ChainKey } from "../../services/types";

// --- labels ------------------------------------------------------------------------------

export const CHAIN_NATIVE: Record<ChainKey, { symbol: string; decimals: number }> = {
  stellar: { symbol: "XLM", decimals: 7 },
};

/** Plain-chain fallback when the session's network list can't name it. */
export const CHAIN_NAME: Record<ChainKey, string> = {
  stellar: "Stellar",
};

const KIND_TITLE: Record<ActivityKind, string> = {
  send: "Sent",
  receive: "Received",
  sweep: "Swept in",
  approve: "Approved",
  contract: "Contract call",
  swap: "Swapped",
  shield: "Moved to your private balance",
};

/** Row/detail title — approvals name the asset ("Approved USDC"). */
export function titleOf(item: ActivityItem): string {
  if (item.kind === "approve" && item.assetSymbol) return `Approved ${item.assetSymbol}`;
  return KIND_TITLE[item.kind];
}

/** Money in gets "+" (and the gold value tint); money out "-"; the rest neutral. */
export const ACTIVITY_SIGN: Partial<Record<ActivityKind, "+" | "-">> = {
  send: "-",
  receive: "+",
  sweep: "+",
  shield: "+",
  swap: "+",
};

export const STATUS_LABEL: Record<ActivityItem["status"], string> = {
  pending: "Pending",
  confirmed: "Confirmed",
  failed: "Failed",
};

export function looksLikeAddress(value: string): boolean {
  return /^G[A-Z2-7]{55}$/.test(value);
}

// --- filters (ACT-02) --------------------------------------------------------------------

/**
 * No "swapped": nothing in this build can produce a swap, and a filter whose
 * only possible result is an empty list reads as "you have no swaps" rather
 * than "swapping does not exist here".
 */
export type TypeFilter = "all" | "sent" | "received" | "approvals";
export type AssetFilter = "all" | "XLM" | "USDC";
export type StatusFilter = "all" | "pending" | "failed";

export interface ActivityFilters {
  type: TypeFilter;
  asset: AssetFilter;
  status: StatusFilter;
}

export const DEFAULT_FILTERS: ActivityFilters = { type: "all", asset: "all", status: "all" };

export const TYPE_OPTIONS: { id: TypeFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "sent", label: "Sent" },
  { id: "received", label: "Received" },
  { id: "approvals", label: "Approvals" },
];

export const ASSET_OPTIONS: { id: AssetFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "XLM", label: "XLM" },
  { id: "USDC", label: "USDC" },
];

export const STATUS_OPTIONS: { id: StatusFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "pending", label: "Pending" },
  { id: "failed", label: "Failed" },
];

/** "Received" includes everything that lands money: receive, sweep, auto-shield. */
const TYPE_KINDS: Record<Exclude<TypeFilter, "all">, ActivityKind[]> = {
  sent: ["send"],
  received: ["receive", "sweep", "shield"],
  approvals: ["approve"],
};

export function applyFilters(items: ActivityItem[], f: ActivityFilters): ActivityItem[] {
  return items.filter((item) => {
    if (f.type !== "all" && !TYPE_KINDS[f.type].includes(item.kind)) return false;
    if (f.asset !== "all" && (item.assetSymbol ?? CHAIN_NATIVE[item.chain].symbol) !== f.asset)
      return false;
    if (f.status !== "all" && item.status !== f.status) return false;
    return true;
  });
}

export function isDefaultFilters(f: ActivityFilters): boolean {
  return f.type === "all" && f.asset === "all" && f.status === "all";
}

/** "Filter: All types · All assets" (+ status only when narrowed). */
export function filterSummary(f: ActivityFilters): string {
  const type = f.type === "all" ? "All types" : TYPE_OPTIONS.find((o) => o.id === f.type)!.label;
  const asset = f.asset === "all" ? "All assets" : f.asset;
  const parts = [type, asset];
  if (f.status !== "all") parts.push(STATUS_OPTIONS.find((o) => o.id === f.status)!.label);
  return `Filter: ${parts.join(" · ")}`;
}

// --- explorer links (ACT-03) -------------------------------------------------------------

const DEFAULT_EXPLORER = "https://stellar.expert/explorer/testnet";

/** Named from the actual explorer in use — "View on StellarExpert" over some
 *  other host's link is a small lie that reads as a wrong network. */
export function explorerName(_chain: ChainKey, explorerUrl?: string): string {
  try {
    const host = new URL(explorerUrl ?? DEFAULT_EXPLORER).hostname;
    if (host.endsWith("stellar.expert")) return "StellarExpert";
    return host.replace(/^www\./, "");
  } catch {
    return "Explorer";
  }
}

/**
 * Full-hash tx link. Keeps the explorer's query string while inserting
 * /tx/<hash> into the path (stellar.expert's tx route). Callers pass the
 * ACTIVE network's explorer; the fallback matches the default network
 * (Stellar Testnet).
 */
export function txExplorerUrl(
  explorerUrl: string | undefined,
  _chain: ChainKey,
  txHash: string,
): string {
  const base = explorerUrl ?? DEFAULT_EXPLORER;
  try {
    const url = new URL(base);
    url.pathname = `${url.pathname.replace(/\/$/, "")}/tx/${txHash}`;
    return url.toString();
  } catch {
    return base;
  }
}

// --- day grouping ------------------------------------------------------------------------

function dayKey(timestamp: number): string {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function dayLabel(timestamp: number, now = new Date()): string {
  const d = new Date(timestamp);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startThat = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startToday - startThat) / 86_400_000);
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return d.toLocaleDateString(
    "en-US",
    d.getFullYear() === now.getFullYear()
      ? { month: "short", day: "numeric" }
      : { year: "numeric", month: "short", day: "numeric" },
  );
}

export interface ActivityDayGroup {
  key: string;
  label: string;
  items: ActivityItem[];
}

/** Groups an already-sorted (newest first) list into day buckets. */
export function groupByDay(items: ActivityItem[]): ActivityDayGroup[] {
  const groups: ActivityDayGroup[] = [];
  for (const item of items) {
    const key = dayKey(item.timestamp);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(item);
    else groups.push({ key, label: dayLabel(item.timestamp), items: [item] });
  }
  return groups;
}

// --- errors ------------------------------------------------------------------------------

// The shared curated-copy normalizer; re-exported so activity screens keep their import.
export { toServiceError } from "../../lib/errors";
