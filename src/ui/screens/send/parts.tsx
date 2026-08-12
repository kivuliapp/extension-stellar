/**
 * Locally composed pieces for the send flow. FlowHeader exists because the Figma
 * send frames use two header shapes StepHeader doesn't cover (left title + close,
 * centered title without progress dots); FeeRow is the quiet one-line fee the
 * design repeats on the amount and review screens.
 */

import { type ReactNode } from "react";
import { ArrowLeft, X } from "lucide-react";
import { Button, IconButton, Skeleton } from "../../components";
import { cx } from "../../lib/cx";
import { formatUnits } from "../../lib/format";
import type { ChainKey, SendQuote } from "../../services/types";
import { nativeDecimalsOf, nativeSymbolOf, trimFiat, type Load } from "./flow";

/** Send-flow header: left-aligned title + close (SEND-01) or back + centered title. */
export function FlowHeader({
  title,
  align = "center",
  onBack,
  onClose,
}: {
  title: string;
  align?: "left" | "center";
  onBack?: () => void;
  onClose?: () => void;
}) {
  return (
    <div className="flex items-center gap-1 px-2 py-2 shrink-0">
      {onBack ? (
        <IconButton label="Back" size="sm" onClick={onBack}>
          <ArrowLeft size={18} aria-hidden="true" />
        </IconButton>
      ) : (
        align === "center" && <span className="w-8 shrink-0" />
      )}
      <h1
        className={cx(
          "flex-1 min-w-0 text-heading text-content m-0 truncate",
          align === "center" ? "text-center" : "text-left pl-2",
        )}
      >
        {title}
      </h1>
      {onClose ? (
        <IconButton label="Close" size="sm" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </IconButton>
      ) : (
        <span className="w-8 shrink-0" />
      )}
    </div>
  );
}

/** Scrollable step body — every step shares the same rhythm. */
export function StepBody({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx("flex-1 min-h-0 overflow-y-auto px-4 pt-2 pb-4 flex flex-col gap-3", className)}>
      {children}
    </div>
  );
}

/** Pinned action area under the scrolling step body (borderless — the design is flat). */
export function StepFooter({ children }: { children: ReactNode }) {
  return <div className="shrink-0 bg-surface px-4 pb-4 pt-2 flex flex-col gap-2">{children}</div>;
}

/**
 * Quiet fee line: "Fee  [Network · ~5s]  ~0.00001 XLM · $0.01". No editor, no
 * tiers on screen — the fee is whatever the network quotes.
 */
export function FeeRow({
  quote,
  chain,
  currency,
  onRetry,
  className,
}: {
  quote: Load<SendQuote>;
  chain: ChainKey;
  currency: string;
  onRetry: () => void;
  className?: string;
}) {
  const decimals = nativeDecimalsOf(chain);
  const symbol = nativeSymbolOf(chain);
  const fee =
    quote.status === "ready"
      ? (quote.data.fees.find((f) => f.tier === "normal") ?? quote.data.fees[0]) ?? null
      : null;

  return (
    <div className={cx("flex items-center gap-2 min-h-6", className)}>
      <span className="text-body text-content-muted shrink-0">Fee</span>
      {quote.status === "loading" && (
        <span role="status" aria-label="Fetching fee" className="flex-1 flex justify-end">
          <Skeleton className="h-4 w-28" />
        </span>
      )}
      {quote.status === "error" && (
        <span className="flex-1 flex items-center justify-end gap-2">
          <span className="text-caption text-content-faint">Couldn’t estimate the fee.</span>
          <Button size="sm" variant="ghost" onClick={onRetry}>
            Retry
          </Button>
        </span>
      )}
      {quote.status === "ready" && !fee && (
        // A quote with no fee options (a blocked send) — never a silent blank line.
        <span className="flex-1 text-right text-caption text-content-faint">Not available</span>
      )}
      {fee && (
        <>
          {chain === "stellar" && (
            <span className="inline-flex shrink-0 items-center rounded-full bg-value-soft px-2 py-0.5 text-caption text-value">
              Network · ~{fee.etaSeconds}s
            </span>
          )}
          <span
            className={cx(
              "flex-1 text-right text-mono-body truncate",
              chain === "stellar" ? "text-value" : "text-content-muted",
            )}
            translate="no"
          >
            ~{formatUnits(fee.fee, decimals, { maxFraction: 6 })} {symbol}
            {trimFiat(fee.fiatValue, currency) ? ` · ${trimFiat(fee.fiatValue, currency)}` : ""}
          </span>
        </>
      )}
    </div>
  );
}

/** The concentric-ring "sent" emblem over its little ground line (SEND-09). */
export function SentMark() {
  return (
    <span aria-hidden="true" className="flex flex-col items-center gap-4">
      <span className="relative inline-flex h-20 w-20 items-center justify-center rounded-full bg-surface-raised border border-border animate-scale-in">
        <span className="absolute h-12 w-12 rounded-full border-2 border-value" />
        <span className="absolute h-9 w-9 rounded-full border-2 border-content" />
      </span>
      <span className="h-px w-10 bg-border-strong" />
    </span>
  );
}
