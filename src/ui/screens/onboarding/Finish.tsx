/**
 * ONB-15 Success ("Your wallet is ready") + ONB-16 Pin & preferences — the calm
 * landing after provisioning: identity confirmation and the pin-the-extension
 * nudge before the wallet opens. The Figma frame's "ask for my passcode when the
 * browser restarts" toggle is deliberately absent until WalletService/UiSettings
 * grows a field to persist it — the UI must never offer a choice the backend
 * silently drops (the exact bug class WalletCapabilities exists to prevent).
 */

import { ArrowRight, Puzzle } from "lucide-react";
import { Button, KivuliMark } from "../../components";
import { CHAINS_PHRASE } from "../../lib/chains";
import { OnbHeading, OnbScreen } from "./chrome";

export function SuccessStep({
  handle,
  onContinue,
}: {
  /** Bare handle for the "You're @maya" line; falls back to a handle-free line. */
  handle: string | null;
  onContinue: () => void;
}) {
  return (
    <OnbScreen>
      <KivuliMark size={48} />
      <OnbHeading
        display
        title="Your wallet is ready"
        subtitle={
          handle
            ? `You're @${handle}: one private wallet across ${CHAINS_PHRASE}.`
            : `One private wallet across ${CHAINS_PHRASE}.`
        }
      />
      <Button onClick={onContinue}>Continue</Button>
    </OnbScreen>
  );
}

export function PrefsStep({ onOpenWallet }: { onOpenWallet: () => void }) {
  return (
    <OnbScreen>
      <OnbHeading title="One last thing" />
      <div className="w-full flex flex-col gap-5">
        <div className="flex items-center gap-2 rounded-md border border-border bg-surface-raised px-4 py-3">
          <Puzzle size={15} aria-hidden="true" className="text-accent shrink-0" />
          <ArrowRight size={13} aria-hidden="true" className="text-content-faint shrink-0" />
          <KivuliMark size={16} className="shrink-0" />
          <span className="text-caption text-content-muted">
            Pin Kivuli so it's always one click away
          </span>
        </div>
      </div>
      <Button onClick={onOpenWallet}>Open my wallet</Button>
    </OnbScreen>
  );
}
