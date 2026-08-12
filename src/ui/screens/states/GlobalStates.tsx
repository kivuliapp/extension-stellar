/**
 * GlobalStates — the living style guide at #/states. Mirrors the Kivuli system
 * frames (SYS-01…SYS-08): toasts, dialog & sheet chrome, banners, loading &
 * skeletons, error boundary, update & reload, first-run tooltips, and offline —
 * every pattern live and built from the same primitives the screens use, plus
 * the mock's scenario switches.
 */

import { StepHeader } from "../../components";
import { goBack } from "../../app/router";
import { BannersSection, DialogsSection, ToastsSection } from "./feedbackSections";
import {
  ErrorBoundarySection,
  FirstRunSection,
  LoadingSection,
  OfflineSection,
  UpdateSection,
} from "./stateSections";
import { ScenarioSection } from "./scenarioSection";

export function GlobalStates() {
  return (
    <div className="h-full min-h-0 flex flex-col">
      <StepHeader title="Interface states" onBack={() => goBack("/home")} />
      <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-6">
        <p className="text-body-sm text-content-muted m-0 px-1 pt-1">
          Every pattern below is live and built from the same pieces the screens use. Feedback stays
          calm by default: a toast for outcomes, a note for context, a dialog only when Kivuli
          needs an answer. Red is saved for the moment you should stop.
        </p>
        <ToastsSection />
        <DialogsSection />
        <BannersSection />
        <LoadingSection />
        <ErrorBoundarySection />
        <UpdateSection />
        <FirstRunSection />
        <OfflineSection />
        <ScenarioSection />
      </div>
    </div>
  );
}
