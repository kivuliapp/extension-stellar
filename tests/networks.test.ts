/**
 * The single-active-Stellar-network model: testnet is the only row, because the
 * Opaque protocol blocks mainnet until its security register is signed off.
 * These pin the table's identity (the passphrase IS the chain id on Stellar, so
 * a wrong one signs transactions no network accepts), the resolution rules
 * (unknown persisted state must fall back to the default, never wedge), the
 * settings normalization, and the per-network endpoint override plumbing.
 */

import { describe, expect, it } from "vitest";
import { Networks } from "@stellar/stellar-sdk";
import {
  DEFAULT_STELLAR_NETWORK_ID,
  STELLAR_NETWORKS,
  activeStellarNetwork,
  getStellarNetwork,
  horizonOverride,
  horizonUrl,
  isStellarNetworkId,
  normalizeSettings,
  sorobanRpcOverride,
  sorobanRpcUrl,
  type Settings,
  type StellarNetworkId,
} from "../src/lib/config";

function settings(partial: Partial<Settings> = {}): Settings {
  return { v: 1, scanIntervalMinutes: 2, autoLockMinutes: 30, ...partial };
}

describe("network table", () => {
  it("ships exactly one network: Stellar testnet, listed first as the default", () => {
    expect(STELLAR_NETWORKS).toHaveLength(1);
    expect(STELLAR_NETWORKS[0].id).toBe("testnet");
    expect(DEFAULT_STELLAR_NETWORK_ID).toBe("testnet");
  });

  it("carries the exact SEP-0035 testnet passphrase", () => {
    // The passphrase is folded into every transaction hash before signing; a
    // single wrong character produces signatures no validator accepts, so it
    // is pinned against the SDK's constant AND the literal.
    const net = getStellarNetwork("testnet");
    expect(net.networkPassphrase).toBe("Test SDF Network ; September 2015");
    expect(net.networkPassphrase).toBe(Networks.TESTNET);
  });

  it("points at the public testnet endpoints and explorer", () => {
    const net = getStellarNetwork("testnet");
    expect(net.horizonUrl).toBe("https://horizon-testnet.stellar.org");
    expect(net.sorobanRpcUrl).toBe("https://soroban-testnet.stellar.org");
    expect(net.explorerUrl).toBe("https://stellar.expert/explorer/testnet");
    expect(net.friendbotUrl).toBe("https://friendbot.stellar.org");
    expect(net.testnet).toBe(true);
  });

  it("deliberately ships no mainnet row", () => {
    // The Opaque protocol blocks mainnet until sign-off; a mainnet entry here
    // would let real funds flow through unreviewed contracts.
    expect(STELLAR_NETWORKS.every((n) => n.testnet)).toBe(true);
  });

  it("prices the announce leg above the measured worst case", () => {
    // The announce is a Soroban invocation priced by simulation at submit
    // time; quoting needs a ceiling BEFORE the user commits. Measured
    // simulations run 80k-120k stroops, so the constant must clear 120k with
    // margin or a stealth send quotes fine and fails at the last step.
    const net = getStellarNetwork("testnet");
    expect(net.announceFeeStroops).toBeGreaterThan(0n);
    expect(net.announceFeeStroops).toBeGreaterThanOrEqual(120_000n);
  });

  it("recognizes only built-in ids", () => {
    expect(isStellarNetworkId("testnet")).toBe(true);
    expect(isStellarNetworkId("mainnet")).toBe(false);
    expect(isStellarNetworkId("futurenet")).toBe(false);
    expect(isStellarNetworkId(undefined)).toBe(false);
    expect(isStellarNetworkId(1)).toBe(false);
  });
});

