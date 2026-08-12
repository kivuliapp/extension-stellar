/**
 * Pure logic behind Settings → Security & privacy → Export secret key: which
 * addresses are offered, and how their balances read. Only FUNDED addresses are
 * listed. A wallet here holds money at two kinds of address (received payments
 * and per-site wallets), and every empty one is pure derivation noise: nothing
 * to take, nothing to export, one more row to scare the user with.
 */

import { formatUnits } from "../../lib/format";
import type { Account, AssetBalance } from "../../services/types";

export interface FundedAddressRow {
  /** Spendable source id — what revealAddressKey takes. */
  id: string;
  address: string;
  /** "stellarx.com" or "Payment · GBBD…3C21" — whatever the account list says. */
  label: string;
  /** Drives the per-kind caution on the reveal screen. */
  kind: "payment" | "site-wallet";
  /** "0.42 XLM · 12 USDC" — every positive balance at this address. */
  balanceLabel: string;
}

/** True when the raw decimal amount is actually positive (bad input is not). */
function isPositive(amount: string): boolean {
  try {
    return BigInt(amount) > 0n;
  } catch {
    return false;
  }
}

/**
 * Join the account list with per-source balances and keep only addresses that
 * hold something. Order is preserved from `accounts` (newest-first upstream);
 * accounts with no balance entry are treated as empty, never guessed at.
 */
export function fundedAddressRows(
  accounts: Account[],
  balancesById: Record<string, AssetBalance[]>,
): FundedAddressRow[] {
  const rows: FundedAddressRow[] = [];
  for (const account of accounts) {
    const funded = (balancesById[account.id] ?? []).filter((a) => isPositive(a.amount));
    if (funded.length === 0) continue;
    rows.push({
      id: account.id,
      address: account.address,
      label: account.label,
      kind: account.kind === "standalone" ? "payment" : "site-wallet",
      balanceLabel: funded
        .map((a) => `${formatUnits(a.amount, a.decimals)} ${a.symbol}`)
        .join(" · "),
    });
  }
  return rows;
}
