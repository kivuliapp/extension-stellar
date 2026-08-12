/**
 * Local building blocks for the dApp approval surfaces (Figma DAPP-01…08).
 * Composed here (not in src/ui/components) because only approval screens need them.
 */

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Avatar, Button, StatusDot, type ButtonVariant } from "../../components";
import { cx } from "../../lib/cx";
import { hostFromOrigin, isSuspiciousOrigin } from "../../lib/format";
import type { PendingApproval } from "../../services/types";

export type Pending = "approve" | "reject" | null;

export interface ResolveOpts {
  accountId?: string;
  /** Connect only: which wallet lifetime the user chose for this site. */
  mode?: "persistent" | "ephemeral";
}

/** Contract every request-type component gets from ApprovalScreen. */
export interface RequestScreenProps {
  approval: PendingApproval;
  pending: Pending;
  onResolve: (approve: boolean, opts?: ResolveOpts) => void;
}

/** "https://app.stellarx.com" → "Stellarx" — friendly site name for headings. */
export function siteNameFromOrigin(origin: string): string {
  const host = hostFromOrigin(origin);
  const parts = host.split(".").filter(Boolean);
  const label = parts.length >= 2 ? parts[parts.length - 2] : (parts[0] ?? host);
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : host;
}

/**
 * Origin bar pinned to the top of every approval prompt. Origin is the ONLY
 * identity signal the user gets, so lookalike (punycode) hosts render in the
 * danger tone — and connect prompts for flagged sites never even reach this bar
 * (the phishing interstitial gates them).
 */
export function SiteBar({
  origin,
  layout = "stacked",
}: {
  origin: string;
  /** "stacked" (connect/tx frames) or single-line "row" (sign/switch frames). */
  layout?: "stacked" | "row";
}) {
  const host = hostFromOrigin(origin);
  const suspicious = isSuspiciousOrigin(origin);
  const hostClass = cx(
    "text-body-strong truncate",
    suspicious ? "text-danger" : "text-content",
  );

  if (layout === "row") {
    return (
      <div className="shrink-0 flex items-center gap-2.5 px-4 py-2.5 bg-surface-sunken border-b border-border-subtle">
        <Avatar address={origin} size={20} />
        <span translate="no" className={cx(hostClass, "flex-1 min-w-0")}>
          {host}
        </span>
        <span className="shrink-0 inline-flex items-center gap-1.5">
          <StatusDot variant={suspicious ? "danger" : "success"} label="Connection status" />
          <span className="text-caption text-content-muted">Connected</span>
        </span>
      </div>
    );
  }

  return (
    <div className="shrink-0 flex items-center gap-3 px-4 py-3 bg-surface-sunken border-b border-border-subtle">
      <Avatar address={origin} size={28} />
      <div className="flex-1 min-w-0">
        <p translate="no" className={cx(hostClass, "m-0")}>
          {host}
        </p>
        <span className="inline-flex items-center gap-1.5 mt-0.5">
          <StatusDot variant={suspicious ? "danger" : "success"} label="Connection status" />
          <span className="text-caption text-content-muted">Connected</span>
        </span>
      </div>
    </div>
  );
}

/** Site bar + scrollable request body + pinned action bar. */
export function RequestLayout({
  origin,
  barLayout = "stacked",
  heading,
  children,
  bar,
}: {
  origin: string;
  barLayout?: "stacked" | "row";
  heading: string;
  children: ReactNode;
  bar: ReactNode;
}) {
  return (
    <>
      <SiteBar origin={origin} layout={barLayout} />
      <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-4 pb-4 flex flex-col gap-4">
        <h1 className="text-heading-lg text-content m-0">{heading}</h1>
        {children}
      </div>
      {bar}
    </>
  );
}

/** Pinned bottom bar: Reject is always the calm exit; the primary action varies. */
export function ActionBar({
  primaryLabel,
  primaryVariant = "primary",
  primaryDisabled = false,
  pending,
  onReject,
  onApprove,
}: {
  primaryLabel: string;
  primaryVariant?: ButtonVariant;
  primaryDisabled?: boolean;
  pending: Pending;
  onReject: () => void;
  onApprove: () => void;
}) {
  return (
    <div className="shrink-0 border-t border-border-subtle bg-surface px-4 py-3 flex gap-3">
      <Button
        variant="secondary"
        size="lg"
        className="flex-1 rounded-full!"
        loading={pending === "reject"}
        disabled={pending === "approve"}
        onClick={onReject}
      >
        Reject
      </Button>
      <Button
        variant={primaryVariant}
        size="lg"
        className="flex-1 rounded-full!"
        loading={pending === "approve"}
        disabled={primaryDisabled || pending === "reject"}
        onClick={onApprove}
      >
        {primaryLabel}
      </Button>
    </div>
  );
}

/** Progressive disclosure for raw hex / calldata / typed data ("View raw data ▾"). */
export function Reveal({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className={cx(
          "inline-flex items-center gap-1 text-body-sm text-accent",
          "hover:text-accent-hover rounded-xs transition-colors duration-(--motion-fast) ease-standard",
        )}
      >
        {label}
        <ChevronDown
          size={13}
          aria-hidden="true"
          className={cx(
            "transition-transform duration-(--motion-fast) ease-standard",
            open && "rotate-180",
          )}
        />
      </button>
      <div id={panelId} hidden={!open} className="mt-2">
        {children}
      </div>
    </div>
  );
}

/** Raw-bytes block: mono, wraps, capped height so it never swallows the popup. */
export function MonoBlock({ children }: { children: ReactNode }) {
  return (
    <div
      translate="no"
      className={cx(
        "text-mono-caption text-content-faint bg-surface-raised border border-border-subtle",
        "rounded-md p-3 break-all whitespace-pre-wrap max-h-40 overflow-y-auto",
      )}
    >
      {children}
    </div>
  );
}
