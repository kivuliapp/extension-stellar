/**
 * The popup's UI-preference blob, readable from the background. The popup owns
 * every WRITE (BridgeWalletService.updateSettings); this module exists because
 * one preference - showTestNetworks - is policy the background must enforce
 * too: a page asking to switch to a test network is refused while the user has
 * test networks hidden, and that answer has to come from the same flag the
 * Settings screen toggles.
 */

export const UI_PREFS_KEY = "kivuli:ui:prefs";

/** Whether the user opted into test networks (Settings > Advanced > Developer options). */
export async function showTestNetworksEnabled(): Promise<boolean> {
  const stored = (await chrome.storage.local.get(UI_PREFS_KEY))[UI_PREFS_KEY] as
    | { showTestNetworks?: unknown }
    | undefined;
  // Anything but an explicit true reads as off - the default experience is Base.
  return stored?.showTestNetworks === true;
}