describe("active-network resolution", () => {
  it("resolves absent state to the default", () => {
    expect(activeStellarNetwork(settings()).id).toBe("testnet");
  });

  it("honors a persisted choice", () => {
    expect(activeStellarNetwork(settings({ stellarNetworkId: "testnet" })).id).toBe("testnet");
  });

  it("resolves junk to the default instead of wedging", () => {
    // A downgraded build or corrupted storage must not leave the wallet on a
    // network it cannot describe.
    expect(
      activeStellarNetwork(settings({ stellarNetworkId: "mainnet" as StellarNetworkId })).id,
    ).toBe("testnet");
  });
});

describe("settings normalization", () => {
  it("drops an unknown persisted network id", () => {
    const next = normalizeSettings({ stellarNetworkId: "mainnet" as StellarNetworkId });
    expect(next.stellarNetworkId).toBeUndefined();
    expect(activeStellarNetwork(next).id).toBe("testnet");
  });

  it("keeps a known network id", () => {
    expect(normalizeSettings({ stellarNetworkId: "testnet" }).stellarNetworkId).toBe("testnet");
  });

  it("drops a non-boolean openInSidePanel instead of wedging the toolbar", () => {
    // The background re-applies chrome.action/sidePanel state from this flag
    // on every worker start; a truthy string would flip the toolbar into a
    // state Settings can never toggle back.
    expect(
      normalizeSettings({ openInSidePanel: "yes" as unknown as boolean }).openInSidePanel,
    ).toBeUndefined();
    expect(
      normalizeSettings({ openInSidePanel: 1 as unknown as boolean }).openInSidePanel,
    ).toBeUndefined();
  });

  it("keeps an explicit boolean openInSidePanel, both ways", () => {
    expect(normalizeSettings({ openInSidePanel: true }).openInSidePanel).toBe(true);
    expect(normalizeSettings({ openInSidePanel: false }).openInSidePanel).toBe(false);
  });

  it("fills defaults and pins the version", () => {
    const next = normalizeSettings(undefined);
    expect(next.v).toBe(1);
    expect(next.scanIntervalMinutes).toBe(2);
    expect(next.autoLockMinutes).toBe(30);
  });
});

describe("endpoint resolution", () => {
  it("uses the network's own defaults with no override", () => {
    expect(sorobanRpcUrl(settings())).toBe("https://soroban-testnet.stellar.org");
    expect(horizonUrl(settings())).toBe("https://horizon-testnet.stellar.org");
    expect(sorobanRpcOverride(settings())).toBeUndefined();
    expect(horizonOverride(settings())).toBeUndefined();
  });

  it("applies per-network overrides for the active network", () => {
    const s = settings({
      sorobanRpcUrls: { testnet: "https://soroban.example/rpc/key" },
      horizonUrls: { testnet: "https://horizon.example/key" },
    });
    expect(sorobanRpcUrl(s)).toBe("https://soroban.example/rpc/key");
    expect(sorobanRpcOverride(s)).toBe("https://soroban.example/rpc/key");
    expect(horizonUrl(s)).toBe("https://horizon.example/key");
    expect(horizonOverride(s)).toBe("https://horizon.example/key");
  });

  it("keeps the two endpoint kinds independent", () => {
    // A Soroban override must never leak into Horizon reads or vice versa:
    // they speak different protocols, and a crossed wire fails every call.
    const s = settings({ sorobanRpcUrls: { testnet: "https://soroban.example" } });
    expect(sorobanRpcUrl(s)).toBe("https://soroban.example");
    expect(horizonUrl(s)).toBe("https://horizon-testnet.stellar.org");
  });

  it("treats whitespace overrides as absent", () => {
    const s = settings({
      sorobanRpcUrls: { testnet: "   " },
      horizonUrls: { testnet: "" },
    });
    expect(sorobanRpcUrl(s)).toBe("https://soroban-testnet.stellar.org");
    expect(horizonUrl(s)).toBe("https://horizon-testnet.stellar.org");
    expect(sorobanRpcOverride(s)).toBeUndefined();
    expect(horizonOverride(s)).toBeUndefined();
  });
});
