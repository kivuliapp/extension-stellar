import React from "react";
import { ArrowLeft } from "lucide-react";
import { cx } from "../lib/cx";
import { IconButton } from "./Button";

/**
 * Plain back-titled header for detail screens (Connected sites, Profile,
 * Notifications, asset detail). Flows that need progress chrome roll their own
 * (onboarding's StepDots, send's FlowHeader) — this header carries no dots.
 */
export function StepHeader({
  title,
  onBack,
  trailing,
  className,
}: {
  title: string;
  onBack?: () => void;
  trailing?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex items-center gap-1 px-2 py-2 shrink-0", className)}>
      <span className="w-10 inline-flex">
        {onBack && (
          <IconButton label="Back" size="sm" onClick={onBack}>
            <ArrowLeft size={18} aria-hidden="true" />
          </IconButton>
        )}
      </span>
      <div className="flex-1 flex flex-col items-center gap-1 min-w-0">
        <h1 className="text-body-strong text-content m-0 truncate">{title}</h1>
      </div>
      <span className="w-10 inline-flex justify-end">{trailing}</span>
    </div>
  );
}
