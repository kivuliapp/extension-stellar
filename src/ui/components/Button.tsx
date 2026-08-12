import React, { forwardRef } from "react";
import { cx } from "../lib/cx";
import { Spinner } from "./Spinner";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "soft" | "danger" | "danger-solid";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  full?: boolean;
  iconLeft?: React.ReactNode;
  iconRight?: React.ReactNode;
}

const VARIANT: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-on-accent hover:bg-accent-hover active:bg-accent-pressed shadow-1",
  secondary:
    "bg-surface-overlay text-content border border-border hover:bg-surface-hover active:bg-surface-pressed",
  ghost: "bg-transparent text-content hover:bg-surface-hover active:bg-surface-pressed",
  soft: "bg-accent-soft text-accent hover:bg-accent-soft active:bg-surface-pressed border border-accent-border",
  danger:
    "bg-danger-soft text-danger border border-danger/30 hover:bg-danger-soft active:bg-surface-pressed",
  // Pinned to theme-invariant palette steps (#b5402e / #e9f2ef ≈ 4.9:1): the
  // semantic pair bg-danger-strong + text-content-inverse fails AA in both
  // themes because --danger-strong never flips while --text-inverse does.
  // Swap to a semantic --on-danger token when the token set grows one.
  "danger-solid": "bg-coral-700 text-moonlit-100 hover:opacity-90 active:opacity-80",
};

const SIZE: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-body-sm rounded-sm gap-1.5",
  md: "h-10 px-4 text-body-strong rounded-md gap-2",
  lg: "h-12 px-5 text-body-strong rounded-lg gap-2",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "primary",
    size = "md",
    loading = false,
    full = false,
    iconLeft,
    iconRight,
    className,
    children,
    disabled,
    type = "button",
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        "inline-flex items-center justify-center select-none whitespace-nowrap",
        "transition-colors duration-(--motion-fast) ease-standard",
        "disabled:opacity-45 disabled:pointer-events-none",
        VARIANT[variant],
        SIZE[size],
        full && "w-full",
        className,
      )}
      {...rest}
    >
      {loading ? (
        <Spinner size={size === "sm" ? 14 : 16} />
      ) : (
        iconLeft && <span aria-hidden="true" className="shrink-0 inline-flex">{iconLeft}</span>
      )}
      {children}
      {!loading && iconRight && (
        <span aria-hidden="true" className="shrink-0 inline-flex">{iconRight}</span>
      )}
    </button>
  );
});

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Accessible name — required: icon-only controls are invisible to screen readers without it. */
  label: string;
  size?: ButtonSize;
  variant?: Extract<ButtonVariant, "secondary" | "ghost" | "soft">;
}

const ICON_SIZE: Record<ButtonSize, string> = {
  sm: "h-8 w-8 rounded-sm",
  md: "h-10 w-10 rounded-md",
  lg: "h-12 w-12 rounded-lg",
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, size = "md", variant = "ghost", className, children, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={cx(
        "inline-flex items-center justify-center select-none shrink-0",
        "transition-colors duration-(--motion-fast) ease-standard",
        "disabled:opacity-45 disabled:pointer-events-none",
        VARIANT[variant],
        ICON_SIZE[size],
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
});
