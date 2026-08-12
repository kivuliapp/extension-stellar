/**
 * The typed message protocol across all three trust zones:
 *
 *   page (inpage provider, MAIN world)  ⇄ window.postMessage ⇄  bridge (content script)
 *   bridge                              ⇄ chrome.runtime port ⇄  background service worker
 *   popup                               ⇄ chrome.runtime.sendMessage ⇄ background
 *
 * The inpage provider and the bridge are untrusted brokers: nothing here carries key
 * material, and the background derives `origin` exclusively from `sender` — never from
 * message payloads.
 */

import type { SerializedError } from "./errors";

// --- page ⇄ bridge (window.postMessage) ---------------------------------------------

export const INPAGE_SOURCE = "kivuli:inpage" as const;
export const CONTENT_SOURCE = "kivuli:content" as const;

export interface InpageRequest {
  source: typeof INPAGE_SOURCE;
  id: number;
  method: string;
  params?: unknown;
}

export type ContentMessage =
  | {
      source: typeof CONTENT_SOURCE;
      kind: "response";
      id: number;
      result?: unknown;
      error?: SerializedError;
    }
  | { source: typeof CONTENT_SOURCE; kind: "event"; event: ProviderEventName; data: unknown };

export type ProviderEventName =
  | "connect"
  | "disconnect"
  | "accountsChanged"
  | "networkChanged";

// --- bridge ⇄ background (runtime port) ----------------------------------------------

export const PROVIDER_PORT = "kivuli:provider" as const;

export interface PortRequest {
  id: number;
  method: string;
  params?: unknown;
}

export type PortMessage =
  | { kind: "response"; id: number; result?: unknown; error?: SerializedError }
  | { kind: "event"; event: ProviderEventName; data: unknown };

// --- popup ⇄ background (sendMessage) ------------------------------------------------

export interface PendingApproval {
  id: string;
  origin: string;
  createdAt: number;
  request:
    /**
     * `address` is the per-origin account this connection will actually use,
     * derived (deterministically, recording nothing) before the prompt is
     * raised. The prompt must show the real address: approving one address and
     * being handed another is the consent bug this approval layer exists to stop.
     */
    | {
        type: "connect";
        address: string;
        /**
         * Active network at prompt time ("Stellar Testnet") - what this site
         * will see when it connects. Optional because mock fixtures predate it.
         */
        networkName?: string;
      }
    | { type: "sign_message"; message: string; decoded: string }
    | { type: "sign_auth_entry"; entryXdr: string; summary: AuthEntrySummary }
    | { type: "sign_transaction"; xdr: string; insight: TxInsight };
}

/** One operation of a transaction, summarized for the approval prompt. */
export interface OperationSummary {
  kind:
    | "payment"
    | "createAccount"
    | "pathPayment"
    | "changeTrust"
    | "accountMerge"
    | "setOptions"
    | "manageData"
    | "invokeContract"
    | "other";
  /** Human line: "Send 5 XLM to GABC…WXYZ". Always present, even for `other`. */
  label: string;
  destination?: string;
  /** "XLM" for native, else the asset code. */
  assetCode?: string;
  assetIssuer?: string;
  /** Stroops for XLM, raw units for other assets, decimal string. */
  amount?: string;
  /** Soroban invocations: which contract, which function. */
  contractId?: string;
  functionName?: string;
  /**
   * Operations that can take over or drain the account outright: accountMerge,
   * setOptions touching signers or thresholds, sponsorship transfers. The
   * prompt renders these with a hard warning, not a neutral row.
   */
  dangerous?: boolean;
}

/** What decode.ts could establish about a transaction before the user signs it. */
export interface TxInsight {
  /** Every operation, in order. Empty only when the XDR did not parse. */
  operations: OperationSummary[];
  /** Total transaction fee in stroops, decimal string. */
  fee: string;
  /** Attached memo, rendered verbatim when present. */
  memo?: string;
  /** The transaction's source account (G address). */
  sourceAccount: string;
  /**
   * The transaction's source is NOT the per-origin account this site
   * connected as. The prompt warns: the site is asking this wallet to sign
   * for an account it was never granted.
   */
  sourceMismatch?: boolean;
  /**
   * Balance of the signing account at quote time (stroops), best-effort.
   * Present only when the read answered: the affordability warning never
   * runs on invented numbers.
   */
  balance?: string;
  /** Fee plus XLM leaving the account (stroops). Set together with balance. */
  required?: string;
  /** True when balance < required: the prompt warns and gates approval. */
  insufficientFunds?: boolean;
  /** True when the XDR failed to parse: "cannot decode - sign at your own risk". */
  undecodable: boolean;
}

/** Soroban authorization entry summary for the approval prompt. */
export interface AuthEntrySummary {
  /** Contract being authorized, when the entry names one. */
  contractId?: string;
  functionName?: string;
  /** How many nested invocations this one signature authorizes. */
  invocationCount: number;
  /** The entry parsed but its invocation tree is not summarizable. */
  undecodable?: boolean;
}

