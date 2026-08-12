import React from "react";
import { AlertTriangle, Info, ShieldAlert, CheckCircle2 } from "lucide-react";
import { cx } from "../lib/cx";

export type BannerVariant = "info" | "success" | "warning" | "danger";

const STYLE: Record<BannerVariant, { box: string; icon: React.ReactNode }> = {
  info: {
    box: "bg-info-soft border-info/25 text-content",
    icon: <Info size={16} aria-hidden="true" className="text-info" />,
  },
  success: {
    box: "bg-success-soft border-success/25 text-content",
    icon: <CheckCircle2 size={16} aria-hidden="true" className="text-success" />,
  },
  warning: {
    box: "bg-warning-soft border-warning/25 text-content",
    icon: <AlertTriangle size={16} aria-hidden="true" className="text-warning" />,
  },
  danger: {
    box: "bg-danger-soft border-danger/25 text-content",
    icon: <ShieldAlert size={16} aria-hidden="true" className="text-danger" />,
  },
};

/** Inline callout for contextual warnings, security notices, and status messages. */
export function Banner({
  variant = "info",
  title,
  children,
  action,
  className,
}: {
  variant?: BannerVariant;
  title?: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      role={variant === "danger" || variant === "warning" ? "alert" : "status"}
      className={cx("flex gap-2.5 rounded-md border px-3 py-2.5", STYLE[variant].box, className)}
    >
      <span className="shrink-0 mt-0.5">{STYLE[variant].icon}</span>
      <div className="flex-1 min-w-0">
        {title && <p className="text-body-strong m-0">{title}</p>}
        {children && <div className={cx("text-body-sm text-content-muted", title && "mt-0.5")}>{children}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  );
}
