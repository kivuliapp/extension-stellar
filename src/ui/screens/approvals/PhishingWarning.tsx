/**
 * Phishing interstitial (DAPP-07) — full-bleed danger treatment shown BEFORE any
 * request UI when the origin is flagged. "Go back to safety" is the hero;
 * continuing is deliberately understated.
 */

import { useEffect, useRef } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "../../components";
import { hostFromOrigin } from "../../lib/format";

export function PhishingWarning({
  origin,
  onGoBack,
  onContinue,
  busy = false,
}: {
  origin: string;
  /** Rejects the request and closes the window. */
  onGoBack: () => void;
  /** Understated escape hatch: proceed to the real prompt. */
  onContinue: () => void;
  busy?: boolean;
}) {
  const host = hostFromOrigin(origin);
  // Security-critical surface: move focus to the safe exit when it appears, so
  // keyboard/AT users land on "Go back to safety" rather than wherever focus was.
  const backRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    backRef.current?.focus();
  }, []);
  return (
    <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-center gap-4 px-8 bg-surface border-2 border-danger/70">
      <TriangleAlert size={40} aria-hidden="true" className="text-warning" />
      {/* role="alert" announces the warning the moment it renders — this is an
          inline region, not a modal, so it must not claim alertdialog. */}
      <div role="alert" className="flex flex-col items-center gap-4">
        <h1 className="text-heading-lg text-content m-0">This site is flagged as dangerous</h1>
        <p className="text-body text-content-muted m-0">
          {host} has been reported for stealing wallet funds. Kivuli blocked this connection to
          keep your money safe.
        </p>
      </div>
      <Button ref={backRef} className="rounded-full! px-6 mt-2" loading={busy} onClick={onGoBack}>
        Go back to safety
      </Button>
      <button
        type="button"
        disabled={busy}
        onClick={onContinue}
        className="text-body-sm text-content-faint hover:text-content underline-offset-2 hover:underline transition-colors duration-(--motion-fast) ease-standard disabled:opacity-45"
      >
        I understand the risk, continue anyway
      </button>
    </div>
  );
}
