/**
 * Opening a link outside the popup.
 *
 * Two reasons this is not just `window.open`. A Chrome action popup closes the
 * instant focus leaves it, so a plain anchor can lose the tab it was opening;
 * and the same screens run in Storybook and the mock preview, where `chrome`
 * does not exist at all — calling it directly there throws and takes the screen
 * down with it.
 *
 * Only http(s) is ever opened. These URLs are assembled from explorer bases and
 * transaction hashes, and a `javascript:` or `data:` URL reaching a new tab is
 * the kind of thing that turns a link into an exploit.
 */
export function openExternal(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  // mailto is the one non-web scheme this UI legitimately opens (support).
  if (parsed.protocol === "mailto:") {
    window.open(parsed.toString());
    return true;
  }
  // The extension's own pages (the expanded tab) are chrome-extension: URLs.
  // Allowed only when they belong to THIS extension — a page cannot smuggle in
  // another extension's URL to open it.
  if (parsed.protocol === "chrome-extension:") {
    const runtime = (globalThis as { chrome?: { runtime?: { id?: string } } }).chrome?.runtime;
    if (!runtime?.id || parsed.host !== runtime.id) return false;
  } else if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return false;
  }

  const tabs = (globalThis as { chrome?: { tabs?: { create?: (o: { url: string }) => void } } })
    .chrome?.tabs;
  if (tabs?.create) {
    tabs.create({ url: parsed.toString() });
    return true;
  }
  // Storybook, the mock preview, and the expanded tab all land here.
  window.open(parsed.toString(), "_blank", "noopener,noreferrer");
  return true;
}
