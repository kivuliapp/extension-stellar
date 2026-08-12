/**
 * ONB-06 Choose your @handle (live availability, taken state with suggestions) +
 * ONB-08 Setting up (provisioning spinner while claimHandle resolves).
 *
 * The typed handle lives in the flow (not here) so a failed claim can bounce back
 * from the Setting-up screen without losing what the user typed.
 */

import { useEffect, useRef, useState } from "react";
import { Button, Input, Spinner } from "../../components";
import { useServices } from "../../state/provider";
import { CHAINS_PHRASE } from "../../lib/chains";
import { OnbHeading, OnbScreen } from "./chrome";
import { normalizeHandle } from "./lib";

type Availability = "idle" | "checking" | "available" | "taken";

export function HandleStep({
  value,
  onChange,
  onClaim,
  claimError,
  claiming = false,
}: {
  /** Bare handle (no @). */
  value: string;
  onChange: (bare: string) => void;
  onClaim: (bare: string) => void;
  /** Failure carried back from a rejected claim ("taken just now"). */
  claimError: string | null;
  claiming?: boolean;
}) {
  const services = useServices();
  const [status, setStatus] = useState<Availability>("idle");
  const [takenMessage, setTakenMessage] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    const bare = value;
    if (bare.length < 3) {
      setStatus("idle");
      setTakenMessage(null);
      return;
    }
    const run = ++seq.current;
    setStatus("checking");
    setTakenMessage(null);
    const t = setTimeout(() => {
      void services.checkHandle(bare).then(
        ({ available, suggestions }) => {
          if (seq.current !== run) return;
          if (available) {
            setStatus("available");
          } else {
            setStatus("taken");
            const tries = suggestions.map((s) => `@${s}`).join(" or ");
            setTakenMessage(
              tries ? `@${bare} is taken. Try ${tries}.` : `@${bare} is taken. Pick another.`,
            );
          }
        },
        () => {
          // A failed availability read stays quiet; the claim itself re-validates.
          if (seq.current === run) setStatus("idle");
        },
      );
    }, 350);
    return () => clearTimeout(t);
  }, [value, services]);

  const available = status === "available" && !claimError;

  return (
    <OnbScreen step={3}>
      <OnbHeading
        title="Choose your @handle"
        subtitle="It's how people pay you, like a cashtag. Free, and yours to keep."
      />
      <div className="w-full flex flex-col items-center gap-5">
        <Input
          label="Handle"
          prefixNode={<span aria-hidden="true" className="text-content">@</span>}
          spellCheck={false}
          autoComplete="off"
          placeholder="yourname"
          autoFocus
          value={value}
          onChange={(e) => onChange(normalizeHandle(e.target.value))}
          error={claimError ?? (status === "taken" ? (takenMessage ?? undefined) : undefined)}
          success={available ? `Available. Also yours as ${value}.kivuli.xyz.` : undefined}
          hint={status === "checking" ? "Checking availability…" : undefined}
          disabled={claiming}
        />
        <Button
          loading={claiming}
          disabled={!available}
          onClick={() => onClaim(value)}
        >
          {available ? `Claim @${value}` : "Claim handle"}
        </Button>
      </div>
    </OnbScreen>
  );
}

export function SettingUpStep() {
  return (
    <OnbScreen>
      <Spinner size={26} className="text-accent" />
      <OnbHeading
        title="Setting up your wallet…"
        subtitle={`Creating your private accounts on ${CHAINS_PHRASE}. This takes a few seconds.`}
      />
    </OnbScreen>
  );
}
