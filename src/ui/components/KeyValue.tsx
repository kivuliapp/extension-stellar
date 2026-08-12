import React from "react";
import { cx } from "../lib/cx";

export interface KeyValueItem {
  label: React.ReactNode;
  value: React.ReactNode;
  /** Emphasized row (e.g. total) — heavier text + separated by a divider. */
  emphasis?: boolean;
}

/** Definition list for fee breakdowns, review summaries, and detail panes. */
export function KeyValueList({ items, className }: { items: KeyValueItem[]; className?: string }) {
  return (
    <dl className={cx("m-0 flex flex-col", className)}>
      {items.map((item, i) => (
        <div
          key={i}
          className={cx(
            "flex items-start justify-between gap-3 py-2",
            item.emphasis && "border-t border-border-subtle mt-1 pt-3",
          )}
        >
          <dt
            className={cx(
              "m-0 shrink-0",
              item.emphasis ? "text-body-strong text-content" : "text-body-sm text-content-muted",
            )}
          >
            {item.label}
          </dt>
          <dd
            className={cx(
              "m-0 text-right min-w-0 break-words",
              item.emphasis ? "text-body-strong text-content" : "text-body-sm text-content",
            )}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
