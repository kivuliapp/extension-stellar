import { useEffect, useRef, useState } from "react";
import { Check, Copy, X } from "lucide-react";
import { cx } from "../lib/cx";
import { truncateMiddle } from "../lib/format";

/**
 * Monospace address with middle truncation and one-tap copy. The copied state
 * confirms inline (icon + live region) — no toast needed for this micro-action.
 */
export function AddressText({
  value,
  head = 6,
  tail = 4,
  copyable = true,
  className,
}: {
  value: string;
  head?: number;
  tail?: number;
  copyable?: boolean;
  className?: string;
}) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyState("copied");
    } catch {
      // Clipboard blocked — the text is middle-truncated, so failing silently
      // would leave no way to get the full value. Say so.
      setCopyState("failed");
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopyState("idle"), 1600);
  };

  const display = truncateMiddle(value, head, tail);

  if (!copyable) {
    return (
      <span className={cx("text-mono-body text-content-muted", className)} title={value}>
        {display}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={copy}
      title={value}
      aria-label={`Copy address ${value}`}
      className={cx(
        "inline-flex items-center gap-1.5 text-mono-body text-content-muted",
        "hover:text-content rounded-xs px-1 -mx-1 transition-colors duration-(--motion-fast) ease-standard",
        className,
      )}
    >
      <span translate="no">{display}</span>
      <span aria-hidden="true" className="inline-flex text-content-faint">
        {copyState === "copied" ? (
          <Check size={13} className="text-success" />
        ) : copyState === "failed" ? (
          <X size={13} className="text-danger" />
        ) : (
          <Copy size={13} />
        )}
      </span>
      <span aria-live="polite" className="sr-only">
        {copyState === "copied" ? "Copied to clipboard" : copyState === "failed" ? "Couldn't copy" : ""}
      </span>
    </button>
  );
}
