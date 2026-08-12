import React from "react";
import { cx } from "../lib/cx";

/** Empty/zero-data state: icon in a soft ring, one-line title, short body, one action. */
export function EmptyState({
  icon,
  title,
  body,
  action,
  className,
}: {
  icon: React.ReactNode;
  title: string;
  body?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-col items-center justify-center text-center gap-2 px-6 py-10", className)}>
      <span
        aria-hidden="true"
        className="inline-flex items-center justify-center h-12 w-12 rounded-full bg-accent-soft text-accent mb-1"
      >
        {icon}
      </span>
      <h3 className="text-body-strong text-content m-0">{title}</h3>
      {body && <p className="text-body-sm text-content-muted m-0 max-w-60">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