export interface DappEntry {
  origin: string;
  mode: "persistent";
  address: string;
  connectedAt: number;
}

/** A listed asset's balance sitting at a note's address, ready to render. */
export interface NoteTokenBalance {
  symbol: string;
  decimals: number;
  /** Raw asset units, decimal string. */
  raw: string;
}

export interface ScannedOutput {
  /** Stable identifier: `${chain}:${stealthAddress}` — keyed by address, not
   *  tx, because one address can be announced or paid repeatedly. */
  id: string;
  chain: "stellar";
  source: "native";
  /** The one-time Stellar account (G address) only this wallet can spend. */
  stealthAddress: string;
  txHash: string;
  /** XLM balance in stroops as decimal string; null until read. */
  balance: string | null;
  /**
   * Non-native asset money found at this address, keyed by asset id
   * ("CODE:ISSUER"). Money that arrived as an issued asset must still be
   * SEEN, even though this build's sweep moves only XLM; only positive
   * balances are recorded.
   */
  tokenBalances?: Record<string, NoteTokenBalance>;
  /** Set once the output has been swept (kept for history, greyed in UI). */
  sweptTo?: string;
  discoveredAt: number;
}

/**
 * A receive address the wallet minted for itself. Ordinary senders pay it like
 * any other Stellar account; the wallet can still spend it because it derived
 * the ephemeral secret (from the seed, so a restore regenerates it).
 */
export interface ReceiveAddress {
  /** Position on the seed-derived ladder — what makes it recoverable. */
  index: number;
  address: string;
  /** Compressed ephemeral pubkey (hex): all `sweep()` needs to reconstruct the key. */
  ephemeralPublicKey: string;
  createdAt: number;
  /** Something has arrived here, so it is no longer offered as "fresh". */
  used: boolean;
}

/**
 * One line of the local history. Mirrors the UI's ActivityItem, minus the fields
 * only a priced, indexed backend could fill.
 */
export interface ActivityEntry {
  id: string;
  kind: "send" | "receive" | "sweep";
  status: "pending" | "confirmed" | "failed";
  chain: "stellar";
  /** Stellar network it happened on ("testnet"). */
  networkId?: string;
  txHash: string;
  /** Where it went, or where it came from. */
  counterparty?: string;
  /** Raw units — stroops for XLM entries, the asset's smallest unit when
   *  `tokenSymbol` is set. */
  amount?: string;
  /** Issued-asset sends: the asset's code, recorded at send time so the
   *  history can name it even after the asset is removed from the list. */
  tokenSymbol?: string;
  /** Issued-asset sends: the asset's decimals, for rendering `amount`. */
  tokenDecimals?: number;
  /** Stealth sends: the one-time account the transfer funded — the join key to
   *  the pending-announcement record behind `announcePending`. */
  stealthAddress?: string;
  /**
   * Stealth sends only, computed at read time: the transfer is out but the
   * announcement that lets the recipient FIND it has not landed yet. The
   * background keeps retrying on every scan tick; surfaced so the history can
   * say so instead of pretending the payment is fully delivered.
   */
  announcePending?: boolean;
  timestamp: number;
}

/** Somewhere money can be sent FROM: a received payment, or a per-site wallet. */
export interface SendSource {
  id: string;
  kind: "payment" | "site-wallet";
  address: string;
  /** XLM balance in stroops; null when it has to be read live (site wallets;
   *  `send:spendables` fills it). */
  balance: string | null;
  /**
   * Listed-asset money at this source, keyed by asset id ("CODE:ISSUER").
   * Payments carry it from the scan cache for free; site wallets get it read
   * live by `send:spendables` only, so the cheap `send:sources` stays cheap.
   */
  tokenBalances?: Record<string, NoteTokenBalance>;
  origin?: string;
  receivedAt: number;
}

/** What a send would cost, and why it cannot happen when it cannot. */
export interface SendEstimate {
  /** Fee in stroops — always XLM, fees on Stellar are native-only. */
  fee: string;
  /** The source's XLM balance in stroops (what pays the fee). */
  balance: string;
  /** What "send everything" from this source means: balance minus fee minus
   *  the account's minimum reserve for XLM. */
  maxSendable: string;
  blocker?: string;
}

/**
 * A snapshot of what the wallet believes about itself: enough to explain a stuck
 * scan or an empty inbox without a debugger, and deliberately free of anything
 * that would turn a support paste into a privacy leak — no addresses, no
 * counterparties, no amounts.
 */
export interface Diagnostics {
  version: string;
  vault: { initialized: boolean; unlocked: boolean; activated: boolean };
  scan: {
    lastScanAt: number | null;
    scanning: boolean;
    error: string | null;
    nextFromLedger: string | null;
    noteCount: number;
  };
  receive: { addressCount: number; nextIndex: number; unusedCount: number };
  connections: number;
  importedTokens: number;
  activityEntries: number;
  settings: { scanIntervalMinutes: number; autoLockMinutes: number; customRpc: boolean };
  /** Active Stellar network id ("testnet"). */
  network: string;
  chains: string[];
}

