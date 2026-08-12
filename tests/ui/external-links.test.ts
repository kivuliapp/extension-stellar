/**
 * External links are assembled from explorer bases, contract addresses and
 * transaction hashes — values that arrive from storage and from the chain. A
 * link is the one place where "just render what we were given" turns into
 * executing it, so the scheme is checked before anything opens.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { openExternal } from "../../src/ui/lib/external";
import { txExplorerUrl } from "../../src/ui/screens/activity/lib";

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubTabs() {
  const opened: string[] = [];
  vi.stubGlobal("chrome", {
    runtime: { id: "kivuliextensionid" },
    tabs: { create: (o: { url: string }) => opened.push(o.url) },
  });
  vi.stubGlobal("window", { open: () => {} });
  return opened;
}

describe("openExternal", () => {
  it("opens http and https through the extension tab API", () => {
    const opened = stubTabs();
    expect(openExternal("https://stellar.expert/explorer/testnet/tx/abc123")).toBe(true);
    expect(openExternal("http://localhost:8000")).toBe(true);
    expect(opened).toHaveLength(2);
  });

  it("refuses schemes that would execute rather than navigate", () => {
    const opened = stubTabs();
    // eslint-disable-next-line no-script-url -- the point of the test
    expect(openExternal("javascript:alert(1)")).toBe(false);
    expect(openExternal("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(openExternal("file:///etc/passwd")).toBe(false);
    expect(opened).toHaveLength(0);
  });

  it("opens this extension's own pages", () => {
    // The expanded tab lives at a chrome-extension: URL. Refusing those made the
    // "Expand view" menu item close the popup and open nothing.
    const opened = stubTabs();
    expect(openExternal("chrome-extension://kivuliextensionid/src/ui/popup.html?frame=expanded")).toBe(
      true,
    );
    expect(opened).toHaveLength(1);
  });

  it("refuses another extension's pages", () => {
    const opened = stubTabs();
    expect(openExternal("chrome-extension://someotherextension/evil.html")).toBe(false);
    expect(opened).toHaveLength(0);
  });

  it("refuses anything that is not a URL", () => {
    stubTabs();
    expect(openExternal("")).toBe(false);
    expect(openExternal("stellar.expert")).toBe(false);
  });

  it("falls back to window.open where chrome does not exist", () => {
    // Storybook and the mock preview: calling chrome.tabs there throws and takes
    // the whole screen down with it.
    const opened: string[] = [];
    vi.stubGlobal("chrome", undefined);
    vi.stubGlobal("window", { open: (url: string) => opened.push(url) });
    expect(openExternal("https://example.com/tx/1")).toBe(true);
    expect(opened).toEqual(["https://example.com/tx/1"]);
  });
});

describe("txExplorerUrl", () => {
  it("builds a full-hash StellarExpert link, keeping the explorer's path", () => {
    expect(txExplorerUrl("https://stellar.expert/explorer/testnet", "stellar", "abc123")).toBe(
      "https://stellar.expert/explorer/testnet/tx/abc123",
    );
  });

  it("keeps the explorer's own query string", () => {
    // A network selector living in the query must survive, or the link points
    // at a network where the transaction does not exist.
    expect(
      txExplorerUrl("https://example-explorer.org/?network=testnet", "stellar", "sig123"),
    ).toContain("network=testnet");
  });

  it("falls back to the default network's explorer when none is configured", () => {
    expect(txExplorerUrl(undefined, "stellar", "abc123")).toBe(
      "https://stellar.expert/explorer/testnet/tx/abc123",
    );
  });
});
