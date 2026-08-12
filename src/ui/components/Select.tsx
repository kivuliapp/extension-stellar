import React, { forwardRef, useId } from "react";
import { ChevronDown } from "lucide-react";
import { cx } from "../lib/cx";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

/** Styled native select — keyboard/AT behavior for free, brand chrome on top. */
export const Select = forwardRef<
  HTMLSelectElement,
  Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "children"> & {
    label?: string;
    options: SelectOption[];
    hint?: string;
  }
>(function Select({ label, options, hint, className, id, ...rest }, ref) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      {label && (
        <label htmlFor={selectId} className="text-caption text-content-muted">
          {label}
        </label>
      )}
      <div className="relative">
        <select
          ref={ref}
          id={selectId}
          className={cx(
            "w-full h-11 appearance-none rounded-md bg-surface-overlay border border-border",
            "pl-3 pr-9 text-body text-content outline-none cursor-pointer",
            "transition-colors duration-(--motion-fast) ease-standard",
            "focus:border-accent-border disabled:opacity-45",
          )}
          {...rest}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-content-faint"
        />
      </div>
      {hint && <p className="text-caption text-content-faint m-0">{hint}</p>}
    </div>
  );
});
