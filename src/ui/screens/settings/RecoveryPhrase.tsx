/**
 * Recovery phrase reveal (capabilities.localVault) — the SRP-reveal contract:
 * the passcode is required again even while unlocked, because an unattended
 * unlocked popup must never leak the words. Words live only in this component's
 * state and vanish when the page unmounts; nothing is copied for the user —
 * the ceremony is write-it-down, same as onboarding.
 */

import { useEffect, useState, type FormEvent } from "react";
import { Banner, Button, PasswordInput } from "../../components";
import { useServices } from "../../state/provider";
import { errorMessage, PageHeader } from "./shared";

/** Matches the keyring's escalated cooldown hint, e.g. "try again in 30s". */
const THROTTLE_RE = /try again in (\d+)\s*s/i;

export function RecoveryPhrasePage({ onBack }: { onBack: () => void }) {
  const services = useServices();
  const [passcode, setPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waitSeconds, setWaitSeconds] = useState(0);
  const [words, setWords] = useState<string[] | null>(null);

  // Guessing here wins the phrase, not just a session, so the keyring throttles
  // reveals on the same counter as unlock — mirror its cooldown in the UI.
  useEffect(() => {
    if (waitSeconds <= 0) return;
    const t = setTimeout(() => setWaitSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [waitSeconds]);

  const reveal = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (passcode.length === 0 || busy || waitSeconds > 0) return;
    setBusy(true);
    setError(null);
    try {
      setWords(await services.revealRecoveryPhrase(passcode));
      setPasscode("");
    } catch (err) {
      const message = errorMessage(err);
      const throttled = THROTTLE_RE.exec(message);
      if (throttled) {
        setWaitSeconds(Number(throttled[1]));
        setPasscode("");
        setError(null);
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full flex flex-col">
      <PageHeader title="Recovery phrase" onBack={onBack} />
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {words ? (
          <div className="flex flex-col gap-4">
            <Banner variant="warning" title="For your eyes only" className="w-full">
              Anyone with these words can take your money. Kivuli will never ask for them.
            </Banner>
            <ol className="w-full grid grid-cols-2 gap-2 m-0 p-0 list-none">
              {words.map((word, i) => (
                <li
                  key={`${i}-${word}`}
                  className="flex items-center gap-2 rounded-md border border-border bg-surface-raised px-3 py-2"
                >
                  <span
                    aria-hidden="true"
                    className="text-caption text-content-faint w-4 text-right tabular-nums"
                  >
                    {i + 1}
                  </span>
                  <span className="text-body-sm text-content font-medium">{word}</span>
                </li>
              ))}
            </ol>
            <Button variant="secondary" onClick={onBack}>
              Done
            </Button>
          </div>
        ) : (
          <form onSubmit={reveal} className="flex flex-col gap-4" noValidate>
            <p className="text-body text-content-muted m-0">
              These 12 words restore your wallet on any device. Confirm your passcode to see
              them, then keep them offline, in order, somewhere safe.
            </p>
            {waitSeconds > 0 && (
              <Banner variant="warning" title="Too many tries" className="w-full">
                Wait {waitSeconds} {waitSeconds === 1 ? "second" : "seconds"}, then try again.
              </Banner>
            )}
            <PasswordInput
              label="Passcode"
              placeholder="Your Kivuli passcode"
              autoFocus
              value={passcode}
              onChange={(e) => {
                setPasscode(e.target.value);
                setError(null);
              }}
              error={error ?? undefined}
              disabled={busy}
            />
            <Button
              type="submit"
              loading={busy}
              disabled={passcode.length === 0 || waitSeconds > 0}
            >
              Reveal phrase
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
