/**
 * Send budgeting: what a send costs, what "send everything" means, and how a
 * MAX send survives the quote going stale between review and submit.
 *
 * Stellar's cost model is simpler than an EVM chain's — flat per-operation
 * fees, no gas auction — but it adds a constraint EVM does not have: the
 * minimum balance. An account cannot spend below its reserve, so every budget
 * here subtracts the reserve alongside the fee, and a MAX send means
 * "balance - reserve - fees", not "balance - fees".
 *
 * Pure functions, no chrome.*, no network: this is the part of sending that
 * must be testable on its own.
 */

export interface SendCosts {
  /** Per-transaction fee for the transfer leg, stroops. */
  fee: bigint;
  /**
   * Reserved for the announce leg of a stealth send (its own Soroban
   * transaction with a simulation-priced resource fee); 0n for plain sends.
   */
  announceFee: bigint;
  /** The SOURCE account's minimum balance — unspendable, stays behind. */
  reserve: bigint;
  /**
   * Funding a destination that does not exist yet must carry at least the new
   * account's base reserve (1 XLM on current settings); 0n when the
   * destination already exists.
   */
  newAccountMinimum: bigint;
}

/** Everything the source pays beyond the amount itself. */
export function totalSendCost(costs: SendCosts): bigint {
  return costs.fee + costs.announceFee;
}

/** The largest amount this source can send right now. */
export function maxSendableStroops(balance: bigint, costs: SendCosts): bigint {
  const max = balance - costs.reserve - totalSendCost(costs);
  return max > 0n ? max : 0n;
}

export type SendValueResolution =
  | { kind: "ok"; value: bigint }
  | { kind: "insufficient"; missing: bigint }
  | { kind: "below-account-minimum"; minimum: bigint }
  | { kind: "nothing-to-send" };

/**
 * Resolve the amount a send should actually move. A MAX request re-clamps
 * against the fresh balance and costs (downward only) instead of failing the
 * whole send on fee or balance drift; a fixed request is checked, never
 * changed — quietly sending less than the user typed is worse than refusing.
 */
export function resolveSendValue(params: {
  requested: bigint;
  max: boolean;
  balance: bigint;
  costs: SendCosts;
}): SendValueResolution {
  const { requested, max, balance, costs } = params;
  const ceiling = maxSendableStroops(balance, costs);
  let value = requested;
  if (max) {
    value = requested < ceiling ? requested : ceiling;
    if (value <= 0n) return { kind: "nothing-to-send" };
  } else if (value > ceiling) {
    return { kind: "insufficient", missing: value - ceiling };
  }
  if (costs.newAccountMinimum > 0n && value < costs.newAccountMinimum) {
    return { kind: "below-account-minimum", minimum: costs.newAccountMinimum };
  }
  return { kind: "ok", value };
}

export type TokenSendResolution =
  | { kind: "ok"; value: bigint }
  | { kind: "insufficient-token"; missing: bigint }
  | { kind: "insufficient-native"; missing: bigint }
  | { kind: "nothing-to-send" };

/**
 * Issued-asset sends: the amount is asset units, the fee stays XLM-side. A
 * source sends its assets iff its XLM covers the fee above the reserve.
 */
export function resolveTokenSendValue(params: {
  requested: bigint;
  max: boolean;
  tokenBalance: bigint;
  nativeBalance: bigint;
  costs: SendCosts;
}): TokenSendResolution {
  const { requested, max, tokenBalance, nativeBalance, costs } = params;
  const nativeNeeded = costs.reserve + totalSendCost(costs);
  if (nativeBalance < nativeNeeded) {
    return { kind: "insufficient-native", missing: nativeNeeded - nativeBalance };
  }
  let value = requested;
  if (max) {
    value = requested < tokenBalance ? requested : tokenBalance;
    if (value <= 0n) return { kind: "nothing-to-send" };
  } else if (value > tokenBalance) {
    return { kind: "insufficient-token", missing: value - tokenBalance };
  }
  return { kind: "ok", value };
}

/** Raw asset units → display string ("12.5", 7 decimals default on Stellar). */
export function formatTokenUnits(raw: bigint, decimals: number): string {
  if (decimals <= 0) return raw.toString();
  const scale = 10n ** BigInt(decimals);
  const whole = raw / scale;
  const frac = (raw % scale).toString().padStart(decimals, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

export function tokenSendBlockerCopy(
  resolution: TokenSendResolution,
  symbol: string,
  decimals: number,
): string | undefined {
  switch (resolution.kind) {
    case "ok":
      return undefined;
    case "nothing-to-send":
      return `This source holds no ${symbol} to send.`;
    case "insufficient-token":
      return `This source is ${formatTokenUnits(resolution.missing, decimals)} ${symbol} short.`;
    case "insufficient-native":
      return "This source's XLM cannot cover the network fee above its reserve.";
  }
}

/**
 * Does this failure mean "the source cannot afford it"? Horizon says so in
 * result codes, not error classes; string-matching the codes is the API.
 */
export function isInsufficientFundsError(err: unknown): boolean {
  const codes =
    err && typeof err === "object" && "resultCodes" in err
      ? (err as { resultCodes?: { transaction?: string; operations?: string[] } }).resultCodes
      : undefined;
  const all = [codes?.transaction, ...(codes?.operations ?? [])].filter(
    (c): c is string => typeof c === "string",
  );
  if (all.some((c) => /insufficient_balance|op_underfunded|op_low_reserve/.test(c))) return true;
  const message = err instanceof Error ? err.message : String(err ?? "");
  return /insufficient_balance|op_underfunded|op_low_reserve/i.test(message);
}

/**
 * Submit with ONE silent downward re-clamp. A MAX send quoted minutes ago can
 * lose a race with a fee bump or another spend from the same source; retrying
 * once with a freshly clamped amount converts "opaque failure at the last
 * step" into the send the user actually asked for. Non-MAX sends never retry:
 * the user named an exact figure.
 */
export async function sendWithReclamp<T>(opts: {
  max: boolean;
  value: bigint;
  /** Fresh ceiling at retry time (balance re-read). */
  refreshCeiling: () => Promise<bigint>;
  submit: (value: bigint) => Promise<T>;
}): Promise<{ result: T; value: bigint }> {
  try {
    return { result: await opts.submit(opts.value), value: opts.value };
  } catch (err) {
    if (!opts.max || !isInsufficientFundsError(err)) throw err;
    const ceiling = await opts.refreshCeiling();
    if (ceiling <= 0n || ceiling >= opts.value) throw err;
    return { result: await opts.submit(ceiling), value: ceiling };
  }
}
