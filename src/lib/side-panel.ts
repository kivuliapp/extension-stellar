/**
 * Chrome side-panel support: which shell a document renders in, and the
 * toolbar-mode switch behind Settings → Advanced → "Open in side panel from
 * the toolbar".
 *
 * Chrome resolves a toolbar click in a fixed order: a set action popup ALWAYS
 * wins over sidePanel.setPanelBehavior({ openPanelOnActionClick: true }). So
 * "toolbar opens the panel" is two writes — set the behavior AND clear the
 * popup — and each direction orders them so that a failure between the two
 * never leaves the toolbar dead: whatever half-applied state remains still
 * opens the popup.
 *
 * Neither write is manifest state, so the stored setting is the source of
 * truth and the background re-asserts it on every service-worker start.
 *
 * chrome.sidePanel needs Chrome 114+ and sidePanel.open() 116+ (the manifest's
 * minimum_chrome_version), but other Chromium builds may lack the API
 * entirely — every entry point here feature-detects and degrades to the
 * popup-only wallet instead of throwing.
 */

import { getSettings } from "./config";

/** Where the manifest points the action popup (and what "off" restores). */
export const ACTION_POPUP_PATH = "src/ui/popup.html";
/** The side-panel entry — same UI, panel shell (see src/ui/popup-main.tsx). */
export const SIDE_PANEL_PATH = "src/ui/sidepanel.html";

// --- surface detection (pure) ------------------------------------------------------------

/**
 * Which shell chrome this document runs in. The action popup and the expanded
 * tab share popup.html (the ?frame=expanded query splits them); the side panel
 * is its own document, so the pathname is the discriminator.
 */
export type UiSurface = "popup" | "side-panel";

export function surfaceFromPathname(pathname: string): UiSurface {
  return pathname.endsWith("/sidepanel.html") ? "side-panel" : "popup";
}

// --- toolbar mode: pure plan + injected apply --------------------------------------------

export interface ToolbarModeStep {
  op: "setActionPopup" | "setPanelBehavior";
  /** Popup path for setActionPopup; openPanelOnActionClick for setPanelBehavior. */
  value: string | boolean;
}

/**
 * The ordered writes that realize a toolbar mode. The ORDER is the safety
 * property: because a set popup beats openPanelOnActionClick, each direction
 * performs the write that keeps the popup reachable first — if the second
 * write then fails, the toolbar still opens SOMETHING (the popup), never
 * nothing.
 *
 *  - on:  behavior first, then clear the popup. Failing between the two
 *         leaves popup + behavior set → the popup still wins.
 *  - off: restore the popup first, then drop the behavior. Failing between
 *         the two leaves both set → the popup already wins.
 */
export function toolbarModePlan(openPanelFromToolbar: boolean): ToolbarModeStep[] {
  return openPanelFromToolbar
    ? [
        { op: "setPanelBehavior", value: true },
        { op: "setActionPopup", value: "" },
      ]
    : [
        { op: "setActionPopup", value: ACTION_POPUP_PATH },
        { op: "setPanelBehavior", value: false },
      ];
}

/** The two chrome writes the plan needs — injectable so the logic is testable. */
export interface ToolbarApi {
  setActionPopup(popup: string): Promise<void>;
  setPanelBehavior(openPanelOnActionClick: boolean): Promise<void>;
}

/**
 * Apply a toolbar mode through the given API. Idempotent — re-applying the
 * current mode rewrites the same values, which is exactly what the SW-startup
 * re-assert relies on. A null API (browser without chrome.sidePanel) is a
 * quiet no-op: the popup path is the manifest default, so nothing needs doing.
 */
export async function applyToolbarMode(
  api: ToolbarApi | null,
  openPanelFromToolbar: boolean,
): Promise<void> {
  if (!api) return;
  for (const step of toolbarModePlan(openPanelFromToolbar)) {
    if (step.op === "setActionPopup") await api.setActionPopup(step.value as string);
    else await api.setPanelBehavior(step.value as boolean);
  }
}

// --- thin chrome shim --------------------------------------------------------------------

/** Feature-detected view of the chrome APIs this module touches. Everything is
 *  optional: Storybook and the mock preview have no `chrome` at all, and a
 *  non-Chrome Chromium build may have `chrome` without `sidePanel`. */
type ChromeLike = {
  sidePanel?: {
    setPanelBehavior?: (behavior: { openPanelOnActionClick: boolean }) => Promise<void>;
    open?: (options: { windowId: number }) => Promise<void>;
  };
  action?: { setPopup?: (details: { popup: string }) => Promise<void> };
  windows?: { getCurrent?: () => Promise<{ id?: number }> };
};

function chromeLike(): ChromeLike | undefined {
  return (globalThis as { chrome?: ChromeLike }).chrome;
}

/** True when this browser can host the side panel at all — gates every affordance. */
export function sidePanelSupported(): boolean {
  return Boolean(chromeLike()?.sidePanel);
}

/** The real chrome-backed ToolbarApi, or null where the API doesn't exist. */
export function chromeToolbarApi(): ToolbarApi | null {
  const c = chromeLike();
  const setPopup = c?.action?.setPopup;
  const setPanelBehavior = c?.sidePanel?.setPanelBehavior;
  if (!setPopup || !setPanelBehavior) return null;
  return {
    setActionPopup: (popup) => setPopup.call(c.action, { popup }),
    setPanelBehavior: (openPanelOnActionClick) =>
      setPanelBehavior.call(c.sidePanel, { openPanelOnActionClick }),
  };
}

/**
 * Re-assert the stored toolbar mode. The background runs this at every
 * service-worker start (the writes are runtime state that does not reliably
 * survive a browser restart or an extension reload) and after every settings
 * write that touches it.
 */
export async function applyStoredToolbarMode(): Promise<void> {
  const settings = await getSettings();
  await applyToolbarMode(chromeToolbarApi(), settings.openInSidePanel === true);
}

/**
 * Open the panel in the caller's window — the popup-menu affordance. Must run
 * on a user gesture (sidePanel.open requires one; the menu tap provides it).
 * Returns false instead of throwing when the API is missing, so callers can
 * fall back to a toast the way the expand-view row does.
 */
export async function openSidePanelInCurrentWindow(): Promise<boolean> {
  const c = chromeLike();
  const open = c?.sidePanel?.open;
  const getCurrent = c?.windows?.getCurrent;
  if (!open || !getCurrent) return false;
  const win = await getCurrent.call(c.windows);
  if (typeof win?.id !== "number") return false;
  await open.call(c.sidePanel, { windowId: win.id });
  return true;
}
