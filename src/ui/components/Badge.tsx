import React from "react";
import { cx } from "../lib/cx";

export type BadgeVariant =
  | "neutral"
  | "accent"
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "flare";

const VARIANT: Record<BadgeVariant, string> = {
  neutral: "bg-surface-overlay text-content-muted border border-border-subtle",
  accent: "bg-accent-soft text-accent border border-accent-border",
  success: "bg-success-soft text-success border border-success/25",
  warning: "bg-warning-soft text-warning border border-warning/25",
  danger: "bg-danger-soft text-danger border border-danger/25",
  info: "bg-info-soft text-info border border-info/25",
  flare: "bg-flare-soft text-flare border border-flare/25",
};

export function Badge({
  variant = "neutral",
  className,
  children,
  ...rest
}: React.HTMLAttributes<HTMLSpanElement> & { variant?: BadgeVariant }) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption whitespace-nowrap",
        VARIANT[variant],
        className,
      )}
      {...rest}
    >
      {children}
    </span>
  );
}

/** Small colored status dot with an accessible name. */
export function StatusDot({
  variant = "success",
  label,
  className,
}: {
  variant?: Extract<BadgeVariant, "success" | "warning" | "danger" | "neutral">;
  label: string;
  className?: string;
}) {
  const color =
    variant === "success"
      ? "bg-success"
      : variant === "warning"
        ? "bg-warning"
        : variant === "danger"
          ? "bg-danger"
          : "bg-content-faint";
  return (
    <span className={cx("inline-flex items-center", className)} role="img" aria-label={label} title={label}>
      <span aria-hidden="true" className={cx("h-2 w-2 rounded-full", color)} />
    </span>
  );
}
