/**
 * The injected Stellar provider (MAIN world). Holds nothing sensitive: every
 * request crosses window.postMessage to the isolated bridge, which relays to
 * the background.
 *
 * Surface: a Freighter-compatible API object at `window.kivuli`, and — ONLY
 * when no other wallet claimed it — `window.freighterApi`, so existing Stellar
 * dApps and Stellar Wallets Kit integrations that probe for the Freighter
 * module protocol can connect without a code change. Freighter itself is never
 * clobbered: if it is installed, it keeps its global and dApps see both
 * wallets through their own detection paths.
 */

import {
  CONTENT_SOURCE,
  INPAGE_SOURCE,
  type ContentMessage,
  type InpageRequest,
} from "../lib/messages";
import { rehydrateProviderError } from "../lib/errors";

type Listener = (...args: unknown[]) => void;

class KivuliTransport {
  #nextId = 1;
  #pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();
  #listeners = new Map<string, Set<Listener>>();

  constructor() {
    window.addEventListener("message", (event: MessageEvent) => {
      if (event.source !== window) return;
      const msg = event.data as ContentMessage;
      if (!msg || msg.source !== CONTENT_SOURCE) return;
      if (msg.kind === "response") {
        const entry = this.#pending.get(msg.id);
        if (!entry) return;
        this.#pending.delete(msg.id);
        if (msg.error) {
          entry.reject(rehydrateProviderError(msg.error));
        } else {
          entry.resolve(msg.result);
        }
      } else if (msg.kind === "event") {
        this.#emit(msg.event, msg.data);
      }
    });
  }

  request(method: string, params?: unknown): Promise<unknown> {
    const id = this.#nextId++;
    const payload: InpageRequest = { source: INPAGE_SOURCE, id, method, params };
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      window.postMessage(payload, window.location.origin);
    });
  }

  on(event: string, listener: Listener): void {
    let set = this.#listeners.get(event);
    if (!set) this.#listeners.set(event, (set = new Set()));
    set.add(listener);
  }

  off(event: string, listener: Listener): void {
    this.#listeners.get(event)?.delete(listener);
  }

  #emit(event: string, data: unknown): void {
    for (const listener of this.#listeners.get(event) ?? []) {
      try {
        listener(data);
      } catch {
        // Page listener errors are the page's problem.
      }
    }
  }
}

const transport = new KivuliTransport();

/**
 * Freighter's API resolves errors as VALUES ({ error }), not rejections — a
 * dApp written against @stellar/freighter-api destructures the result and
 * checks `.error`. Rejecting would crash those integrations, so every method
 * catches and folds the failure into the Freighter error shape.
 */
async function call<T extends object>(method: string, params?: unknown): Promise<T> {
  try {
    return (await transport.request(method, params)) as T;
  } catch (err) {
    const e = err as { code?: number; message?: string };
    return {
      error: {
        code: typeof e.code === "number" ? e.code : -1,
        message: e.message ?? "Request failed.",
      },
    } as unknown as T;
  }
}

interface SignOpts {
  networkPassphrase?: string;
  address?: string;
}

/** The Freighter-compatible wallet API. One per-origin account behind it all. */
const kivuliApi = Object.freeze({
  isKivuli: true as const,

  isConnected: () => call<{ isConnected: boolean }>("isConnected"),
  isAllowed: () => call<{ isAllowed: boolean }>("isAllowed"),
  setAllowed: () => call<{ isAllowed: boolean }>("setAllowed"),
  requestAccess: () => call<{ address: string }>("requestAccess"),
  getAddress: () => call<{ address: string }>("getAddress"),
  /** Freighter alias kept for pre-v3 dApps. */
  getPublicKey: async (): Promise<string> => {
    const res = await call<{ address?: string }>("getAddress");
    return res.address ?? "";
  },
  getNetwork: () =>
    call<{ network: string; networkPassphrase: string }>("getNetwork"),
  getNetworkDetails: () =>
    call<{
      network: string;
      networkUrl: string;
      networkPassphrase: string;
      sorobanRpcUrl?: string;
    }>("getNetworkDetails"),

  signTransaction: (xdr: string, opts?: SignOpts) =>
    call<{ signedTxXdr: string; signerAddress: string }>("signTransaction", { xdr, opts }),
  signMessage: (message: string, opts?: SignOpts) =>
    call<{ signedMessage: string; signerAddress: string }>("signMessage", { message, opts }),
  signAuthEntry: (entryXdr: string, opts?: SignOpts) =>
    call<{ signedAuthEntry: string; signerAddress: string }>("signAuthEntry", {
      entryXdr,
      opts,
    }),

  /**
   * Poll-based change watcher, mirroring Freighter's WatchWalletChanges. The
   * background also pushes accountsChanged/networkChanged events; this
   * exists for dApps that use the Freighter helper's polling contract.
   */
  on: (event: string, listener: Listener) => transport.on(event, listener),
  off: (event: string, listener: Listener) => transport.off(event, listener),
});

declare global {
  interface Window {
    kivuli?: unknown;
    freighterApi?: unknown;
  }
}

window.kivuli = kivuliApi;

// Claim the Freighter global ONLY if vacant. Freighter's content script also
// runs at document_start; whoever loses the race leaves the other in place,
// and dApps that support multiple wallets can always reach us at window.kivuli.
if (window.freighterApi === undefined) {
  window.freighterApi = kivuliApi;
}
