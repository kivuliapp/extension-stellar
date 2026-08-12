import React, { useRef } from "react";
import { cx } from "../lib/cx";

export interface TabItem {
  id: string;
  label: React.ReactNode;
  /** Small count/badge rendered after the label (e.g. inbox unswept count). */
  badge?: React.ReactNode;
}

function useRovingTabs(ids: string[], active: string, onChange: (id: string) => void) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const onKeyDown = (e: React.KeyboardEvent) => {
    const idx = ids.indexOf(active);
    let next: number | null = null;
    if (e.key === "ArrowRight") next = (idx + 1) % ids.length;
    if (e.key === "ArrowLeft") next = (idx - 1 + ids.length) % ids.length;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = ids.length - 1;
    if (next != null) {
      e.preventDefault();
      onChange(ids[next]);
      refs.current[ids[next]]?.focus();
    }
  };
  return { refs, onKeyDown };
}

/** Underline tabs — top-level content switching (Tokens / Activity / Inbox). */
export function Tabs({
  items,
  active,
  onChange,
  className,
}: {
  items: TabItem[];
  active: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  const { refs, onKeyDown } = useRovingTabs(items.map((i) => i.id), active, onChange);
  return (
    <div role="tablist" className={cx("flex border-b border-border-subtle", className)} onKeyDown={onKeyDown}>
      {items.map((item) => {
        const isActive = item.id === active;
        return (
          <button
            key={item.id}
            ref={(el) => {
              refs.current[item.id] = el;
            }}
            role="tab"
            type="button"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onChange(item.id)}
            className={cx(
              "flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 -mb-px",
              "text-body-strong border-b-2 transition-colors duration-(--motion-fast) ease-standard",
              isActive
                ? "text-content border-accent"
                : "text-content-faint border-transparent hover:text-content-muted",
            )}
          >
            {item.label}
            {item.badge}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Segmented control — small in-place option switching (fee tiers, chain filter).
 * These are value pickers with no tabpanel, so ARIA-wise they are a radiogroup,
 * not tabs (the underline Tabs above are the real tablist).
 */
export function SegmentedControl({
  items,
  active,
  onChange,
  className,
  label,
}: {
  items: TabItem[];
  active: string;
  onChange: (id: string) => void;
  className?: string;
  label?: string;
}) {
  const { refs, onKeyDown } = useRovingTabs(items.map((i) => i.id), active, onChange);
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cx("flex gap-1 p-1 rounded-md bg-surface-sunken border border-border-subtle", className)}
    >
      {items.map((item) => {
        const isActive = item.id === active;
        return (
          <button
            key={item.id}
            ref={(el) => {
              refs.current[item.id] = el;
            }}
            role="radio"
            type="button"
            aria-checked={isActive}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onChange(item.id)}
            className={cx(
              "flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-2 rounded-sm text-body-sm",
              "transition-colors duration-(--motion-fast) ease-standard whitespace-nowrap",
              isActive
                ? "bg-surface-overlay text-content shadow-1 border border-border-subtle"
                : "text-content-faint hover:text-content-muted",
            )}
          >
            {item.label}
            {item.badge}
          </button>
        );
      })}
    </div>
  );
}
