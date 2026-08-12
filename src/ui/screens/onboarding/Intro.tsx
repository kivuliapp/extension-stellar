/**
 * ONB-01 Welcome + ONB-02 Terms — the two brand/ceremony screens before sign-in.
 * Terms: the one required agreement. The optional anonymous-analytics opt-in from
 * the Figma frame is deliberately absent until WalletService/UiSettings grows a
 * field to persist it — the UI must never collect a consent choice it would then
 * silently drop (the exact bug class WalletCapabilities exists to prevent).
 */

import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { Button, Checkbox, KivuliMark } from "../../components";
import { CHAINS_PHRASE } from "../../lib/chains";
import { OnbHeading, OnbScreen, TextLinkButton } from "./chrome";

export function WelcomeStep({
  local = false,
  onGetStarted,
  onRestore,
}: {
  /** Local-vault variant: recovery-phrase wallet, no sign-in promise in the copy. */
  local?: boolean;
  onGetStarted: () => void;
  /** Local variant only: entry into the restore-from-phrase path. */
  onRestore?: () => void;
}) {
  return (
    <OnbScreen>
      <KivuliMark size={48} />
      <OnbHeading
        display
        title="Welcome to Kivuli"
        subtitle={
          local
            ? `Private money on ${CHAINS_PHRASE}, right in your browser. A fresh, unlinkable wallet for every site.`
            : `Private money on ${CHAINS_PHRASE}, right in your browser. Sign in and you're ready. Nothing to write down.`
        }
      />
      <Button onClick={onGetStarted}>Get started</Button>
      {onRestore && (
        <TextLinkButton onClick={onRestore}>I already have a recovery phrase</TextLinkButton>
      )}
    </OnbScreen>
  );
}

export function TermsStep({ onContinue }: { onContinue: () => void }) {
  const [agreed, setAgreed] = useState(false);

  return (
    <OnbScreen>
      <OnbHeading
        title="Before we start"
        subtitle="One thing to agree on, then you're in."
      />
      <div className="w-full max-w-80 flex flex-col gap-4">
        <Checkbox
          checked={agreed}
          onChange={setAgreed}
          label="I agree to the Terms of Use and Privacy Policy."
        />
      </div>
      <Button disabled={!agreed} onClick={onContinue}>
        Continue
      </Button>
      <a
        href="https://kivuli.xyz/terms"
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-caption text-accent hover:text-accent-hover transition-colors duration-(--motion-fast)"
      >
        Read the Terms
        <ArrowUpRight size={12} aria-hidden="true" />
      </a>
    </OnbScreen>
  );
}
