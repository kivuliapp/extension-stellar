import React, { useId } from "react";
import { Check } from "lucide-react";
import { cx } from "../lib/cx";

/** Switch — settings-style boolean control. */
export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled,
  className,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cx("flex items-center justify-between gap-3", className)}>
      <label htmlFor={id} className={cx("flex-1 cursor-pointer", disabled && "opacity-45")}>
        <span className="text-body text-content block">{label}</span>
        {description && <span className="text-caption text-content-faint block mt-0.5">{description}</span>}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          "relative inline-flex h-6 w-10.5 shrink-0 items-center rounded-full border",
          "transition-colors duration-(--motion-fast) ease-standard",
          "disabled:opacity-45 disabled:pointer-events-none",
          checked ? "bg-accent border-accent" : "bg-surface-pressed border-border",
        )}
      >
        <span
          aria-hidden="true"
          className={cx(
            "inline-block h-4.5 w-4.5 rounded-full shadow-1",
            checked ? "bg-on-accent" : "bg-content",
            "transition-transform duration-(--motion-fast) ease-standard",
            checked ? "translate-x-5" : "translate-x-0.5",
          )}
        />
      </button>
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
  disabled,
  className,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: React.ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <label
      className={cx(
        "flex items-start gap-2.5 cursor-pointer select-none",
        disabled && "opacity-45 pointer-events-none",
        className,
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only peer"
      />
      <span
        aria-hidden="true"
        className={cx(
          "mt-0.5 inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-xs border",
          "transition-colors duration-(--motion-fast) ease-standard",
          "peer-focus-visible:outline-2 peer-focus-visible:outline-focus peer-focus-visible:outline-offset-2",
          checked ? "bg-accent border-accent text-on-accent" : "bg-surface-overlay border-border-strong",
        )}
      >
        {checked && <Check size={12} strokeWidth={3} />}
      </span>
      <span className="text-body-sm text-content">{label}</span>
    </label>
  );
}
