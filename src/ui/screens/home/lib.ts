/**
 * Home-screen helpers: labels, error normalization, identity-level balance
 * aggregation, activity day-grouping, and the locally-hidden-token store.
 * Pure functions plus one tiny external store (useSyncExternalStore).
 */

import { useSyncExternalStore } from "react";
import { formatUnits } from "../../lib/format";
import type {
  Account,
  ActivityItem,
  AssetBalance,
  ChainKey,
  NoteTokenBalance,
  ScannedOutput,
  WalletService,
} from "../../services/types";
import { ACTIVITY_SIGN } from "../activity/lib";

/**
 * Canonical kind→sign and kind→title maps live with the Activity screen — the
 * same ActivityItem must render identically on the Home tab and Activity.
 */
export { ACTIVITY_SIGN, titleOf } from "../activity/lib";

/** Chain names on activity rows. Stellar names its one built-in network. */
export const CHAIN_LABEL: Record<ChainKey, string> = {
  stellar: "Stellar Testnet",
};

/** Chain display names for token rows and the asset detail line (HOME-01 / HOME-03). */
export const CHAIN_DISPLAY: Record<ChainKey, string> = {
  stellar: "Stellar",
};

export const CHAIN_NATIVE: Record<ChainKey, { symbol: string; decimals: number }> = {
  stellar: { symbol: "XLM", decimals: 7 },
};

/** Compact network names for the header pill. */
const NETWORK_SHORT: Record<string, string> = {
  "Stellar Testnet": "Testnet",
};

export function shortNetworkName(name: string): string {
  return NETWORK_SHORT[name] ?? name;
}

/**
 * Whether fiat may render at all. The showTestnetFiat preference exists because
 * testnet "prices" are a courtesy with no market behind them — on a MAINNET
 * network fiat is governed only by whether a real quote exists (fiatValue is
 * null otherwise), and the testnet toggle has no say in either direction. So
 * this can suppress fiat on testnets, and can never conjure it anywhere: every
 * render site still requires a non-null fiat value.
 */
export function fiatVisible(
  settings: { showTestnetFiat: boolean } | null | undefined,
  activeNetwork: { testnet: boolean } | null | undefined,
): boolean {
  if (activeNetwork && !activeNetwork.testnet) return true;
  return settings?.showTestnetFiat ?? false;
}

// The shared curated-copy helpers; re-exported so home screens keep their imports.
export { toServiceError } from "../../lib/errors";
export { errorMessage as messageOf } from "../../lib/errors";

/**
 * Fallback floor, used only until the scanner has quoted the chain. Any fixed
 * number is somewhat wrong — too high and it hides payments the user could
 * spend, too low and swept-address leftovers read as money waiting — so the
 * real value comes from ScannerSnapshot.dustFloor (reserve + fee). This one is
 * the bare-account minimum reserve (1 XLM) plus a base fee.
 */
const FALLBACK_DUST_STROOPS = 10_000_100n;

function nativeBelowDust(balance: string, floorStroops?: string | null): boolean {
  try {
    const floor = floorStroops != null ? BigInt(floorStroops) : FALLBACK_DUST_STROOPS;
    return BigInt(balance) < floor;
  } catch {
    return false;
  }
}

/** The note's curated-token money, positive balances only, render-ready. */
export function noteTokenEntries(
  output: ScannedOutput,
): Array<[string, NoteTokenBalance]> {
  return Object.entries(output.tokenBalances ?? {}).filter(([, t]) => {
    try {
      return BigInt(t.raw) > 0n;
    } catch {
      return false;
    }
  });
}

function hasTokenMoney(output: ScannedOutput): boolean {
  return noteTokenEntries(output).length > 0;
}

/**
 * What the user can actually do with a note. Four states, because conflating
 * them is how the inbox ends up either nagging forever or hiding money:
 *
 *  - `moved`: this device swept it. The only case we can state as fact.
 *  - `movable`: there is a native balance worth more than the reserve + fee to
 *    move it.
 *  - `token-only`: asset money is sitting there (USDC and friends) without
 *    enough XLM beside it to pay a network fee. Assets at an address that ALSO
 *    holds spendable XLM are sendable through the send flow (the address
 *    satisfies the fee rule), so this state is the not-enough-XLM case only.
 *    Visible and counted as waiting money, since invisibility is the failure
 *    mode this state exists to prevent; the row says plainly that the address
 *    needs XLM for the fee.
 *  - `nothing-to-move`: dust or nothing. Either the sweep already happened (on
 *    this device before a restore wiped `sweptTo`, or elsewhere) or the address
 *    was never funded. The row stays visible and says so — but it is not
 *    "waiting money", and offering Move would only raise an error the user can
 *    do nothing about.
 *
 * A null balance is "not read yet", not empty: a note discovered seconds ago
 * stays actionable until its first balance lands. `sweptTo` governs only the
 * native half — a sweep never moves tokens, so token money at a swept address
 * is still waiting.
 */
export type NoteState = "moved" | "movable" | "token-only" | "nothing-to-move";

export function noteState(output: ScannedOutput, dustFloor?: string | null): NoteState {
  const tokens = hasTokenMoney(output);
  if (output.sweptTo != null) return tokens ? "token-only" : "moved";
  if (output.balance == null) return "movable";
  if (!nativeBelowDust(output.balance, dustFloor)) return "movable";
  return tokens ? "token-only" : "nothing-to-move";
}

