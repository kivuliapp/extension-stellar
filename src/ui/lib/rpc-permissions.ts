/**
 * Runtime host access for custom RPC endpoints.
 *
 * The manifest grants install-time host permissions ONLY for the built-in
 * public endpoints; anything the user types into Advanced → RPC needs a runtime
 * grant via chrome.permissions (declared under optional_host_permissions), or
 * every background fetch to it is CORS-bound and fails looking like "offline".
 */

/** Origin match pattern for an endpoint ("https://rpc.example/*"), or null for junk. */
export function rpcOriginPattern(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  return `${parsed.origin}/*`;
}

/** Loopback endpoints skip the permission dance: local nodes (the Stellar
 *  quickstart container) answer with permissive CORS, and loopback IPv6 has no
 *  reliable match pattern. */
export function isLoopbackRpcUrl(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
  } catch {
    return false;
  }
}

/**
 * Ask Chrome for access to the endpoint's origin. True when granted, already
 * granted, or when no permissions API exists (the mock preview and Storybook);
 * false when the user dismissed the prompt — the caller keeps the old endpoint
 * rather than saving one whose every request would fail.
 */
export async function ensureRpcHostPermission(url: string): Promise<boolean> {
  if (isLoopbackRpcUrl(url)) return true;
  const pattern = rpcOriginPattern(url);
  if (!pattern) return false;
  const permissions = (
    globalThis as { chrome?: { permissions?: typeof chrome.permissions } }
  ).chrome?.permissions;
  if (!permissions?.request) return true;
  try {
    return await permissions.request({ origins: [pattern] });
  } catch {
    // An invalid pattern or a non-gesture call: refuse the save, don't guess.
    return false;
  }
}
