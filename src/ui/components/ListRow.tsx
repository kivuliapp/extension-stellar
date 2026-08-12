import React from "react";
import { ChevronRight } from "lucide-react";
import { cx } from "../lib/cx";

export interface ListRowProps {
  leading?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  trailing?: React.ReactNode;
  /** Renders a chevron and button semantics. */
  onPress?: () => void;
  disabled?: boolean;
  selected?: boolean;
  className?: string;
  "aria-label"?: string;
}

/** The universal list row: assets, activity, accounts, settings entries. */
export function ListRow({
  leading,
  title,
  subtitle,
  trailing,
  onPress,
  disabled,
  selected,
  className,
  "aria-label": ariaLabel,
}: ListRowProps) {
  const content = (
    <>
      {leading && <span className="shrink-0 inline-flex items-center">{leading}</span>}
      <span className="flex-1 min-w-0 text-left">
        <span className="text-body-strong text-content block truncate">{title}</span>
        {subtitle && (
          <span className="text-caption text-content-muted block truncate mt-0.5">{subtitle}</span>
        )}
      </span>
      {trailing && <span className="shrink-0 inline-flex items-center text-right">{trailing}</span>}
      {onPress && (
        <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-content-faint -mr-1" />
      )}
    </>
  );

  const base = cx(
    "flex items-center gap-3 w-full px-3 py-2.5 rounded-md",
    selected && "bg-accent-soft",
    className,
  );

  if (onPress) {
    return (
      <button
        type="button"
        onClick={onPress}
        disabled={disabled}
        aria-label={ariaLabel}
        className={cx(
          base,
          "transition-colors duration-(--motion-fast) ease-standard",
          "hover:bg-surface-hover active:bg-surface-pressed",
          "disabled:opacity-45 disabled:pointer-events-none",
        )}
      >
        {content}
      </button>
    );
  }
  return <div className={base}>{content}</div>;
}