/**
 * Notes with money still sitting on them — what the Home badge counts. Both
 * movable notes and token-only ones belong here: a wallet whose only funds are
 * a USDC payment is not empty, whatever the sweep rail can do about it yet.
 */
export function isWaiting(output: ScannedOutput, dustFloor?: string | null): boolean {
  const state = noteState(output, dustFloor);
  return state === "movable" || state === "token-only";
}

export function looksLikeAddress(value: string): boolean {
  return /^G[A-Z2-7]{55}$/.test(value);
}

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

/** Groups an already-sorted (newest first) activity list into day buckets. */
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

// --- identity-level balance aggregation ------------------------------------------------

/** One account's balance snapshot, tagged with its chain for aggregation. */
export interface AccountAssets {
  chain: ChainKey;
  assets: AssetBalance[];
}

/** Every wallet's balances in one call — the Home hero is identity-level, not per-wallet. */
export function fetchAllBalances(
  service: WalletService,
  accounts: readonly Account[],
): Promise<AccountAssets[]> {
  return Promise.all(
    accounts.map(async (a) => ({ chain: a.chain, assets: await service.getBalances(a.id) })),
  );
}

/** A token summed across every wallet that holds it (per chain). */
export interface AggregatedAsset {
  /** `${chain}:${assetId}` — stable identity for rows, routes, and the hidden set. */
  key: string;
  assetId: string;
  symbol: string;
  name: string;
  chain: ChainKey;
  decimals: number;
  /** Raw units summed across wallets, decimal string. */
  amount: string;
  fiatValue: number | null;
  address?: string;
}

export function assetKey(chain: ChainKey, assetId: string): string {
  return `${chain}:${assetId}`;
}

export function aggregateBalances(perAccount: readonly AccountAssets[]): AggregatedAsset[] {
  const map = new Map<string, AggregatedAsset>();
  for (const { chain, assets } of perAccount) {
    for (const a of assets) {
      const key = assetKey(chain, a.assetId);
      const prev = map.get(key);
      if (!prev) {
        map.set(key, {
          key,
          assetId: a.assetId,
          symbol: a.symbol,
          name: a.name,
          chain,
          decimals: a.decimals,
          amount: a.amount,
          fiatValue: a.fiatValue,
          address: a.address,
        });
      } else {
        prev.amount = (BigInt(prev.amount) + BigInt(a.amount)).toString();
        prev.fiatValue = a.fiatValue == null ? prev.fiatValue : (prev.fiatValue ?? 0) + a.fiatValue;
      }
    }
  }
  return [...map.values()].sort(
    (x, y) => (y.fiatValue ?? 0) - (x.fiatValue ?? 0) || x.symbol.localeCompare(y.symbol),
  );
}

/**
 * Null when NOTHING is priced, rather than zero.
 *
 * There are no fiat quotes for testnet assets, so every fiatValue is null — and
 * coercing those to 0 made the balance hero read a confident "$0.00" over a
 * funded wallet, which is the most alarming thing a wallet can say to someone
 * who just received money.
 */
export function totalFiat(assets: readonly AggregatedAsset[]): number | null {
  const priced = assets.filter((a) => a.fiatValue != null);
  if (priced.length === 0) return null;
  return priced.reduce((sum, a) => sum + (a.fiatValue ?? 0), 0);
}

/**
 * What the hero shows when no price exists: the native holding itself. A number
 * the user can check against the chain beats a currency figure we cannot know.
 */
export function nativeTotalText(assets: readonly AggregatedAsset[]): string {
  const native = assets.filter((a) => a.address == null);
  if (native.length === 0) return "0 XLM";
  const byChain = new Map<ChainKey, bigint>();
  for (const a of native) {
    byChain.set(a.chain, (byChain.get(a.chain) ?? 0n) + BigInt(a.amount));
  }
  return [...byChain.entries()]
    .map(([chain, raw]) => `${formatUnits(raw.toString(), CHAIN_NATIVE[chain].decimals)} ${CHAIN_NATIVE[chain].symbol}`)
    .join(" · ");
}


/** Signed fiat flow over the last 7 days — the "+$240.00 this week" line. */
export function weeklyFiatChange(items: readonly ActivityItem[], now = Date.now()): number {
  const cutoff = now - 7 * 86_400_000;
  let sum = 0;
  for (const item of items) {
    if (item.timestamp < cutoff || item.status === "failed" || item.fiatValue == null) continue;
    const sign = ACTIVITY_SIGN[item.kind];
    if (sign === "+") sum += item.fiatValue;
    else if (sign === "-") sum -= item.fiatValue;
  }
  return sum;
}

// --- locally hidden tokens (HOME-03 "Hide this token") ---------------------------------
// Session-scoped on purpose: the service has no hide list yet, and quietly dropping a
// token forever without backend state would be a lie. A popup reopen restores it.

let hiddenSnapshot: ReadonlySet<string> = new Set();
const hiddenListeners = new Set<() => void>();

function subscribeHidden(cb: () => void): () => void {
  hiddenListeners.add(cb);
  return () => {
    hiddenListeners.delete(cb);
  };
}

export function hideAsset(key: string): void {
  const next = new Set(hiddenSnapshot);
  next.add(key);
  hiddenSnapshot = next;
  for (const cb of hiddenListeners) cb();
}

export function useHiddenAssets(): ReadonlySet<string> {
  return useSyncExternalStore(subscribeHidden, () => hiddenSnapshot);
}
