/**
 * Side-panel logic: which shell a document renders in, and the two-write
 * toolbar-mode switch behind "Open in side panel from the toolbar".
 *
 * The write ORDER is the property under test. Chrome gives a set action popup
 * precedence over openPanelOnActionClick, so each direction must perform the
 * write that keeps the popup reachable first — a failure between the two must
 * leave a toolbar that still opens something, never one that opens nothing.
 */

import { describe, expect, it } from "vitest";
import {
  ACTION_POPUP_PATH,
  SIDE_PANEL_PATH,
  applyToolbarMode,
  surfaceFromPathname,
  toolbarModePlan,
  type ToolbarApi,
} from "../src/lib/side-panel";
import { normalizeSettings, type Settings } from "../src/lib/config";
import manifestExport from "../manifest.config";

// defineManifest's return type is a union that admits promises and functions;
// manifest.config.ts passes a plain object, so narrow to the fields under test.
const manifest = manifestExport as {
  permissions?: string[];
  side_panel?: { default_path?: string };
  action?: { default_popup?: string };
  minimum_chrome_version?: string;
};

describe("surfaceFromPathname", () => {
  it("recognizes the side-panel document", () => {
    expect(surfaceFromPathname("/src/ui/sidepanel.html")).toBe("side-panel");
  });

  it("treats the popup document as the popup surface", () => {
    // The expanded tab shares popup.html; ?frame=expanded splits them later.
    expect(surfaceFromPathname("/src/ui/popup.html")).toBe("popup");
  });

  it("defaults to popup outside the extension (Storybook, mock preview)", () => {
    expect(surfaceFromPathname("/")).toBe("popup");
    expect(surfaceFromPathname("/index.html")).toBe("popup");
    expect(surfaceFromPathname("/iframe.html")).toBe("popup");
  });

  it("does not match a page merely mentioning the name", () => {
    expect(surfaceFromPathname("/src/ui/sidepanel.html.bak")).toBe("popup");
  });
});

describe("toolbarModePlan", () => {
  it("turning ON sets the panel behavior before clearing the popup", () => {
    // If the second write fails, the popup is still set and still wins: the
    // toolbar keeps opening the popup rather than nothing.
    expect(toolbarModePlan(true)).toEqual([
      { op: "setPanelBehavior", value: true },
      { op: "setActionPopup", value: "" },
    ]);
  });

  it("turning OFF restores the popup before dropping the panel behavior", () => {
    // The popup wins the instant it is set, so even a failure on the second
    // write leaves the toolbar in the mode the user asked for.
    expect(toolbarModePlan(false)).toEqual([
      { op: "setActionPopup", value: ACTION_POPUP_PATH },
      { op: "setPanelBehavior", value: false },
    ]);
  });
});

/** Fake chrome state a ToolbarApi writes into, with a call log for order checks. */
function fakeChrome(failOn?: "setActionPopup" | "setPanelBehavior") {
  const state = { popup: ACTION_POPUP_PATH, openPanelOnActionClick: false };
  const calls: string[] = [];
  const api: ToolbarApi = {
    async setActionPopup(popup) {
      calls.push(`setActionPopup:${popup}`);
      if (failOn === "setActionPopup") throw new Error("setPopup failed");
      state.popup = popup;
    },
    async setPanelBehavior(openPanelOnActionClick) {
      calls.push(`setPanelBehavior:${openPanelOnActionClick}`);
      if (failOn === "setPanelBehavior") throw new Error("setPanelBehavior failed");
      state.openPanelOnActionClick = openPanelOnActionClick;
    },
  };
  return { state, calls, api };
}

