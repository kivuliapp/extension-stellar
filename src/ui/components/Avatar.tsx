import { cx } from "../lib/cx";
import { gradientFromAddress } from "../lib/format";

/**
 * Identity avatar: a deterministic gradient derived from the address, so the same
 * wallet always renders the same "face" — a cheap, effective anti-spoof signal.
 */
export function Avatar({
  address,
  size = 32,
  className,
}: {
  address: string;
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cx("inline-block rounded-full shrink-0 border border-border-subtle", className)}
      style={{ width: size, height: size, background: gradientFromAddress(address) }}
    />
  );
}

/** Token icon with graceful fallback to a letter tile (no remote fetches in the UI phase). */
export function TokenIcon({
  symbol,
  size = 32,
  className,
}: {
  symbol: string;
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "inline-flex items-center justify-center rounded-full shrink-0 select-none",
        "bg-surface-overlay border border-border-subtle text-content-muted font-mono font-semibold",
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.38) }}
    >
      {symbol.slice(0, 3).toUpperCase()}
    </span>
  );
}
