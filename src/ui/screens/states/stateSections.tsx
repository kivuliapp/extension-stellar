/**
 * Sections: Loading & skeletons (SYS-04), Error boundary (SYS-05),
 * Update & reload (SYS-06), First-run tooltips (SYS-07), Offline (SYS-08).
 */

import type { ReactNode } from "react";
import { Banner, Button, Card, Skeleton, Spinner } from "../../components";
import { useSession } from "../../state/provider";
import { Demo, Section } from "./shared";

export function LoadingSection() {
  return (
    <Section
      title="Loading & skeletons"
      caption="Screens load as skeletons shaped like the real thing, so nothing jumps when content lands. The spinner appears only where a skeleton can’t."
    >
      <div className="flex flex-col gap-2.5">
        <Card className="p-4 flex flex-col gap-3">
          <Skeleton className="h-3 w-24 rounded-full" />
          <Skeleton className="h-10 w-3/5 rounded-md" />
        </Card>
        {[0, 1, 2].map((i) => (
          <Card key={i} className="p-3 flex items-center gap-3">
            <Skeleton circle className="h-10 w-10" />
            <div className="flex-1 flex flex-col gap-1.5">
              <Skeleton className="h-3.5 w-1/2 rounded-full" />
              <Skeleton className="h-3 w-1/4 rounded-full" />
            </div>
          </Card>
        ))}
        <Spinner size={22} className="text-accent mx-1" />
      </div>
    </Section>
  );
}

export function ErrorBoundarySection() {
  return (
    <Section
      title="Error boundary"
      caption="If the interface ever breaks, this screen catches it. Your money and keys live outside the interface, so a reload simply starts fresh."
    >
      <Card className="px-6 py-10 flex flex-col items-center text-center gap-2">
        <h3 className="text-heading-lg text-content m-0">Something went wrong</h3>
        <p className="text-body-sm text-content-muted m-0 max-w-70">
          Kivuli hit a snag it couldn’t recover from. Your money and keys are safe. Reload to pick
          up where you left off.
        </p>
        <Button className="mt-3">Reload Kivuli</Button>
      </Card>
    </Section>
  );
}

export function UpdateSection() {
  return (
    <Section
      title="Update & reload"
      caption="Updates never interrupt. When a new version has downloaded, a quiet note offers a reload. Nothing changes until you choose."
    >
      <Card className="p-3 flex flex-col gap-3">
        <Banner variant="info" title="Update ready">
          Kivuli 1.1 is downloaded. Reload to switch. It takes a second.
        </Banner>
        <Button variant="secondary" className="self-center">
          Reload now
        </Button>
      </Card>
    </Section>
  );
}

/** Light coach-mark pill from the first-run tour — local until promoted to a shared Tooltip. */
function CoachTip({ children }: { children: ReactNode }) {
  return (
    <span className="self-center rounded-full bg-content text-content-inverse text-body-sm px-3 py-1 text-center">
      {children}
    </span>
  );
}

export function FirstRunSection() {
  return (
    <Section
      title="First-run tooltips"
      caption="On first run Kivuli points out three things, one at a time: a single sentence each, and Skip is always there."
    >
      <Card className="px-4 py-8 flex flex-col gap-2">
        <CoachTip>Your whole balance, both chains, one number</CoachTip>
        <CoachTip>Switch networks here: it never switches silently</CoachTip>
        <p className="text-caption text-content-faint text-center m-0 mt-1">
          Shown once on first run · 3 stops · always skippable
        </p>
      </Card>
    </Section>
  );
}

const ERROR_CODES: { code: string; handling: string }[] = [
  { code: "offline", handling: "No network. Keep the last good data visible; one quiet note with Try again." },
  { code: "unauthorized", handling: "Device locked mid-action. Route to unlock, then resume the flow." },
  { code: "invalid-password", handling: "Inline field error on the passcode input, never a banner." },
  { code: "not-found", handling: "The record is gone. Show the empty state, not an error." },
  { code: "rejected", handling: "You said no. Return quietly; declining is not a failure." },
  { code: "internal", handling: "Unexpected failure. Quiet note with retry; the screen stays recoverable." },
];

export function OfflineSection() {
  const pushToast = useSession((s) => s.pushToast);
  return (
    <Section
      title="Offline"
      caption="Losing the connection never risks your money. Kivuli keeps the last good picture on screen and catches up on its own the moment you’re back."
    >
      <Card className="px-6 py-10 flex flex-col items-center text-center gap-2">
        <span aria-hidden="true" className="flex flex-col items-center gap-4 mb-3">
          <span className="h-16 w-16 rounded-full border border-border bg-surface-overlay grid place-items-center">
            <span className="h-10 w-10 rounded-full border-2 border-value grid place-items-center">
              <span className="h-7 w-7 rounded-full border border-value" />
            </span>
          </span>
          <span className="h-0.5 w-10 rounded-full bg-border-strong" />
        </span>
        <h3 className="text-heading-lg text-content m-0">You’re offline</h3>
        <p className="text-body text-content-muted m-0 max-w-64">
          Your money is safe. We’ll catch up the moment you reconnect.
        </p>
        <Button
          variant="secondary"
          className="mt-3"
          onClick={() => pushToast("info", "Still offline", "We’ll refresh the moment you reconnect.")}
        >
          Try again
        </Button>
      </Card>
      <Card className="p-3 mt-2.5">
        <Demo label="ServiceError.code: how each one lands">
          <dl className="m-0 flex flex-col">
            {ERROR_CODES.map((entry, i) => (
              <div
                key={entry.code}
                className={
                  "flex flex-col gap-0.5 py-1.5" + (i > 0 ? " border-t border-border-subtle" : "")
                }
              >
                <dt className="m-0">
                  <code className="text-mono-caption text-content">{entry.code}</code>
                </dt>
                <dd className="m-0 text-caption text-content-muted">{entry.handling}</dd>
              </div>
            ))}
          </dl>
        </Demo>
      </Card>
    </Section>
  );
}
