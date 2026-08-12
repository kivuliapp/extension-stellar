/**
 * The Receive screen's network notice is pure data → one sentence. The exact
 * wording matters: it is the only line on the redesigned screen telling the
 * user which network the address receives on, and it must track the ACTIVE
 * network rather than assuming the default.
 */

import { describe, expect, it } from "vitest";
import {
  receiveNetworkMessage,
  receiveNetworksFor,
} from "../../src/ui/screens/receive/networks";

describe("receiveNetworksFor", () => {
  it("resolves to Stellar Testnet by default", () => {
    expect(receiveNetworksFor("stellar")).toEqual([
      { id: "testnet", label: "Stellar Testnet" },
    ]);
    expect(receiveNetworksFor("stellar", "testnet")).toEqual([
      { id: "testnet", label: "Stellar Testnet" },
    ]);
  });

  it("falls back to testnet on an unknown network id, mirroring activeStellarNetwork", () => {
    expect(receiveNetworksFor("stellar", "not-a-network")).toEqual([
      { id: "testnet", label: "Stellar Testnet" },
    ]);
  });
});

describe("receiveNetworkMessage", () => {
  it("states the single-network message verbatim", () => {
    expect(receiveNetworkMessage([{ id: "testnet", label: "Stellar Testnet" }])).toBe(
      "Use this address to receive XLM on Stellar Testnet.",
    );
  });

  it("joins two networks with 'and'", () => {
    expect(
      receiveNetworkMessage([
        { id: "testnet", label: "Stellar Testnet" },
        { id: "mainnet", label: "Stellar Mainnet" },
      ]),
    ).toBe("Use this address to receive XLM on Stellar Testnet and Stellar Mainnet.");
  });

  it("comma-separates three or more, keeping 'and' before the last", () => {
    expect(
      receiveNetworkMessage([
        { id: "testnet", label: "Stellar Testnet" },
        { id: "mainnet", label: "Stellar Mainnet" },
        { id: "futurenet", label: "Stellar Futurenet" },
      ]),
    ).toBe(
      "Use this address to receive XLM on Stellar Testnet, Stellar Mainnet and Stellar Futurenet.",
    );
  });

  it("degrades to a plain sentence with no networks rather than mangled grammar", () => {
    expect(receiveNetworkMessage([])).toBe("Use this address to receive XLM.");
  });

  it("never contains an em dash", () => {
    for (const networks of [
      [],
      [{ id: "testnet", label: "Stellar Testnet" }],
      receiveNetworksFor("stellar"),
    ]) {
      expect(receiveNetworkMessage(networks)).not.toContain("—");
    }
  });
});
