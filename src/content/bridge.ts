/**
 * Isolated-world bridge: window.postMessage <-> chrome.runtime port. Untrusted broker -
 * it never sees keys and adds no information; the background trusts only sender.origin.
 *
 * The open port doubles as the SW keepalive while requests are pending. If the port
 * drops mid-flight (SW crash/update), every outstanding request rejects with 4001 so
 * the page never holds a dangling promise (spec 1.7); the bridge then reconnects for
 * future traffic.
 */

import {
  CONTENT_SOURCE,
  INPAGE_SOURCE,
  PROVIDER_PORT,
  type ContentMessage,
  type InpageRequest,
  type PortMessage,
} from "../lib/messages";
import { USER_REJECTED } from "../lib/errors";

let port: chrome.runtime.Port | null = null;
const pendingIds = new Set<number>();
let keepaliveTimer: ReturnType<typeof setInterval> | null = null;

// Chrome kills an idle SW after ~30s even with open ports. While a request is pending
// (a user reading an approval prompt), ping so the SW - and its in-memory approval
// resolvers - stay alive. The pings stop the moment nothing is in flight.
function syncKeepalive(): void {
  if (pendingIds.size > 0 && keepaliveTimer === null) {
    keepaliveTimer = setInterval(() => {
      void chrome.runtime.sendMessage({ type: "keepalive" }).catch(() => {});
    }, 15_000);
  } else if (pendingIds.size === 0 && keepaliveTimer !== null) {
    clearInterval(keepaliveTimer);
    keepaliveTimer = null;
  }
}

function getPort(): chrome.runtime.Port {
  if (port) return port;
  port = chrome.runtime.connect({ name: PROVIDER_PORT });
  port.onMessage.addListener((msg: PortMessage) => {
    if (msg.kind === "response") {
      pendingIds.delete(msg.id);
      syncKeepalive();
    }
    const out: ContentMessage =
      msg.kind === "response"
        ? { source: CONTENT_SOURCE, kind: "response", id: msg.id, result: msg.result, error: msg.error }
        : { source: CONTENT_SOURCE, kind: "event", event: msg.event, data: msg.data };
    window.postMessage(out, window.location.origin);
  });
  port.onDisconnect.addListener(() => {
    port = null;
    // Reject everything in flight; the page must never hang on a dead SW.
    for (const id of pendingIds) {
      const out: ContentMessage = {
        source: CONTENT_SOURCE,
        kind: "response",
        id,
        error: { code: USER_REJECTED, message: "Wallet restarted; please retry." },
      };
      window.postMessage(out, window.location.origin);
    }
    pendingIds.clear();
    syncKeepalive();
    // Reconnect (unless the extension itself was unloaded) so provider events keep flowing.
    setTimeout(() => {
      if (chrome.runtime?.id && !port) getPort();
    }, 1000);
  });
  return port;
}

window.addEventListener("message", (event: MessageEvent) => {
  if (event.source !== window) return;
  const msg = event.data as InpageRequest;
  if (!msg || msg.source !== INPAGE_SOURCE || typeof msg.method !== "string") return;
  pendingIds.add(msg.id);
  syncKeepalive();
  try {
    getPort().postMessage({ id: msg.id, method: msg.method, params: msg.params });
  } catch {
    pendingIds.delete(msg.id);
    const out: ContentMessage = {
      source: CONTENT_SOURCE,
      kind: "response",
      id: msg.id,
      error: { code: USER_REJECTED, message: "Wallet is unavailable." },
    };
    window.postMessage(out, window.location.origin);
  }
});

// Eager connect so provider events (accountsChanged, disconnect) reach the page
// without waiting for the next request.
getPort();
