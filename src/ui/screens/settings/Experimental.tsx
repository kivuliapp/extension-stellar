/**
 * Experimental (SET-12): an intentional empty state — the promise of where new
 * features will land, nothing else.
 */

import { PageHeader } from "./shared";

export function ExperimentalPage({ onBack }: { onBack: () => void }) {
  return (
    <div className="h-full flex flex-col">
      <PageHeader title="Experimental" onBack={onBack} />
      <div className="flex-1 overflow-y-auto px-6 pt-14 pb-6">
        <div className="flex flex-col items-center text-center gap-2">
          <RingTile />
          <h2 className="text-heading text-content m-0 mt-5">Nothing here yet</h2>
          <p className="text-body-sm text-content-muted m-0 max-w-64">
            New Kivuli features land here first, off by default, clearly marked.
          </p>
        </div>
      </div>
    </div>
  );
}

/** Gold concentric-ring tile with the little underline dash (SET-07/SET-12 empty art). */
function RingTile() {
  return (
    <div className="flex flex-col items-center gap-2.5">
      <span
        aria-hidden="true"
        className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-surface-raised border border-border-subtle"
      >
        {/* border-value, not border-flare: the empty-state emblem family draws
            with the value token everywhere (activity, states, send). */}
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-value">
          <span className="inline-block h-6 w-6 rounded-full border-2 border-value" />
        </span>
      </span>
      <span aria-hidden="true" className="h-0.5 w-7 rounded-full bg-border-strong" />
    </div>
  );
}
