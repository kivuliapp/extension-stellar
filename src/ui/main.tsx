/**
 * UI entry — mock-data phase. Two presentations of the same app:
 *
 *   ?frame=popup     360×600 fixed shell, centered (previews the action popup)
 *   ?frame=expanded  responsive full-tab column (default)
 *
 * Dev-only query params (handy while clicking through, harmless later):
 *   ?scenario=default|empty|slow|error|offline
 *   ?vault=uninitialized|unactivated|locked|unlocked
 */

import React from "react";
import { createRoot } from "react-dom/client";
import "./tokens/theme.css";
import { App } from "./app/App";
import { UiProvider } from "./state/provider";
import type { Scenario } from "./services/types";
import type { VaultPreset } from "./services/mock";

const params = new URLSearchParams(window.location.search);
const frame = params.get("frame") === "popup" ? "popup" : "expanded";

// Validate dev params against literal allowlists — junk falls back to defaults
// instead of leaking arbitrary strings into the service layer.
const SCENARIOS: readonly Scenario[] = ["default", "empty", "slow", "error", "offline"];
const VAULTS: readonly VaultPreset[] = ["uninitialized", "unactivated", "locked", "unlocked"];
const scenario = SCENARIOS.find((s) => s === params.get("scenario")) ?? "default";
const vault = VAULTS.find((v) => v === params.get("vault")) ?? "unlocked";

function Root() {
  if (frame === "popup") {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-surface-sunken p-6">
        <div className="w-(--popup-w) h-(--popup-h) rounded-xl overflow-hidden border border-border shadow-3">
          <App />
        </div>
      </div>
    );
  }
  // Definite height (h-dvh, not min-h-dvh) so the app Frame's h-full resolves
  // and overlays anchor to the real viewport bottom; mirrors popup-main.tsx.
  return (
    <div className="h-dvh flex justify-center bg-surface-sunken">
      <div className="w-full max-w-(--expanded-max-w) h-full bg-surface sm:border-x sm:border-border-subtle">
        <App />
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <UiProvider applyTheme scenario={scenario} vault={vault}>
      <Root />
    </UiProvider>
  </React.StrictMode>,
);