describe("applyToolbarMode", () => {
  it("applies panel mode: behavior on, popup cleared, in that order", async () => {
    const { state, calls, api } = fakeChrome();
    await applyToolbarMode(api, true);
    expect(calls).toEqual(["setPanelBehavior:true", "setActionPopup:"]);
    expect(state).toEqual({ popup: "", openPanelOnActionClick: true });
  });

  it("applies popup mode: popup restored, behavior off, in that order", async () => {
    const { state, calls, api } = fakeChrome();
    state.popup = "";
    state.openPanelOnActionClick = true;
    await applyToolbarMode(api, false);
    expect(calls).toEqual([`setActionPopup:${ACTION_POPUP_PATH}`, "setPanelBehavior:false"]);
    expect(state).toEqual({ popup: ACTION_POPUP_PATH, openPanelOnActionClick: false });
  });

  it("is idempotent — the SW-startup re-assert applies the same mode again", async () => {
    const { state, api } = fakeChrome();
    await applyToolbarMode(api, true);
    await applyToolbarMode(api, true);
    expect(state).toEqual({ popup: "", openPanelOnActionClick: true });
    await applyToolbarMode(api, false);
    await applyToolbarMode(api, false);
    expect(state).toEqual({ popup: ACTION_POPUP_PATH, openPanelOnActionClick: false });
  });

  it("round-trips cleanly: on then off restores the manifest default exactly", async () => {
    const { state, api } = fakeChrome();
    await applyToolbarMode(api, true);
    await applyToolbarMode(api, false);
    expect(state).toEqual({ popup: ACTION_POPUP_PATH, openPanelOnActionClick: false });
  });

  it("never leaves a dead toolbar when turning ON fails mid-way", async () => {
    // Behavior lands, clearing the popup fails → the popup is still set, and a
    // set popup wins: toolbar still opens the popup.
    const { state, api } = fakeChrome("setActionPopup");
    await expect(applyToolbarMode(api, true)).rejects.toThrow();
    expect(state.popup).toBe(ACTION_POPUP_PATH);
  });

  it("never leaves a dead toolbar when turning OFF fails mid-way", async () => {
    // The popup is restored first; the stale behavior flag loses to it.
    const { state, api } = fakeChrome("setPanelBehavior");
    state.popup = "";
    state.openPanelOnActionClick = true;
    await expect(applyToolbarMode(api, false)).rejects.toThrow();
    expect(state.popup).toBe(ACTION_POPUP_PATH);
  });

  it("is a quiet no-op on browsers without chrome.sidePanel", async () => {
    await expect(applyToolbarMode(null, true)).resolves.toBeUndefined();
    await expect(applyToolbarMode(null, false)).resolves.toBeUndefined();
  });
});

describe("openInSidePanel setting persistence", () => {
  it("defaults to absent (popup mode)", () => {
    expect(normalizeSettings(undefined).openInSidePanel).toBeUndefined();
    expect(normalizeSettings({}).openInSidePanel).toBeUndefined();
  });

  it("keeps an explicit boolean", () => {
    expect(normalizeSettings({ openInSidePanel: true }).openInSidePanel).toBe(true);
    expect(normalizeSettings({ openInSidePanel: false }).openInSidePanel).toBe(false);
  });

  it("drops a corrupt value instead of wedging the toolbar on it", () => {
    const corrupt = { openInSidePanel: "yes" } as unknown as Partial<Settings>;
    expect(normalizeSettings(corrupt).openInSidePanel).toBeUndefined();
  });

  it("survives a settings round-trip alongside other keys", () => {
    const next = normalizeSettings({
      ...normalizeSettings({ openInSidePanel: true }),
      scanIntervalMinutes: 5,
    });
    expect(next.openInSidePanel).toBe(true);
    expect(next.scanIntervalMinutes).toBe(5);
  });
});

describe("manifest wiring", () => {
  it("declares the side panel without changing the default toolbar behavior", () => {
    expect(manifest.permissions).toContain("sidePanel");
    expect(manifest.side_panel?.default_path).toBe(SIDE_PANEL_PATH);
    // Default UNCHANGED: toolbar click opens the popup until the user opts in.
    expect(manifest.action?.default_popup).toBe(ACTION_POPUP_PATH);
  });

  it("requires a Chrome that has sidePanel.open (116+)", () => {
    expect(Number(manifest.minimum_chrome_version)).toBeGreaterThanOrEqual(116);
  });
});
