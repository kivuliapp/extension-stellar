/**
 * Horizon REST access for the background. All reads and classic-transaction
 * submissions go through here: one place for timeouts, error shaping, and the
 * settings-resolved endpoint. Soroban JSON-RPC traffic (contract calls,
 * events) rides the Opaque client's RpcClient instead — this module is the
 * classic half.
 *
 * Kept deliberately small: the fetch targets are the built-in endpoints from
 * host_permissions (or a user-granted custom one), and responses are parsed
 * into exactly the fields the wallet reads, never re-served to dApps.
 */

import type { StellarNetwork } from "../lib/config";
import { activeStellarNetwork, getSettings, horizonUrl } from "../lib/config";

const TIMEOUT_MS = 15_000;

export async function currentStellarNetwork(): Promise<StellarNetwork> {
  return activeStellarNetwork(await getSettings());
}

export class HorizonError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** Horizon `extras.result_codes`, when the failure carried them. */
    readonly resultCodes?: { transaction?: string; operations?: string[] },
  ) {
    super(message);
    this.name = "HorizonError";
  }
}

async function base(): Promise<string> {
  return horizonUrl(await getSettings()).replace(/\/+$/, "");
}

export async function horizonGet<T>(path: string): Promise<T> {
  const url = `${await base()}${path}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new HorizonError(`Horizon request failed (HTTP ${res.status}).`, res.status);
  }
  return (await res.json()) as T;
}

// --- accounts ---------------------------------------------------------------------------

export interface HorizonBalanceLine {
  asset_type: string;
  balance: string;
  asset_code?: string;
  asset_issuer?: string;
}

export interface HorizonAccount {
  id: string;
  sequence: string;
  subentry_count: number;
  num_sponsoring: number;
  num_sponsored: number;
  balances: HorizonBalanceLine[];
}

/** The account, or null when it does not exist yet (unfunded = 404 on Horizon). */
export async function horizonAccount(address: string): Promise<HorizonAccount | null> {
  const url = `${await base()}/accounts/${encodeURIComponent(address)}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new HorizonError(`Account read failed (HTTP ${res.status}).`, res.status);
  return (await res.json()) as HorizonAccount;
}

/** XLM balance in stroops, or null when the account does not exist. */
export function nativeBalanceStroops(account: HorizonAccount | null): bigint | null {
  if (!account) return null;
  const line = account.balances.find((b) => b.asset_type === "native");
  if (!line) return null;
  return xlmToStroops(line.balance);
}

// --- fees + reserves ----------------------------------------------------------------------

export interface FeeStats {
  /** Per-operation fee in stroops for slow / normal / fast inclusion. */
  slow: bigint;
  normal: bigint;
  fast: bigint;
}

interface HorizonFeeStats {
  last_ledger_base_fee: string;
  fee_charged: { p10: string; p50: string; p90: string };
}

export async function feeStats(): Promise<FeeStats> {
  const stats = await horizonGet<HorizonFeeStats>("/fee_stats");
  const floor = BigInt(stats.last_ledger_base_fee || "100");
  const tier = (v: string | undefined) => {
    const fee = BigInt(v || "0");
    return fee > floor ? fee : floor;
  };
  return {
    slow: tier(stats.fee_charged.p10),
    normal: tier(stats.fee_charged.p50),
    fast: tier(stats.fee_charged.p90),
  };
}

export interface NetworkReserves {
  /** Base fee per operation, stroops. */
  baseFee: bigint;
  /** Base reserve per ledger-entry unit, stroops. */
  baseReserve: bigint;
}

interface HorizonLedger {
  base_fee_in_stroops: number;
  base_reserve_in_stroops: number;
}

export async function networkReserves(): Promise<NetworkReserves> {
  const page = await horizonGet<{ _embedded: { records: HorizonLedger[] } }>(
    "/ledgers?order=desc&limit=1",
  );
  const ledger = page._embedded.records[0];
  if (!ledger) throw new HorizonError("Horizon returned no ledgers.");
  return {
    baseFee: BigInt(ledger.base_fee_in_stroops),
    baseReserve: BigInt(ledger.base_reserve_in_stroops),
  };
}

/**
 * The minimum XLM (stroops) an account must keep: (2 + subentries +
 * sponsoring - sponsored) reserve units. A plain stealth account with no
 * trustlines holds exactly 2 units (1 XLM at the current 0.5 XLM reserve).
 */
export function minimumBalanceStroops(
  account: Pick<HorizonAccount, "subentry_count" | "num_sponsoring" | "num_sponsored">,
  baseReserve: bigint,
): bigint {
  const units = 2n + BigInt(account.subentry_count + account.num_sponsoring - account.num_sponsored);
  return units * baseReserve;
}

// --- submission ---------------------------------------------------------------------------

/** Submit a signed transaction envelope (base64 XDR) through Horizon. */
export async function submitTransaction(xdr: string): Promise<{ hash: string }> {
  const url = `${await base()}/transactions`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: `tx=${encodeURIComponent(xdr)}`,
    // Submission gets a longer leash than reads: consensus takes ~5s per try.
    signal: AbortSignal.timeout(60_000),
  });
  const body = (await res.json().catch(() => null)) as
    | {
        hash?: string;
        extras?: { result_codes?: { transaction?: string; operations?: string[] } };
        detail?: string;
      }
    | null;
  if (res.ok && body?.hash) return { hash: body.hash };
  const codes = body?.extras?.result_codes;
  const summary = [codes?.transaction, ...(codes?.operations ?? [])].filter(Boolean).join(", ");
  throw new HorizonError(
    summary ? `Transaction failed: ${summary}.` : `Transaction submission failed (HTTP ${res.status}).`,
    res.status,
    codes,
  );
}

/** The transaction, or null while Horizon has not ingested it (or never will). */
export async function transactionStatus(
  hash: string,
): Promise<{ successful: boolean } | null> {
  const url = `${await base()}/transactions/${encodeURIComponent(hash)}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new HorizonError(`Transaction read failed (HTTP ${res.status}).`, res.status);
  const body = (await res.json()) as { successful?: boolean };
  return { successful: body.successful === true };
}

// --- amounts ------------------------------------------------------------------------------

export const STROOPS_PER_XLM = 10_000_000n;

/** Horizon decimal amount ("12.3456789") → stroops. */
export function xlmToStroops(amount: string): bigint {
  const [whole = "0", frac = ""] = amount.split(".");
  const fracPadded = (frac + "0000000").slice(0, 7);
  const sign = whole.startsWith("-") ? -1n : 1n;
  const wholeAbs = whole.replace(/^-/, "") || "0";
  return sign * (BigInt(wholeAbs) * STROOPS_PER_XLM + BigInt(fracPadded || "0"));
}

/** Stroops → Horizon decimal amount string ("12.3456789", trailing zeros trimmed). */
export function stroopsToXlm(stroops: bigint): string {
  const negative = stroops < 0n;
  const abs = negative ? -stroops : stroops;
  const whole = abs / STROOPS_PER_XLM;
  const frac = (abs % STROOPS_PER_XLM).toString().padStart(7, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}
