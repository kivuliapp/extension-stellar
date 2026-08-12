/** Formatting helpers shared by every screen. Pure functions, bigint-safe. */

/** Raw integer units → human decimal string with grouping. Never floats on the raw value. */
export function formatUnits(
  raw: string,
  decimals: number,
  opts: { maxFraction?: number; compact?: boolean } = {},
): string {
  const { maxFraction = 5 } = opts;
  let negative = false;
  let digits = raw.trim();
  if (digits.startsWith("-")) {
    negative = true;
    digits = digits.slice(1);
  }
  if (!/^\d+$/.test(digits)) return raw;
  const padded = digits.padStart(decimals + 1, "0");
  const whole = padded.slice(0, padded.length - decimals) || "0";
  let fraction = decimals > 0 ? padded.slice(padded.length - decimals) : "";
  fraction = fraction.slice(0, maxFraction).replace(/0+$/, "");
  const wholeGrouped = BigInt(whole).toLocaleString("en-US");
  const out = fraction ? `${wholeGrouped}.${fraction}` : wholeGrouped;
  if (out === "0" && digits !== "0" && /[1-9]/.test(digits)) return negative ? ">-0.00001" : "<0.00001";
  return negative ? `-${out}` : out;
}

/**
 * Raw integer units → the exact decimal string, no grouping and no rounding.
 *
 * formatUnits is for reading; this is for anything that round-trips back through
 * parseUnits. Its 5-digit truncation and "<0.00001" sentinel are fine in a
 * balance row and catastrophic in a spending cap, where the parsed-back value
 * becomes the allowance actually signed.
 */
export function formatExactUnits(raw: string, decimals: number): string {
  let digits = raw.trim();
  const negative = digits.startsWith("-");
  if (negative) digits = digits.slice(1);
  if (!/^\d+$/.test(digits)) return raw;
  if (decimals <= 0) return `${negative ? "-" : ""}${BigInt(digits).toString()}`;
  const padded = digits.padStart(decimals + 1, "0");
  const whole = padded.slice(0, padded.length - decimals);
  const fraction = padded.slice(padded.length - decimals).replace(/0+$/, "");
  const value = fraction ? `${BigInt(whole)}.${fraction}` : BigInt(whole).toString();
  return negative ? `-${value}` : value;
}

/** Human decimal input → raw integer units string. Throws on malformed input. */
export function parseUnits(input: string, decimals: number): string {
  const trimmed = input.trim();
  if (!/^\d*\.?\d*$/.test(trimmed) || trimmed === "" || trimmed === ".")
    throw new Error("Enter a valid amount.");
  const [whole = "0", fraction = ""] = trimmed.split(".");
  if (fraction.length > decimals) throw new Error(`Max ${decimals} decimal places.`);
  return (
    BigInt(whole || "0") * 10n ** BigInt(decimals) +
    BigInt(fraction.padEnd(decimals, "0") || "0")
  ).toString();
}

/**
 * Stroop string → XLM for fee-scale display, bigint fixed-point end to end.
 *
 * The old path went through Number and toPrecision, which renders tiny values
 * in exponential notation. Full precision comes straight off the stroop string,
 * trimmed (never rounded) to two significant fraction digits; a nonzero amount
 * below 0.0000001 XLM (one stroop) floors to the sentinel "<0.0000001". Zero
 * and junk read as null so callers can skip the row instead of printing a lie.
 */
export function formatFeeXlm(feeStroops: string | undefined): string | null {
  if (!feeStroops) return null;
  const digits = feeStroops.trim();
  if (!/^\d+$/.test(digits)) return null;
  const stroops = BigInt(digits);
  if (stroops === 0n) return null;
  if (stroops < 1n) return "<0.0000001";
  const padded = stroops.toString().padStart(8, "0");
  const whole = BigInt(padded.slice(0, -7)).toString();
  const fraction = padded.slice(-7);
  const firstSignificant = fraction.search(/[1-9]/);
  if (firstSignificant === -1) return whole;
  const kept = fraction.slice(0, firstSignificant + 2).replace(/0+$/, "");
  return kept ? `${whole}.${kept}` : whole;
}

const CURRENCY_SYMBOLS: Record<string, string> = { USD: "$", EUR: "€", GBP: "£" };

export function formatFiat(value: number | null | undefined, currency = "USD"): string | null {
  if (value == null || Number.isNaN(value)) return null;
  const symbol = CURRENCY_SYMBOLS[currency] ?? "$";
  if (value !== 0 && Math.abs(value) < 0.01) return `<${symbol}0.01`;
  return `${symbol}${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function truncateMiddle(value: string, head = 6, tail = 4): string {
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function formatRelativeTime(timestamp: number, now = Date.now()): string {
  const diff = Math.max(0, now - timestamp);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** "https://app.stellarx.com" → "app.stellarx.com". Never throws on junk. */
export function hostFromOrigin(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}

/** Punycode / lookalike origins get flagged across every trust surface. */
export function isSuspiciousOrigin(origin: string): boolean {
  return hostFromOrigin(origin).split(".").some((label) => label.startsWith("xn--"));
}

/** Deterministic avatar gradient from an address — same address, same identity color. */
export function gradientFromAddress(address: string): string {
  let h1 = 0;
  let h2 = 0;
  for (let i = 0; i < address.length; i++) {
    const c = address.charCodeAt(i);
    if (i % 2 === 0) h1 = (h1 * 31 + c) % 360;
    else h2 = (h2 * 37 + c) % 360;
  }
  return `linear-gradient(135deg, hsl(${h1} 65% 45%), hsl(${(h2 + 40) % 360} 70% 30%))`;
}
