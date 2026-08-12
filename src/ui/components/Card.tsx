import React from "react";
import { cx } from "../lib/cx";

/** Elevation-1 container: raised surface, quiet border. The workhorse of every screen. */
export function Card({
  className,
  interactive = false,
  children,
  ...rest
}: React.HTMLAttributes<HTMLDivElement> & { interactive?: boolean }) {
  return (
    <div
      className={cx(
        "bg-surface-raised border border-border-subtle rounded-lg shadow-1",
        interactive &&
          "transition-colors duration-(--motion-fast) ease-standard hover:bg-surface-hover cursor-pointer",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function Divider({ className }: { className?: string }) {
  return <hr className={cx("border-0 border-t border-border-subtle m-0", className)} />;
}

/** Section label — the quiet all-caps row header used across lists and settings. */
export function SectionLabel({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cx("text-micro uppercase text-content-faint px-1 pb-1.5 pt-3", className)}>
      {children}
    </div>
  );
}
