/**
 * ONB-04 Create a passcode — the device passcode that activates Kivuli locally.
 * Forgetting it is honestly framed as "just sign in again": the account, not a
 * phrase, is the recovery path. Requirements are advisory beyond the 8-char gate.
 */

import { useState, type FormEvent } from "react";
import { Check } from "lucide-react";
import { Button, PasswordInput, PasswordStrength } from "../../components";
import { cx } from "../../lib/cx";
import { OnbHeading, OnbScreen } from "./chrome";
import { errorMessage } from "./lib";

const REQUIREMENTS: { label: string; met: (p: string) => boolean }[] = [
  { label: "At least 8 characters", met: (p) => p.length >= 8 },
  { label: "Upper and lower case", met: (p) => /[a-z]/.test(p) && /[A-Z]/.test(p) },
  { label: "At least one number or symbol", met: (p) => /[0-9]/.test(p) || /[^a-zA-Z0-9]/.test(p) },
];

export function PasscodeStep({
  onSubmit,
  subtitle = "It unlocks Kivuli on this device. If you ever forget it, just sign in again.",
  step = 4,
  total,
}: {
  onSubmit: (passcode: string) => Promise<void>;
  /** The forgot-passcode framing differs per model — local flows pass their own. */
  subtitle?: string;
  step?: number;
  total?: number;
}) {
  const [passcode, setPasscode] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const matches = confirm.length > 0 && confirm === passcode;
  // Only flag the confirm field once it diverges — a partial prefix is not a mismatch.
  const diverged = confirm.length > 0 && !passcode.startsWith(confirm);
  const ready = passcode.length >= 8 && matches;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(passcode);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <OnbScreen step={step} total={total}>
      <OnbHeading title="Create a passcode" subtitle={subtitle} />
      <form onSubmit={submit} className="w-full flex flex-col items-center gap-5" noValidate>
        <div className="w-full flex flex-col gap-1.5">
          <PasswordInput
            label="Passcode"
            placeholder="At least 8 characters"
            autoFocus
            value={passcode}
            onChange={(e) => {
              setPasscode(e.target.value);
              setError(null);
            }}
            error={error ?? undefined}
            disabled={busy}
          />
          <PasswordStrength password={passcode} />
        </div>
        <PasswordInput
          label="Confirm passcode"
          placeholder="Repeat your passcode"
          className="w-full"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          success={matches ? "Passcodes match" : undefined}
          error={diverged ? "Passcodes don't match." : undefined}
          disabled={busy}
        />
        {/* Met state is triple-coded (check shape + color + hidden text) so it never
            rests on color alone, and aria-live announces flips as the user types. */}
        <ul aria-live="polite" className="w-full flex flex-col gap-2 m-0 p-0 list-none">
          {REQUIREMENTS.map(({ label, met }) => {
            const ok = met(passcode);
            return (
              <li key={label} className="flex items-center gap-2.5">
                <span aria-hidden="true" className="w-3.5 flex items-center justify-center shrink-0">
                  {ok ? (
                    <Check size={14} className="text-accent" />
                  ) : (
                    <span className="h-1.5 w-1.5 rounded-full bg-border-strong" />
                  )}
                </span>
                <span className={cx("text-caption", ok ? "text-content" : "text-content-faint")}>
                  {label}
                  <span className="sr-only">{ok ? ", met" : ", not met"}</span>
                </span>
              </li>
            );
          })}
        </ul>
        <Button type="submit" loading={busy} disabled={!ready}>
          Continue
        </Button>
      </form>
    </OnbScreen>
  );
}
