/**
 * The shared explorer helpers behind the connected-sites address links. They
 * mirror the activity area's tx-link helpers (that area keeps its own copies
 * by design), so the address variant is pinned to the same rules: the
 * explorer's own path and query survive, the fallback matches the default
 * network, junk bases pass through instead of throwing mid-render.
 */

import { describe, expect, it } from "vitest";
import { addressExplorerUrl, explorerName } from "../../src/ui/lib/explorer";

const ADDR = `G${"AB".repeat(27)}A`;

describe("addressExplorerUrl", () => {
  it("builds the active network's account link on the explorer's path", () => {
    expect(addressExplorerUrl("https://stellar.expert/explorer/testnet", "stellar", ADDR)).toBe(
      `https://stellar.expert/explorer/testnet/account/${ADDR}`,
    );
    expect(addressExplorerUrl("https://stellar.expert/explorer/public", "stellar", ADDR)).toBe(
      `https://stellar.expert/explorer/public/account/${ADDR}`,
    );
  });

  it("falls back to the default network's explorer (Stellar Testnet)", () => {
    expect(addressExplorerUrl(undefined, "stellar", ADDR)).toBe(
      `https://stellar.expert/explorer/testnet/account/${ADDR}`,
    );
  });

  it("keeps the explorer's query string", () => {
    const url = addressExplorerUrl("https://example-explorer.org/?network=testnet", "stellar", ADDR);
    expect(url).toBe(`https://example-explorer.org/account/${ADDR}?network=testnet`);
  });

  it("survives a trailing slash and a junk base", () => {
    expect(addressExplorerUrl("https://stellar.expert/explorer/testnet/", "stellar", ADDR)).toBe(
      `https://stellar.expert/explorer/testnet/account/${ADDR}`,
    );
    expect(addressExplorerUrl("not a url", "stellar", ADDR)).toBe("not a url");
  });
});

describe("explorerName", () => {
  it("names the explorer actually in use", () => {
    expect(explorerName("stellar", "https://stellar.expert/explorer/testnet")).toBe(
      "StellarExpert",
    );
    expect(explorerName("stellar", undefined)).toBe("StellarExpert");
  });

  it("degrades to the host, then to a plain word, never to a wrong name", () => {
    expect(explorerName("stellar", "https://www.stellarchain.io")).toBe("stellarchain.io");
    expect(explorerName("stellar", "::junk::")).toBe("Explorer");
  });
});
