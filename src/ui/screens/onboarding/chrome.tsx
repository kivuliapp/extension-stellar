/**
 * Layout chrome shared by the onboarding (login) steps. Local to this directory on
 * purpose: the Figma onboarding frames are full-tab pages whose content is a single
 * centered column (~380px) — the same column also has to survive the 360px popup.
 */

import { useEffect, useRef, type ReactNode } from "react";
import { cx } from "../../lib/cx";

/**
 * Step progress dots (sign-in 1 · code 2 · handle 3 · passcode 4): completed dots
 * dim accent, the current step an elongated accent pill, upcoming steps quiet.
 */
export function StepDots({
  step,
  total = 4,
  className,
}: {
  /** 1-based current step. */
  step: number;
  total?: number;
  className?: string;
}) {
  return (
    <div
      className={cx("flex items-center gap-1.5", className)}
      role="progressbar"
      aria-valuenow={step}
      aria-valuemin={1}
      aria-valuemax={total}
      aria-label={`Step ${step} of ${total}`}
    >
      {Array.from({ length: total }, (_, i) => {
        const n = i + 1;
        return (
          <span
            key={n}
            aria-hidden="true"
            className={cx(
              "h-1.5 rounded-full transition-all duration-(--motion-base) ease-standard",
              n === step ? "w-5 bg-accent" : n < step ? "w-1.5 bg-accent/60" : "w-1.5 bg-border-strong",
            )}
          />
        );
      })}
    </div>
  );
}

/** Scrollable full-height screen with a vertically centered ~380px column. */
export function OnbScreen({
  step,
  total,
  children,
}: {
  step?: number;
  /** Dots total; defaults to the login flow's 4. The local flow passes its own. */
  total?: number;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  // Each flow step mounts its own OnbScreen, so a step change is a mount. Steps
  // without an autofocused field would otherwise drop focus to <body> with no
  // screen-reader announcement (same pattern as Send's stage container). Fields
  // set autoFocus during commit — before this effect — so we never steal focus.
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const active = document.activeElement;
    if (!active || active === document.body || !node.contains(active)) node.focus();
  }, []);

  return (
    <div ref={ref} tabIndex={-1} className="h-full overflow-y-auto outline-none">
      <div className="min-h-full flex flex-col items-center justify-center px-6 py-10">
        <div className="w-full max-w-96 flex flex-col items-center gap-6">
          {step != null && <StepDots step={step} total={total} />}
          {children}
        </div>
      </div>
    </div>
  );
}

/** Centered heading + optional muted subtitle, matching the frame type ramp. */
export function OnbHeading({
  title,
  subtitle,
  display = false,
}: {
  title: string;
  subtitle?: ReactNode;
  /** Larger brand-moment size (Welcome, Success). */
  display?: boolean;
}) {
  return (
    <div className="flex flex-col items-center gap-2.5 text-center">
      <h1 className={cx("text-content m-0", display ? "text-display" : "text-heading-lg")}>
        {title}
      </h1>
      {subtitle && <p className="text-body-sm text-content-muted m-0 max-w-72">{subtitle}</p>}
    </div>
  );
}

/** Quiet inline text button (the accent "Cancel" / "Forgot passcode?" links). */
export function TextLinkButton({
  onClick,
  disabled,
  children,
  className,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cx(
        "text-body text-accent hover:text-accent-hover transition-colors duration-(--motion-fast)",
        "disabled:opacity-45 disabled:pointer-events-none",
        className,
      )}
    >
      {children}
    </button>
  );
}
