/**
 * Change passcode (SET-05). Inline validation on blur, a strength readout on
 * the new passcode, and a left-labelled pill submit. Service method names keep
 * "password" for wiring compat; every visible word says passcode.
 */

import { useState, type FormEvent } from "react";
import { Button, PasswordInput, gradePassword, type PasswordGrade } from "../../components";
import { cx } from "../../lib/cx";
import { ServiceError } from "../../services/types";
import { useServices, useSession } from "../../state/provider";
import { errorMessage, PageHeader } from "./shared";

export function PasscodePage({ onBack }: { onBack: () => void }) {
  // null only means the capability fetch failed — treat as all-enabled.
  const passcodeChangeOk = useSession((s) => s.capabilities)?.passwordChange !== false;

  return (
    <div className="h-full flex flex-col">
      <PageHeader title="Change passcode" onBack={onBack} />
      <div className="flex-1 overflow-y-auto px-4 py-3">
        {passcodeChangeOk ? (
          <PasscodeForm onDone={onBack} />
        ) : (
          <p className="text-body-sm text-content-muted m-0">
            Changing your passcode from this device isn't available in this build yet. It arrives
            in a later release.
          </p>
        )}
      </div>
    </div>
  );
}

function PasscodeForm({ onDone }: { onDone: () => void }) {
  const services = useServices();
  const pushToast = useSession((s) => s.pushToast);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [nextBlurred, setNextBlurred] = useState(false);
  const [confirmBlurred, setConfirmBlurred] = useState(false);
  const [currentError, setCurrentError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Inline validation on blur, never error-on-submit.
  const nextError =
    nextBlurred && next.length > 0 && next.length < 8 ? "Use at least 8 characters." : undefined;
  const confirmError =
    confirmBlurred && confirm.length > 0 && confirm !== next
      ? "Passcodes don't match."
      : undefined;
  const confirmHint = confirm.length > 0 && confirm === next ? "Passcodes match" : undefined;
  const canSubmit = current.length > 0 && next.length >= 8 && confirm === next && !busy;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setCurrentError(null);
    setFormError(null);
    try {
      await services.changePassword(current, next);
      pushToast("success", "Passcode updated", "Use your new passcode from the next unlock.");
      onDone();
    } catch (err) {
      if (err instanceof ServiceError && err.code === "invalid-password") {
        setCurrentError("That passcode isn't right.");
      } else {
        setFormError(errorMessage(err));
      }
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <PasswordInput
        label="Current passcode"
        value={current}
        onChange={(e) => {
          setCurrent(e.target.value);
          setCurrentError(null);
        }}
        placeholder="At least 8 characters"
        error={currentError ?? undefined}
        disabled={busy}
      />
      <div className="flex flex-col gap-2">
        <PasswordInput
          label="New passcode"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          onBlur={() => setNextBlurred(true)}
          error={nextError}
          disabled={busy}
        />
        <PasscodeStrength value={next} />
      </div>
      <PasswordInput
        label="Confirm new passcode"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        onBlur={() => setConfirmBlurred(true)}
        error={confirmError}
        hint={confirmHint}
        disabled={busy}
      />
      {formError && (
        <p role="alert" className="text-caption text-danger m-0">
          {formError}
        </p>
      )}
      <Button
        type="submit"
        size="lg"
        full
        loading={busy}
        disabled={!canSubmit}
        className="rounded-full! justify-start! px-6! mt-1"
      >
        Save new passcode
      </Button>
    </form>
  );
}

const STRENGTH_CAPTION: Record<PasswordGrade, string> = {
  0: "Use at least 8 characters.",
  1: "Fair passcode.",
  2: "Good passcode.",
  3: "Strong passcode.",
};

/** SET-05 strength readout: four segments plus a caption underneath. */
function PasscodeStrength({ value }: { value: string }) {
  if (!value) return null;
  const grade = gradePassword(value);
  const bar =
    grade === 0 ? "bg-danger" : grade === 1 ? "bg-warning" : grade === 2 ? "bg-success" : "bg-accent";
  const text =
    grade === 0
      ? "text-danger"
      : grade === 1
        ? "text-warning"
        : grade === 2
          ? "text-success"
          : "text-accent";
  return (
    <div className="flex flex-col gap-1.5" aria-live="polite">
      <div className="flex gap-2" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className={cx(
              "h-1 flex-1 rounded-full transition-colors duration-(--motion-base) ease-standard",
              i <= grade ? bar : "bg-surface-pressed",
            )}
          />
        ))}
      </div>
      <span className={cx("text-caption", text)}>{STRENGTH_CAPTION[grade]}</span>
    </div>
  );
}
