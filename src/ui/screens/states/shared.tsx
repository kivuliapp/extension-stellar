/**
 * Local helpers for the GlobalStates style guide. Composed here (not promoted to
 * src/ui/components) because only this screen needs them.
 */

import { useRef, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { SectionLabel } from "../../components";

/** A titled pattern section: quiet header + one explanatory line + demos. */
export function Section({
  title,
  caption,
  children,
}: {
  title: string;
  caption: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col">
      <SectionLabel>{title}</SectionLabel>
      <p className="text-body-sm text-content-muted m-0 mb-2 px-1">{caption}</p>
      {children}
    </section>
  );
}

/** Labels one demo inside a section card. */
export function Demo({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-micro uppercase text-content-faint">{label}</span>
      {children}
    </div>
  );
}

/**
 * One-tap copyable code line for dev URLs and query params. Same inline-confirm
 * posture as AddressText: icon flip + live region, no toast for a micro-action.
 */
export function CopyableCode({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard unavailable — text stays selectable */
    }
  };

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={`Copy ${value}`}
      className={
        "flex w-full items-center justify-between gap-2 rounded-sm border border-border-subtle " +
        "bg-surface-sunken px-2.5 py-1.5 text-left transition-colors " +
        "duration-(--motion-fast) ease-standard hover:bg-surface-hover active:bg-surface-pressed"
      }
    >
      <code translate="no" className="text-mono-caption text-content min-w-0 truncate">
        {value}
      </code>
      <span aria-hidden="true" className="shrink-0 inline-flex text-content-faint">
        {copied ? <Check size={13} className="text-success" /> : <Copy size={13} />}
      </span>
      <span aria-live="polite" className="sr-only">
        {copied ? "Copied to clipboard" : ""}
      </span>
    </button>
  );
}
