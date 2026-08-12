import React, { forwardRef, useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { cx } from "../lib/cx";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  success?: string;
  prefixNode?: React.ReactNode;
  suffixNode?: React.ReactNode;
  mono?: boolean;
}

/** Text input with label / hint / error / success wiring done once, accessibly. */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, success, prefixNode, suffixNode, mono, className, id, ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const describedBy = error ? `${inputId}-error` : hint || success ? `${inputId}-hint` : undefined;

  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      {label && (
        <label htmlFor={inputId} className="text-caption text-content-muted">
          {label}
        </label>
      )}
      <div
        className={cx(
          "flex items-center gap-2 h-11 px-3 rounded-md bg-surface-overlay border",
          "transition-colors duration-(--motion-fast) ease-standard",
          "focus-within:border-accent-border focus-within:bg-surface-raised",
          error ? "border-danger/50" : success ? "border-success/40" : "border-border",
        )}
      >
        {prefixNode && <span className="shrink-0 text-content-faint inline-flex">{prefixNode}</span>}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cx(
            "flex-1 min-w-0 bg-transparent border-0 outline-none text-content placeholder:text-content-faint",
            mono ? "text-mono-body" : "text-body",
          )}
          {...rest}
        />
        {suffixNode && <span className="shrink-0 inline-flex items-center">{suffixNode}</span>}
      </div>
      {error ? (
        <p id={`${inputId}-error`} role="alert" className="text-caption text-danger m-0">
          {error}
        </p>
      ) : success ? (
        // role="status": async positives (handle available, passcodes match) get
        // announced symmetrically with the role="alert" error path.
        <p id={`${inputId}-hint`} role="status" className="text-caption text-success m-0">
          {success}
        </p>
      ) : hint ? (
        <p id={`${inputId}-hint`} className="text-caption text-content-faint m-0">
          {hint}
        </p>
      ) : null}
    </div>
  );
});

export const TextArea = forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
    label?: string;
    hint?: string;
    error?: string;
    mono?: boolean;
  }
>(function TextArea({ label, hint, error, mono, className, id, ...rest }, ref) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const describedBy = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined;
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      {label && (
        <label htmlFor={inputId} className="text-caption text-content-muted">
          {label}
        </label>
      )}
      <textarea
        ref={ref}
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cx(
          "w-full rounded-md bg-surface-overlay border p-3 outline-none text-content",
          "placeholder:text-content-faint resize-none",
          "transition-colors duration-(--motion-fast) ease-standard",
          "focus:border-accent-border focus:bg-surface-raised",
          mono ? "text-mono-body" : "text-body",
          error ? "border-danger/50" : "border-border",
        )}
        {...rest}
      />
      {error ? (
        <p id={`${inputId}-error`} role="alert" className="text-caption text-danger m-0">
          {error}
        </p>
      ) : hint ? (
        <p id={`${inputId}-hint`} className="text-caption text-content-faint m-0">
          {hint}
        </p>
      ) : null}
    </div>
  );
});

/** Password input with a reveal toggle. Reveal is explicit, never default. */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputProps, "type" | "suffixNode">>(
  function PasswordInput(props, ref) {
    const [visible, setVisible] = useState(false);
    return (
      <Input
        ref={ref}
        type={visible ? "text" : "password"}
        autoComplete="off"
        spellCheck={false}
        suffixNode={
          <button
            type="button"
            aria-label={visible ? "Hide passcode" : "Show passcode"}
            aria-pressed={visible}
            onClick={() => setVisible((v) => !v)}
            className="text-content-faint hover:text-content-muted inline-flex p-1 -m-1 rounded-xs transition-colors duration-(--motion-fast)"
          >
            {visible ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
          </button>
        }
        {...props}
      />
    );
  },
);

export type PasswordGrade = 0 | 1 | 2 | 3;

/** Advisory strength grade — length gates, variety nudges (research: no strength theater). */
export function gradePassword(password: string): PasswordGrade {
  if (password.length < 8) return 0;
  let variety = 0;
  if (/[a-z]/.test(password)) variety++;
  if (/[A-Z]/.test(password)) variety++;
  if (/\d/.test(password)) variety++;
  if (/[^a-zA-Z\d]/.test(password)) variety++;
  if (password.length >= 16 && variety >= 3) return 3;
  if (password.length >= 12 && variety >= 2) return 2;
  return 1;
}

const GRADE_LABEL: Record<PasswordGrade, string> = {
  0: "Too short",
  1: "Fair",
  2: "Good",
  3: "Strong",
};

export function PasswordStrength({ password, className }: { password: string; className?: string }) {
  const grade = gradePassword(password);
  const color =
    grade === 0 ? "bg-danger" : grade === 1 ? "bg-warning" : grade === 2 ? "bg-success" : "bg-accent";
  return (
    <div className={cx("flex items-center gap-2", className)} aria-live="polite">
      <div className="flex gap-1 flex-1" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className={cx(
              "h-1 flex-1 rounded-full transition-colors duration-(--motion-base) ease-standard",
              i <= grade && password ? color : "bg-surface-pressed",
            )}
          />
        ))}
      </div>
      <span className="text-caption text-content-faint min-w-14 text-right">
        {password ? GRADE_LABEL[grade] : ""}
      </span>
    </div>
  );
}
