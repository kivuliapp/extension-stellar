/**
 * Custom RPC endpoints need a runtime host-permission grant (the manifest only
 * pre-authorizes the built-in public endpoints). The rules that matter: never
 * save an endpoint the user declined access to, never block loopback nodes on
 * a permission Chrome can't express, and never break the chrome-less preview.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ensureRpcHostPermission,
  isLoopbackRpcUrl,
  rpcOriginPattern,
} from "../../src/ui/lib/rpc-permissions";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("rpcOriginPattern", () => {
  it("derives an origin match pattern, dropping paths and keys", () => {
    expect(rpcOriginPattern("https://eth.alchemy.com/v2/SECRET-KEY")).toBe(
      "https://eth.alchemy.com/*",
    );
    expect(rpcOriginPattern("https://rpc.example:8443/x")).toBe("https://rpc.example:8443/*");
  });

  it("refuses non-http(s) schemes and junk", () => {
    expect(rpcOriginPattern("wss://rpc.example")).toBeNull();
    expect(rpcOriginPattern("not a url")).toBeNull();
  });
});

describe("isLoopbackRpcUrl", () => {
  it("recognizes local nodes", () => {
    expect(isLoopbackRpcUrl("http://localhost:8545")).toBe(true);
    expect(isLoopbackRpcUrl("http://127.0.0.1:8545")).toBe(true);
    expect(isLoopbackRpcUrl("http://[::1]:8545")).toBe(true);
  });

  it("does not fall for lookalike hosts", () => {
    expect(isLoopbackRpcUrl("http://localhost.evil.com")).toBe(false);
    expect(isLoopbackRpcUrl("https://rpc.example")).toBe(false);
  });
});

describe("ensureRpcHostPermission", () => {
  it("requests the endpoint's origin and honors a grant", async () => {
    const request = vi.fn(async ({ origins }: { origins: string[] }) => {
      expect(origins).toEqual(["https://rpc.example/*"]);
      return true;
    });
    vi.stubGlobal("chrome", { permissions: { request } });
    expect(await ensureRpcHostPermission("https://rpc.example/v1")).toBe(true);
  });

  it("refuses the save when the user declines", async () => {
    vi.stubGlobal("chrome", { permissions: { request: async () => false } });
    expect(await ensureRpcHostPermission("https://rpc.example")).toBe(false);
  });

  it("skips the prompt for loopback nodes", async () => {
    const request = vi.fn();
    vi.stubGlobal("chrome", { permissions: { request } });
    expect(await ensureRpcHostPermission("http://localhost:8545")).toBe(true);
    expect(request).not.toHaveBeenCalled();
  });

  it("passes where no permissions API exists (mock preview, Storybook)", async () => {
    vi.stubGlobal("chrome", undefined);
    expect(await ensureRpcHostPermission("https://rpc.example")).toBe(true);
  });
});
