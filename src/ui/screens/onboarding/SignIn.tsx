/**
 * ONB-03 Sign in (email + Google/Apple/passkey) · ONB-05 Enter the code (with the
 * incorrect-code state) · ONB-07 Finish in browser (provider tab hand-off).
 *
 * Steps are presentational: every service call arrives as an async callback from
 * the flow; a thrown error renders inline with the service's message verbatim.
 */

import { useEffect, useState, type FormEvent } from "react";
import { Button, Input, Spinner } from "../../components";
import type { SignInProvider } from "../../services/types";
import { OnbHeading, OnbScreen, TextLinkButton } from "./chrome";
import { PROVIDER_LABEL, errorMessage, formatCountdown, groupCode } from "./lib";

// --- ONB-03 Sign in --------------------------------------------------------------------

export function SignInStep({
  initialEmail,
  providerError,
  onEmail,
  onProvider,
}: {
  initialEmail: string;
  /** Failure carried back from an aborted provider round-trip. */
  providerError: string | null;
  onEmail: (email: string) => Promise<void>;
  onProvider: (p: SignInProvider) => void;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (email.trim().length === 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onEmail(email.trim());
      // On success the flow advances and unmounts this step.
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <OnbScreen step={1}>
      <OnbHeading
        title="Sign in to Kivuli"
        subtitle="One account everywhere you use Kivuli. Nothing to write down, just sign in."
      />
      <div className="w-full flex flex-col items-center gap-5">
        <form onSubmit={submit} className="w-full flex flex-col gap-4" noValidate>
          <Input
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            spellCheck={false}
            placeholder="you@example.com"
            autoFocus
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setError(null);
            }}
            error={error ?? undefined}
            hint={error ? undefined : "We'll email you a six-digit code."}
            disabled={busy}
          />
          <Button type="submit" full size="lg" loading={busy} disabled={email.trim().length === 0}>
            Continue with email
          </Button>
        </form>
        <span className="text-caption text-content-faint">or</span>
        <div className="w-full flex flex-col gap-3">
          <Button full size="lg" variant="secondary" disabled={busy} onClick={() => onProvider("google")}>
            Continue with Google
          </Button>
          <Button full size="lg" variant="secondary" disabled={busy} onClick={() => onProvider("apple")}>
            Continue with Apple
          </Button>
          <Button full size="lg" variant="secondary" disabled={busy} onClick={() => onProvider("passkey")}>
            Use a passkey
          </Button>
        </div>
        {providerError && (
          <p role="alert" className="text-caption text-danger text-center m-0">
            {providerError}
          </p>
        )}
      </div>
    </OnbScreen>
  );
}

// --- ONB-05 Enter the code -------------------------------------------------------------

const RESEND_SECONDS = 60;

export function EnterCodeStep({
  email,
  onVerify,
  onResend,
  onChangeEmail,
}: {
  email: string;
  onVerify: (code: string) => Promise<void>;
  onResend: () => Promise<void>;
  /** Back to the sign-in step (typed email preserved) — the escape hatch for a typo'd address. */
  onChangeEmail: () => void;
}) {
  const [digits, setDigits] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(RESEND_SECONDS);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (digits.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onVerify(digits);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setResending(true);
    setError(null);
    try {
      await onResend();
      setResendIn(RESEND_SECONDS);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setResending(false);
    }
  };

  return (
    <OnbScreen step={2}>
      <OnbHeading
        title="Enter the code"
        subtitle={`We sent a six-digit code to ${email}. It expires in 10 minutes.`}
      />
      <form onSubmit={submit} className="w-full flex flex-col items-center gap-5" noValidate>
        <div className="w-full flex flex-col gap-1.5">
          <Input
            label="Code"
            inputMode="numeric"
            autoComplete="one-time-code"
            spellCheck={false}
            placeholder="6-digit code"
            autoFocus
            value={groupCode(digits)}
            onChange={(e) => {
              setDigits(e.target.value.replace(/\D/g, "").slice(0, 6));
              setError(null);
            }}
            error={error ?? undefined}
            disabled={busy}
          />
          {!error &&
            (resendIn > 0 ? (
              <p className="text-caption text-content-faint m-0">
                Didn't get it? Resend in {formatCountdown(resendIn)}
              </p>
            ) : (
              <p className="text-caption text-content-faint m-0">
                Didn't get it?{" "}
                <button
                  type="button"
                  onClick={() => void resend()}
                  disabled={resending || busy}
                  className="text-accent hover:text-accent-hover transition-colors duration-(--motion-fast) disabled:opacity-45"
                >
                  Resend code
                </button>
              </p>
            ))}
        </div>
        <Button type="submit" loading={busy} disabled={digits.length !== 6}>
          Continue
        </Button>
      </form>
      <TextLinkButton onClick={onChangeEmail} disabled={busy}>
        Use a different email
      </TextLinkButton>
    </OnbScreen>
  );
}

// --- ONB-07 Finish in browser ----------------------------------------------------------

export function FinishInBrowserStep({
  provider,
  onCancel,
}: {
  provider: SignInProvider;
  onCancel: () => void;
}) {
  return (
    <OnbScreen>
      <Spinner size={26} className="text-accent" />
      <OnbHeading
        title="Finish signing in"
        subtitle={`We opened a browser tab to continue with ${PROVIDER_LABEL[provider]}. Come back here when you're done.`}
      />
      <TextLinkButton onClick={onCancel}>Cancel</TextLinkButton>
    </OnbScreen>
  );
}
