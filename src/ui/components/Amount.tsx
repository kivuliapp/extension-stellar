import { cx } from "../lib/cx";
import { formatFiat, formatUnits } from "../lib/format";

/**
 * Crypto amount with optional fiat sub-line. Always tabular mono; sign coloring
 * only when `signed` — balances stay neutral, activity deltas get color.
 */
export function Amount({
  raw,
  decimals,
  symbol,
  fiatValue,
  currency = "USD",
  signed,
  hidden = false,
  size = "md",
  align = "right",
  className,
}: {
  raw: string;
  decimals: number;
  symbol: string;
  fiatValue?: number | null;
  currency?: string;
  /** "+" | "-" — renders the sign and colors the amount. */
  signed?: "+" | "-";
  /** Privacy blur (hide balances setting). */
  hidden?: boolean;
  size?: "md" | "lg";
  align?: "left" | "right" | "center";
  className?: string;
}) {
  const amount = formatUnits(raw, decimals);
  const fiat = formatFiat(fiatValue, currency);
  const alignCls =
    align === "right" ? "items-end text-right" : align === "center" ? "items-center text-center" : "items-start text-left";

  return (
    <span className={cx("inline-flex flex-col", alignCls, className)}>
      <span
        className={cx(
          size === "lg" ? "text-mono-display" : "text-mono-body",
          signed === "+" ? "text-success" : signed === "-" ? "text-content" : "text-content",
          hidden && "blur-sm select-none",
        )}
        /* role="img" makes the aria-label authoritative — plain spans ignore naming,
           so AT would otherwise read the literal bullet characters when hidden. */
        role="img"
        aria-label={hidden ? "Balance hidden" : `${signed ?? ""}${amount} ${symbol}`}
      >
        {hidden ? "••••••" : `${signed ?? ""}${amount}`}{" "}
        <span className={cx("text-content-muted", size === "lg" ? "text-heading" : "text-mono-caption")}>
          {symbol}
        </span>
      </span>
      {fiat && (
        <span
          aria-hidden={hidden || undefined}
          className={cx("text-mono-caption text-content-faint", hidden && "blur-sm select-none")}
        >
          {hidden ? "•••" : fiat}
        </span>
      )}
    </span>
  );
}
