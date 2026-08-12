/**
 * What counts as an endpoint this build can be pointed at. The rule has to
 * admit a local node: the Stellar quickstart container serves plain http on
 * loopback, and a developer pointing Kivuli at their own network is the main
 * reason this setting exists.
 */

import { describe, expect, it } from "vitest";
import { isUsableRpcUrl } from "../../src/ui/screens/settings/Advanced";

describe("isUsableRpcUrl", () => {
  it("accepts https endpoints", () => {
    expect(isUsableRpcUrl("https://soroban-testnet.stellar.org")).toBe(true);
    expect(isUsableRpcUrl("https://horizon-testnet.stellar.org")).toBe(true);
  });

  it("accepts http on loopback", () => {
    expect(isUsableRpcUrl("http://localhost:8000")).toBe(true);
    expect(isUsableRpcUrl("http://127.0.0.1:8000")).toBe(true);
  });

  it("rejects http anywhere else", () => {
    // Cleartext to a remote host leaks every address this wallet looks up.
    expect(isUsableRpcUrl("http://rpc.example.com")).toBe(false);
    expect(isUsableRpcUrl("http://localhost.evil.com")).toBe(false);
  });

  it("rejects schemes that are not http(s)", () => {
    expect(isUsableRpcUrl("javascript:alert(1)")).toBe(false);
    expect(isUsableRpcUrl("file:///etc/passwd")).toBe(false);
    expect(isUsableRpcUrl("ws://localhost:8545")).toBe(false);
  });

  it("rejects anything that is not a URL", () => {
    expect(isUsableRpcUrl("localhost:8545")).toBe(false);
    expect(isUsableRpcUrl("not a url")).toBe(false);
    expect(isUsableRpcUrl("")).toBe(false);
  });
});