export interface ScannerState {
  outputs: ScannedOutput[];
  lastScanAt: number | null;
  scanning: boolean;
  error: string | null;
  /**
   * Stroops a note must hold to move at all: the account's minimum reserve
   * plus a transaction fee. Below it a note cannot pay for its own sweep —
   * which is also what an already-swept address looks like, since the sweep
   * leaves the base reserve behind.
   */
  dustFloor?: string | null;
}

/** An issued asset shown in the Assets tab: curated or user-imported. */
export interface TokenInfo {
  /** Canonical id: "CODE:ISSUER". */
  id: string;
  code: string;
  issuer: string;
  symbol: string;
  name: string;
  decimals: number;
}

export interface AccountBalances {
  /** Stroops, decimal string. */
  native: string;
  /** asset id ("CODE:ISSUER") -> raw units, decimal string. */
  tokens: Record<string, string>;
}

export type PopupRequest =
  | { type: "vault:status" }
  | { type: "vault:create"; password: string }
  | { type: "vault:confirmBackup" }
  | { type: "vault:unlock"; password: string }
  | { type: "vault:lock" }
  | { type: "vault:restore"; recovery: string; password: string }
  | { type: "vault:recoveryPhrase" }
  | { type: "vault:revealPhrase"; password: string }
  /**
   * Reveal one funded address's secret key (Settings → Security & privacy).
   * Same contract as vault:revealPhrase: the passcode is re-verified against the
   * vault blob and the check shares unlock's attempt counter. The key is derived
   * on demand from the source id (a note's reconstructed stealth key, or a
   * connected site's per-origin key) and never stored.
   */
  | { type: "keys:reveal"; password: string; sourceId: string }
  | { type: "vault:reset" }
  /** Erase the wallet outright (activated included): forgot-password / danger zone. */
  | { type: "vault:erase" }
  | { type: "approvals:list" }
  | { type: "approvals:resolve"; id: string; approve: boolean }
  | { type: "dapps:list" }
  | { type: "dapps:disconnect"; origin: string }
  /** The address to show on Receive (fresh, or the last unused one). */
  | { type: "receive:current" }
  /** Hand out a new address even though the current one is untouched. */
  | { type: "receive:new" }
  /** Targeted balance check of one ladder address (Receive-screen fast poll). */
  | { type: "receive:check"; address: string }
  | { type: "send:sources" }
  /** Every source with balances HYDRATED (site-wallet native + asset reads):
   *  one round trip for the whole send sheet instead of three per source. */
  | { type: "send:spendables" }
  /** `max` marks a send-everything request: submit re-clamps the amount against
   *  fresh fees and reserves (downward only) instead of failing on a stale
   *  quote. `token` is an asset id ("CODE:ISSUER"); `amount` is then the
   *  asset's raw units and the fee stays XLM-side. */
  | { type: "send:quote"; sourceId: string; to: string; amount: string; max?: boolean; token?: string }
  | { type: "send:submit"; sourceId: string; to: string; amount: string; max?: boolean; token?: string }
  | { type: "activity:list" }
  | { type: "activity:clear" }
  /** Retry every stuck announcement now; resolves with how many remain stuck. */
  | { type: "announce:retry" }
  /** Read-only diagnostics for Settings → State logs. */
  | { type: "diagnostics" }
  | { type: "vault:changePassword"; current: string; next: string }
  | { type: "scanner:state" }
  | { type: "scanner:scanNow" }
  | { type: "funding:sweep"; outputId: string; destination: string }
  | { type: "tokens:list" }
  | { type: "tokens:import"; assetId: string }
  | { type: "tokens:remove"; assetId: string }
  | { type: "balances:account"; address: string }
  | { type: "settings:get" }
  | { type: "settings:set"; patch: Record<string, unknown> }
  /** No-op that resets the SW idle timer while an approval or request is pending. */
  | { type: "keepalive" };

export interface VaultStatus {
  initialized: boolean;
  unlocked: boolean;
  /** Backup confirmed; wallet fully active. */
  activated: boolean;
  metaAddress?: string;
  /**
   * Why `metaAddress` is missing on an unlocked vault. Deriving it is the first
   * thing that builds the Opaque client — key derivation and config resolution
   * run there — so this is usually the only report a first-run failure gets.
   * Swallowing it leaves a permanent generic error with nothing to diagnose.
   */
  metaAddressError?: string;
}

export interface PopupResponse {
  ok: boolean;
  result?: unknown;
  error?: SerializedError;
}

export function sendToBackground<T = unknown>(req: PopupRequest): Promise<T> {
  return chrome.runtime.sendMessage(req).then((res: PopupResponse) => {
    if (!res) throw new Error("No response from background");
    if (!res.ok) throw Object.assign(new Error(res.error?.message ?? "Request failed"), res.error);
    return res.result as T;
  });
}
