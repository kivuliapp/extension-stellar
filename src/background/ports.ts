/**
 * Registry of open dApp provider ports, keyed by origin. Owned here (not in the
 * SW entry) so any background module that must announce a provider event - the
 * settings path broadcasting chainChanged, the handler answering one origin -
 * reaches the same ports without importing the entry point.
 *
 * Ports live in SW memory only: a killed service worker drops them, and the
 * content-script bridge reconnects on its own (src/content/bridge.ts).
 */

import type { PortMessage, ProviderEventName } from "../lib/messages";

const portsByOrigin = new Map<string, Set<chrome.runtime.Port>>();

export function addProviderPort(origin: string, port: chrome.runtime.Port): void {
  let ports = portsByOrigin.get(origin);
  if (!ports) portsByOrigin.set(origin, (ports = new Set()));
  ports.add(port);
}

export function removeProviderPort(origin: string, port: chrome.runtime.Port): void {
  const ports = portsByOrigin.get(origin);
  if (!ports) return;
  ports.delete(port);
  if (ports.size === 0) portsByOrigin.delete(origin);
}

/** Origins with at least one open provider port (connected or not). */
export function portOrigins(): string[] {
  return [...portsByOrigin.keys()];
}

export function broadcastToOrigin(
  origin: string,
  event: ProviderEventName,
  data: unknown,
): void {
  const ports = portsByOrigin.get(origin);
  if (!ports) return;
  const msg: PortMessage = { kind: "event", event, data };
  for (const port of ports) port.postMessage(msg);
}
