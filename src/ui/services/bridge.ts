/**
 * BridgeWalletService — the real implementation of the UI WalletService contract,
 * backed by the background service worker over the popup⇄background message bridge
 * (src/lib/messages.ts). This file is the ONE sanctioned chrome-coupled seam in
 * src/ui/services: only the extension popup entry (src/ui/popup-main.tsx) may
 * import it — the mock entry (src/ui/main.tsx) and Storybook never do.
 *
 * Capability honesty: features the background doesn't provide yet fail with a
 * clear ServiceError (rejected) or degrade to empty data — the screens already
 * render both. Current gaps, all noted inline: standalone account management,
 * custom networks, notifications, and the Kivuli account surface. Sends (XLM
 * and issued assets, plain or stealth), the activity feed, receive addresses
 * and passcode changes are wired.
 */

import {
  sendToBackground,
  type AccountBalances as BridgeBalances,
  type ActivityEntry,
  type Diagnostics,
  type ReceiveAddress,
  type SendEstimate,
  type SendSource,
  type ScannerState,
  type TokenInfo,
} from "../../lib/messages";
import {
  ENABLED_CHAINS,
  STELLAR_NETWORKS,
  activeStellarNetwork,
  horizonOverride,
  isStellarNetworkId,
  sorobanRpcOverride,
  type Settings as BridgeSettings,
} from "../../lib/config";
import { sidePanelSupported } from "../../lib/side-panel";
import { UI_PREFS_KEY } from "../../lib/ui-prefs";
import { userErrorFrom } from "../../lib/user-error";
import {
  ServiceError,
  type Account,
  type ActivityItem,
  type AddressBookEntry,
  type AssetBalance,
  type ChainKey,
  type FeeTier,
  type MetaAddressInfo,
  type Network,
  type NetworkInput,
  type NotificationItem,
  type PendingApproval,
  type Profile,
  type ReceiveIdentity,
  type ReceiveIdentityKind,
  type RecipientResolution,
  type ScannerSnapshot,
  type SendQuote,
  type SendRequest,
  type SendResult,
  type SessionInfo,
  type UiSettings,
  type VaultStatus,
  type WalletCapabilities,
  type WalletService,
} from "./types";

const CONTACTS_KEY = "kivuli:ui:contacts";
const PREFS_KEY = UI_PREFS_KEY;

/** UI-only preferences persisted popup-side; chain/scan settings live in the background. */
interface UiPrefs {
  theme: UiSettings["theme"];
  currency: UiSettings["currency"];
  hideBalances: boolean;
  showTestnetFiat: boolean;
  /** Developer options: render redacted technical error detail behind failures. */
  developerMode: boolean;
  notifyPayments: boolean;
  notifySecurity: boolean;
  notifyProduct: boolean;
}

const DEFAULT_PREFS: UiPrefs = {
  theme: "dark",
  currency: "USD",
  hideBalances: false,
  // Fiat renders only from REAL quotes (none exist in this build) — never a
  // synthetic rate; the toggle stays inert here.
  showTestnetFiat: false,
  // Technical error detail stays hidden until a developer asks for it.
  developerMode: false,
  // Notification delivery isn't wired in this build (capabilities.notifications:
  // false); the stored flags just persist the user's intent for when it is.
  notifyPayments: true,
  notifySecurity: true,
  notifyProduct: true,
};

/** Derived from the one built-in table the background reads (lib/config) — never
 *  list a network no flow in this build reaches. v1 is Stellar Testnet only. */
const NETWORKS: Network[] = STELLAR_NETWORKS.map(
  (n): Network => ({
    id: n.id,
    name: n.name,
    chain: "stellar",
    chainRef: n.networkPassphrase,
    rpcUrl: n.sorobanRpcUrl,
    currencySymbol: "XLM",
    explorerUrl: n.explorerUrl,
    kind: "builtin",
    testnet: n.testnet,
  }),
);

/**
 * Why a network switch must be refused, or null when it may proceed. With one
 * built-in network the only refusal left is a target this build doesn't know;
 * the shape stays so a second network row lands on an existing gate.
 */
export function networkSwitchBlocker(target: Network | undefined): string | null {
  if (!target) return "Network not found.";
  return null;
}

function unsupported(message: string): never {
  throw new ServiceError(message, "rejected");
}

/** Kivuli login/account surface: no server endpoints exist for this build yet. */
function notInThisBuild(): never {
  throw new ServiceError("Not available in this build yet", "internal");
}

/**
 * Map a bridge failure into the UI's structured error vocabulary.
 *
 * The background's popup channel classifies failures at the boundary and ships
 * `data.kivuliError` alongside the curated message; that structured code wins
 * whenever present, and the redacted raw detail rides into ServiceError.detail
 * for the developer-mode panel. The message sniffing below remains only for
 * popup-side throws that never crossed the bridge (chrome API failures, vault
 * copy like "Wrong password").
 */
function toServiceError(err: unknown): ServiceError {
  if (err instanceof ServiceError) return err;
  const message = err instanceof Error ? err.message : "The wallet service hit an unexpected error.";
  const classified = userErrorFrom(err);
  if (classified) {
    const detail = classified.raw || undefined;
    switch (classified.code) {
      case "offline":
      case "rpc-busy":
        return new ServiceError(message, "offline", detail);
      case "user-rejected":
        return new ServiceError(message, "rejected", detail);
      case "insufficient-funds":
      case "nonce-conflict":
      case "unknown":
        return new ServiceError(message, "internal", detail);
      case "none":
        return new ServiceError(message, sniffCode(message), detail);
    }
  }
  return new ServiceError(message, sniffCode(message));
}

/** Last-resort code inference from curated copy shapes. */
function sniffCode(message: string): ServiceError["code"] {
  const lower = message.toLowerCase();
  if (lower.includes("password")) return "invalid-password";
  if (lower.includes("locked")) return "unauthorized";
  if (lower.includes("not found") || lower.includes("expired") || lower.includes("missing"))
    return "not-found";
  // Deliberately NOT a bare "network" match: curated send copy talks about the
  // "network fee", and reading that as connectivity marked real refusals as
  // offline.
  if (lower.includes("fetch") || lower.includes("timeout") || lower.includes("timed out") || lower.includes("unreachable") || lower.includes("couldn't be reached"))
    return "offline";
  return "internal";
}

/**
 * The `token` param for the background send calls: undefined for XLM, the
 * "CODE:ISSUER" asset id for an issued asset (the UI's token assetIds ARE
 * asset ids). Anything else — a mock-service id, a foreign-chain id — names an
 * asset the background cannot move, refused here rather than deep inside a
 * signer.
 */
export function sendTokenParam(assetId: string): string | undefined {
  if (assetId === "xlm") return undefined;
  if (/^[A-Za-z0-9]{1,12}:G[A-Z2-7]{55}$/.test(assetId)) return assetId;
  throw new ServiceError("Only XLM and Stellar assets can be sent in this build.", "rejected");
}

/** "GBBD…3C21" — enough to tell two payments apart in a picker. */
function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/**
 * The one canonical meta-address form the background understands: bare hex,
 * 66 bytes (two compressed pubkeys). Returns null when this is not a
 * meta-address at all.
 */
export function normalizeMetaAddress(value: string): string | null {
  const bare = value.trim().replace(/^st:/, "");
  return /^0x[0-9a-fA-F]{132}$/.test(bare) ? bare : null;
}

/**
 * A minted receive address as the Receive screen wants it. The note is the whole
 * point of the redesign: this is a plain address, so nothing about the sender
 * has to be special.
 */
function toReceiveIdentity(entry: ReceiveAddress): ReceiveIdentity {
  return {
    kind: "one-time",
    qrValue: entry.address,
    display: entry.address,
    chain: "stellar",
    address: entry.address,
    note: "Anyone can pay this from any wallet or exchange. It's yours alone: money that lands here shows up in Kivuli.",
  };
}

export class BridgeWalletService implements WalletService {
  private listeners = new Set<() => void>();
  private accountsCache: Account[] = [];
  /** Serializes read-modify-write cycles on popup-side storage (prefs, contacts). */
  private storageLock: Promise<unknown> = Promise.resolve();

  constructor() {
    // Background-driven changes (alarm scans, auto-lock, approvals resolved in a
    // different window) all persist to chrome.storage — surface them as "changed"
    // so an open popup refreshes without its own writes. UiProvider debounces.
    chrome.storage.onChanged.addListener(() => this.emit());
  }

  async capabilities(): Promise<WalletCapabilities> {
    // Narrowed to what the background actually supports today — a gated-off
    // surface beats a choice that silently downgrades (ephemeral → persistent).
    return {
      ephemeralWallets: false,
      networkChoiceOnConnect: false,
      walletSend: true,
      standaloneAccounts: false,
      customNetworks: false,
      passwordChange: true,
      // No name service is wired: recipients are addresses or meta-addresses.
      ensResolution: false,
      activityFeed: true,
      // No Kivuli server endpoints exist yet — the onboarding flow runs its
      // local-vault variant (recovery phrase) instead of a login flow that
      // could only dead-end.
      kivuliLogin: false,
      localVault: true,
      notifications: false,
      // Feature-detected, not assumed: Chromium builds without chrome.sidePanel
      // load this extension fine and must simply not be offered the panel.
      sidePanel: sidePanelSupported(),
    };
  }

  on(_event: "changed", cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }

  private async call<T>(req: Parameters<typeof sendToBackground>[0]): Promise<T> {
    // Long-running calls (scan, sweep, PBKDF unlock) can outlive the ~30s SW idle
    // window — ping keepalive while waiting so the handler isn't killed mid-work.
    const keepalive = setInterval(() => {
      void sendToBackground({ type: "keepalive" }).catch(() => {});
    }, 15_000);
    try {
      return await sendToBackground<T>(req);
    } catch (err) {
      throw toServiceError(err);
    } finally {
      clearInterval(keepalive);
    }
  }

  private async write<T>(req: Parameters<typeof sendToBackground>[0]): Promise<T> {
    const result = await this.call<T>(req);
    this.emit();
    return result;
  }

  /** Run a popup-storage read-modify-write exclusively. */
  private locked<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.storageLock.then(fn, fn);
    this.storageLock = run.catch(() => {});
    return run;
  }

  // --- vault -------------------------------------------------------------------------

  getVaultStatus(): Promise<VaultStatus> {
    return this.call({ type: "vault:status" });
  }

  async createVault(password: string): Promise<void> {
    try {
      await this.call({ type: "vault:create", password });
    } catch (err) {
      // An initialized-but-unactivated vault (abandoned onboarding) blocks create;
      // it holds nothing the user could lose — reset it and retry once.
      const status = await this.getVaultStatus().catch(() => null);
      if (status?.initialized && !status.activated) {
        await this.call({ type: "vault:reset" });
        await this.call({ type: "vault:create", password });
      } else {
        throw err;
      }
    }
    // Background vault:create writes activated: false on purpose: the wallet
    // stays inert until the local flow's backup step calls confirmBackup().
    this.emit();
  }

  async unlock(password: string): Promise<void> {
    await this.write({ type: "vault:unlock", password });
  }

  async lock(): Promise<void> {
    await this.write({ type: "vault:lock" });
  }

  async changePassword(current: string, next: string): Promise<void> {
    await this.write({ type: "vault:changePassword", current, next });
  }

  async resetVault(): Promise<void> {
    // vault:erase handles activated wallets too (forgot-passcode / danger zone);
    // vault:reset would refuse them by design.
    await this.call({ type: "vault:erase" });
    // The background clears what it owns (vault, connections, tokens, scan state);
    // these two keys are popup-side, so nothing else would. Leaving them lets the
    // previous wallet's payment counterparties reappear inside a different wallet
    // restored afterwards — a cross-identity link in a privacy wallet, and a lie
    // told by the "everything in this browser is wiped" copy.
    await chrome.storage.local.remove([CONTACTS_KEY, PREFS_KEY]);
    this.emit();
  }

  // --- recovery phrase (capabilities.localVault) ---------------------------------------

  getRecoveryPhrase(): Promise<string[]> {
    return this.call({ type: "vault:recoveryPhrase" });
  }

  revealRecoveryPhrase(password: string): Promise<string[]> {
    return this.call({ type: "vault:revealPhrase", password });
  }

  revealAddressKey(password: string, accountId: string): Promise<string> {
    return this.call({ type: "keys:reveal", password, sourceId: accountId });
  }

  async importVault(recovery: string, password: string): Promise<void> {
    await this.write({ type: "vault:restore", recovery, password });
    // A restore replaces the identity. The background drops what it owns; these
    // two keys are popup-side, and leaving them would surface the previous
    // wallet's contacts inside the restored one — the same cross-identity link
    // resetVault clears them to avoid.
    await chrome.storage.local.remove([CONTACTS_KEY, PREFS_KEY]);
    this.emit();
  }

  async confirmBackup(): Promise<void> {
    await this.write({ type: "vault:confirmBackup" });
  }

  // --- session / identity (Kivuli account) ---------------------------------------------
  // No Kivuli server endpoints exist yet: every account call fails loudly and
  // capabilities() reports kivuliLogin: false so no screen offers these paths.

  async getSession(): Promise<SessionInfo> {
    notInThisBuild();
  }

  async startEmailSignIn(_email: string): Promise<void> {
    notInThisBuild();
  }

  async verifyEmailCode(_code: string): Promise<{ needsHandle: boolean }> {
    notInThisBuild();
  }

  async signInWithProvider(): Promise<{ needsHandle: boolean }> {
    notInThisBuild();
  }

  async checkHandle(_handle: string): Promise<{ available: boolean; suggestions: string[] }> {
    notInThisBuild();
  }

  async claimHandle(_handle: string): Promise<void> {
    notInThisBuild();
  }

  async signOut(): Promise<void> {
    notInThisBuild();
  }

  async getProfile(): Promise<Profile> {
    notInThisBuild();
  }

  // --- accounts ----------------------------------------------------------------------

  /**
   * Every address that holds money, as one list. Received payments belong here
   * as much as per-site wallets do: they are spendable, they carry a balance,
   * and a wallet that showed only its dApp wallets would report a balance of
   * zero to someone who had just been paid.
   */
  async listAccounts(): Promise<Account[]> {
    const sources = await this.call<SendSource[]>({ type: "send:sources" });
    this.accountsCache = sources.map((s) => ({
      id: s.id,
      origin: s.origin,
      label:
        s.kind === "site-wallet"
          ? hostLabel(s.origin ?? "")
          : `Payment · ${shortAddress(s.address)}`,
      address: s.address,
      chain: "stellar" as const,
      kind: s.kind === "site-wallet" ? ("dapp-persistent" as const) : ("standalone" as const),
      createdAt: s.receivedAt,
    }));
    return this.accountsCache;
  }

  async createAccount(): Promise<Account> {
    unsupported("Standalone wallets aren't available yet. Connect to a dApp to provision one.");
  }

  async renameAccount(): Promise<Account> {
    unsupported("Renaming isn't available yet; wallets are labeled by their site.");
  }

  async removeAccount(): Promise<void> {
    unsupported("Disconnect the site instead. Its wallet stays tied to your account and comes back when you reconnect.");
  }

  async disconnectDapp(origin: string): Promise<void> {
    await this.write({ type: "dapps:disconnect", origin });
  }

  // --- assets + activity ---------------------------------------------------------------

  async getBalances(accountId: string): Promise<AssetBalance[]> {
    const account = await this.requireAccount(accountId);
    const [balances, tokens] = await Promise.all([
      this.call<BridgeBalances>({ type: "balances:account", address: account.address }),
      this.call<TokenInfo[]>({ type: "tokens:list" }),
    ]);
    const out: AssetBalance[] = [
      {
        assetId: "xlm",
        symbol: "XLM",
        name: "Stellar Lumens",
        decimals: 7,
        amount: balances.native,
        fiatValue: null, // no real testnet quotes — the UI hides fiat when null
        change24hPct: null,
      },
    ];
    for (const token of tokens) {
      out.push({
        assetId: token.id,
        symbol: token.symbol,
        name: token.name,
        decimals: token.decimals,
        amount: balances.tokens[token.id] ?? "0",
        fiatValue: null,
        change24hPct: null,
        address: token.id,
      });
    }
    return out;
  }

  /**
   * One round trip for the whole send sheet: the background hydrates every
   * source's balances itself (payments from the scan cache, site wallets read
   * live), so a thousand-source wallet costs one message instead of ~3N.
   */
  async getSpendableBalances(): Promise<Record<string, AssetBalance[]>> {
    const [sources, tokens] = await Promise.all([
      this.call<SendSource[]>({ type: "send:spendables" }),
      this.call<TokenInfo[]>({ type: "tokens:list" }),
    ]);
    const meta = new Map(tokens.map((t) => [t.id, t]));
    const out: Record<string, AssetBalance[]> = {};
    for (const source of sources) {
      const assets: AssetBalance[] = [
        {
          assetId: "xlm",
          symbol: "XLM",
          name: "Stellar Lumens",
          decimals: 7,
          amount: source.balance ?? "0",
          fiatValue: null,
          change24hPct: null,
        },
      ];
      // Keyed by asset id ("CODE:ISSUER"); Horizon reports every trustline, so
      // assets the user never imported still show up here — named by code.
      for (const [assetId, token] of Object.entries(source.tokenBalances ?? {})) {
        const info = meta.get(assetId);
        assets.push({
          assetId,
          symbol: token.symbol,
          name: info?.name ?? token.symbol,
          decimals: token.decimals,
          amount: token.raw,
          fiatValue: null,
          change24hPct: null,
          address: assetId,
        });
      }
      out[source.id] = assets;
    }
    return out;
  }

  /**
   * The wallet's own record of what it did. There is no indexer behind this: a
   * send or a sweep is written when it happens, so anything the wallet did not
   * itself perform (a payment arriving, spending from a dApp) is not here.
   */
  async getActivity(): Promise<ActivityItem[]> {
    const entries = await this.call<ActivityEntry[]>({ type: "activity:list" });
    return entries.map((e) => ({
      id: e.id,
      kind: e.kind,
      status: e.status,
      chain: "stellar" as const,
      txHash: e.txHash,
      counterparty: e.counterparty,
      amount: e.amount,
      // Asset sends recorded their symbol and decimals at send time; entries
      // without them are XLM (including everything written before assets).
      decimals: e.tokenDecimals ?? 7,
      assetSymbol: e.tokenSymbol ?? "XLM",
      fiatValue: null,
      timestamp: e.timestamp,
      announcePending: e.announcePending,
    }));
  }

  async clearActivity(): Promise<void> {
    await this.write({ type: "activity:clear" });
  }

  async retryAnnouncements(): Promise<void> {
    await this.write<{ remaining: number }>({ type: "announce:retry" });
  }

  async getDiagnostics(): Promise<Diagnostics> {
    return this.call({ type: "diagnostics" });
  }

  importToken(assetId: string): Promise<TokenInfo> {
    return this.write({ type: "tokens:import", assetId });
  }

  async removeToken(assetId: string): Promise<void> {
    await this.write({ type: "tokens:remove", assetId });
  }

  // --- send / receive ------------------------------------------------------------------

  async resolveRecipient(input: string, _chain: ChainKey): Promise<RecipientResolution> {
    const trimmed = input.trim();
    // A meta-address arrives in two shapes and BOTH have to work: the `st:`
    // form other Opaque tooling prints, and the bare hex that Kivuli's own
    // Receive screen puts on the clipboard. Accepting only one of them made
    // "copy your meta-address" produce a string this wallet then refused.
    const meta = normalizeMetaAddress(trimmed);
    if (meta) {
      // A meta-address recipient is the private rail: nothing on-chain names them.
      return {
        input,
        status: "valid",
        kind: "meta-address",
        resolved: meta,
        privacy: "private",
        warnings: [],
      };
    }
    if (trimmed.startsWith("st:")) {
      return { input, status: "invalid", warnings: [], reason: "Incomplete meta-address." };
    }
    if (/^G[A-Z2-7]{55}$/.test(trimmed)) {
      // A plain G address is public on the recipient's side: the payment lands
      // where anyone watching that account can see it.
      return {
        input,
        status: "valid",
        kind: "address",
        resolved: trimmed,
        privacy: "public",
        warnings: [],
      };
    }
    // Muxed (M…) addresses encode an account + id pair this build's send rail
    // doesn't speak yet; a precise refusal beats "not a valid address".
    if (/^M[A-Z2-7]{68}$/.test(trimmed)) {
      return {
        input,
        status: "invalid",
        warnings: [],
        reason: "Muxed addresses are not supported yet.",
      };
    }
    return {
      input,
      status: "invalid",
      warnings: [],
      reason: "Enter a Stellar address (G…) or a meta-address.",
    };
  }

  async getSendQuote(request: SendRequest): Promise<SendQuote> {
    // XLM or an issued asset alike: the fee is always quoted in XLM (fees on
    // Stellar are native-only), and an asset quote's blocker is the
    // background's honest refusal when the source's XLM cannot cover it.
    const estimate = await this.call<SendEstimate>({
      type: "send:quote",
      sourceId: request.accountId,
      to: request.recipient,
      amount: request.amount,
      max: request.max,
      token: sendTokenParam(request.assetId),
    });
    return {
      request,
      fees: [
        {
          tier: "normal",
          fee: estimate.fee,
          fiatValue: null,
          // One tier on purpose: the fee is whatever the chain quotes, and
          // offering "fast/slow" choices Kivuli does not actually apply would be
          // the same theatre as a spending cap it never enforces.
          etaSeconds: 5,
        },
      ],
      blocker: estimate.blocker,
    };
  }

  async submitSend(request: SendRequest, _tier: FeeTier): Promise<SendResult> {
    // The token param is derived from assetId, never dropped: silently
    // discarding it once meant asking to send 50 USDC moved 50 XLM instead —
    // the worst possible way to be unfinished. sendTokenParam still refuses
    // any asset the background cannot move.
    const { txHash, amount } = await this.write<{ txHash: string; amount?: string }>({
      type: "send:submit",
      sourceId: request.accountId,
      to: request.recipient,
      amount: request.amount,
      max: request.max,
      token: sendTokenParam(request.assetId),
    });
    return { txHash, chain: "stellar", amount: amount ?? request.amount };
  }

  async getMetaAddress(): Promise<MetaAddressInfo> {
    const status = await this.call<VaultStatus>({ type: "vault:status" });
    if (!status.unlocked)
      throw new ServiceError("Unlock the wallet to see your meta-address.", "unauthorized");
    if (!status.metaAddress)
      // Unlocked but missing: the background failed to build the client. Carry
      // its reason through — on a first run this is the only place the user (or
      // the developer reading over their shoulder) learns what actually broke.
      throw new ServiceError(
        status.metaAddressError
          ? `Couldn't derive your meta-address: ${status.metaAddressError}`
          : "Couldn't derive your meta-address. Retry in a moment.",
        "internal",
      );
    // The meta-address itself is chain-agnostic; what this build can actually
    // scan and sweep is not, and that is what the caller is asking about.
    return { metaAddress: status.metaAddress, chains: [...ENABLED_CHAINS] };
  }

  /**
   * The address to hand out. This is a real, ordinary Stellar account (G
   * address) that any wallet or exchange can pay with a normal transfer — the
   * wallet minted it from its own seed, so it can also spend it, and the
   * background watches it by balance rather than waiting for an announcement
   * nobody sends.
   *
   * @handle and kivuli-name identities still hang off the Kivuli account, which
   * this build has no server for.
   */
  async getReceiveIdentity(kind: ReceiveIdentityKind): Promise<ReceiveIdentity> {
    if (kind !== "one-time") notInThisBuild();
    const entry = await this.call<ReceiveAddress>({ type: "receive:current" });
    return toReceiveIdentity(entry);
  }

  async refreshOneTimeAddress(_chain: ChainKey): Promise<ReceiveIdentity> {
    const entry = await this.write<ReceiveAddress>({ type: "receive:new" });
    return toReceiveIdentity(entry);
  }

  async checkReceiveAddress(address: string): Promise<{ funded: boolean }> {
    const result = await this.call<{ funded: boolean }>({ type: "receive:check", address });
    // A hit wrote a note in the background (storage.onChanged will also fire);
    // emit so Home and the inbox refresh without waiting on that round trip.
    if (result.funded) this.emit();
    return result;
  }

  // --- notifications (capabilities.notifications: false) -------------------------------

  async getNotifications(): Promise<NotificationItem[]> {
    notInThisBuild();
  }

  async markNotificationsRead(): Promise<void> {
    notInThisBuild();
  }

  // --- inbox ---------------------------------------------------------------------------

  async getInbox(): Promise<ScannerSnapshot> {
    const state = await this.call<ScannerState>({ type: "scanner:state" });
    return {
      outputs: state.outputs,
      lastScanAt: state.lastScanAt,
      scanning: state.scanning,
      error: state.error,
      dustFloor: state.dustFloor ?? null,
    };
  }

  async scanNow(): Promise<ScannerSnapshot> {
    const state = await this.write<ScannerState>({ type: "scanner:scanNow" });
    // runScan never throws — failures land in state.error. A user-initiated scan
    // that failed must fail here too, or "Scan complete" lies.
    if (state.error) throw new ServiceError(`Scan failed: ${state.error}`, "internal");
    return {
      outputs: state.outputs,
      lastScanAt: state.lastScanAt,
      scanning: state.scanning,
      error: state.error,
      dustFloor: state.dustFloor ?? null,
    };
  }

  async sweep(outputId: string, destination: string): Promise<{ txHash: string }> {
    // destination: an account id, or a pasted G address.
    const account =
      this.accountsCache.find((a) => a.id === destination) ??
      (await this.listAccounts().catch(() => [] as Account[])).find((a) => a.id === destination);
    const address = account ? account.address : destination;
    // Accept only address shapes this build can actually sweep to: a pasted
    // foreign-chain destination is a mistake to catch here, not a transaction
    // to attempt and fail deep inside the SDK.
    if (!/^G[A-Z2-7]{55}$/.test(address))
      throw new ServiceError("Sweep destination isn't a valid address.", "rejected");
    const result = await this.write<{ chain: string; tx: string }>({
      type: "funding:sweep",
      outputId,
      destination: address,
    });
    return { txHash: result.tx };
  }

  // --- approvals -----------------------------------------------------------------------

  listApprovals(): Promise<PendingApproval[]> {
    return this.call({ type: "approvals:list" });
  }

  async resolveApproval(
    id: string,
    approve: boolean,
    opts?: {
      accountId?: string;
      mode?: "persistent" | "ephemeral";
    },
  ): Promise<void> {
    // Consent must never silently downgrade: the background only provisions
    // persistent per-site wallets today, so an ephemeral election has to fail
    // loudly. (ConnectRequest hides the option via capabilities(); this is the
    // backstop.)
    if (approve && opts?.mode === "ephemeral")
      unsupported("One-time wallets aren't available yet. Choose the persistent option.");
    await this.write({ type: "approvals:resolve", id, approve });
  }

  // --- networks ------------------------------------------------------------------------

  /**
   * The networks this build will talk about: the active network always and
   * FIRST (screens that map chain → network must resolve to the one actually
   * in use). v1 ships exactly one built-in row (Stellar Testnet).
   */
  async listNetworks(): Promise<Network[]> {
    const activeId = await this.getActiveNetworkId();
    return [...NETWORKS].sort((a, b) => Number(b.id === activeId) - Number(a.id === activeId));
  }

  async addNetwork(_input: NetworkInput): Promise<Network> {
    unsupported("Custom networks aren't available: Kivuli ships a vetted built-in list.");
  }

  async removeNetwork(): Promise<void> {
    unsupported("Built-in networks can't be removed.");
  }

  async getActiveNetworkId(): Promise<string> {
    const settings = await this.call<BridgeSettings>({ type: "settings:get" });
    return activeStellarNetwork(settings).id;
  }

  /**
   * Switch the single active Stellar network. The background rebuilds its
   * client, drops the other network's scan view, and tells connected dApps the
   * network changed; the CONFIRMATION (notes/history are per-network) is the
   * calling screen's job — this is the enforcement layer, not the consent
   * layer. With one built-in network this is only ever a switch to itself, but
   * the wiring stays so a second network row lands on an existing gate.
   */
  async setActiveNetwork(id: string): Promise<void> {
    if (!isStellarNetworkId(id)) throw new ServiceError("Network not found.", "not-found");
    const blocker = networkSwitchBlocker(NETWORKS.find((n) => n.id === id));
    if (blocker) throw new ServiceError(blocker, "rejected");
    await this.write({ type: "settings:set", patch: { stellarNetworkId: id } });
  }

  // --- address book (popup-side persistence; no background support needed) -------------

  async listContacts(): Promise<AddressBookEntry[]> {
    const stored = (await chrome.storage.local.get(CONTACTS_KEY))[CONTACTS_KEY];
    return Array.isArray(stored) ? (stored as AddressBookEntry[]) : [];
  }

  saveContact(entry: Omit<AddressBookEntry, "id"> & { id?: string }): Promise<AddressBookEntry> {
    return this.locked(async () => {
      const contacts = await this.listContacts();
      let saved: AddressBookEntry;
      if (entry.id) {
        const i = contacts.findIndex((c) => c.id === entry.id);
        if (i < 0) throw new ServiceError("Contact not found.", "not-found");
        saved = { ...contacts[i], ...entry, id: entry.id };
        contacts[i] = saved;
      } else {
        saved = { ...entry, id: `ct-${Date.now().toString(36)}-${contacts.length}` };
        contacts.push(saved);
      }
      await chrome.storage.local.set({ [CONTACTS_KEY]: contacts });
      this.emit();
      return saved;
    });
  }

  removeContact(id: string): Promise<void> {
    return this.locked(async () => {
      const contacts = (await this.listContacts()).filter((c) => c.id !== id);
      await chrome.storage.local.set({ [CONTACTS_KEY]: contacts });
      this.emit();
    });
  }

  // --- settings ------------------------------------------------------------------------

  async getSettings(): Promise<UiSettings> {
    const [bridge, prefs] = await Promise.all([
      this.call<BridgeSettings>({ type: "settings:get" }),
      this.getPrefs(),
    ]);
    return {
      ...prefs,
      autoLockMinutes: bridge.autoLockMinutes,
      scanIntervalMinutes: bridge.scanIntervalMinutes,
      // The ACTIVE network's overrides — what the Advanced endpoint fields edit.
      sorobanRpcUrl: sorobanRpcOverride(bridge),
      horizonUrl: horizonOverride(bridge),
      openInSidePanel: bridge.openInSidePanel === true,
    };
  }

  updateSettings(patch: Partial<UiSettings>): Promise<UiSettings> {
    return this.locked(() => this.updateSettingsExclusive(patch));
  }

  private async updateSettingsExclusive(patch: Partial<UiSettings>): Promise<UiSettings> {
    // sorobanRpcUrl and horizonUrl pass through as-is; the background keys them
    // to the active network (settings.ts maps them into the per-network maps).
    const bridgeKeys = ["autoLockMinutes", "scanIntervalMinutes", "sorobanRpcUrl", "horizonUrl", "openInSidePanel"] as const;
    const bridgePatch: Record<string, unknown> = {};
    for (const key of bridgeKeys) if (key in patch) bridgePatch[key] = patch[key];
    if (Object.keys(bridgePatch).length > 0)
      await this.call({ type: "settings:set", patch: bridgePatch });

    const prefs = await this.getPrefs();
    const merged: UiPrefs = {
      theme: patch.theme ?? prefs.theme,
      currency: patch.currency ?? prefs.currency,
      hideBalances: patch.hideBalances ?? prefs.hideBalances,
      showTestnetFiat: patch.showTestnetFiat ?? prefs.showTestnetFiat,
      developerMode: patch.developerMode ?? prefs.developerMode,
      notifyPayments: patch.notifyPayments ?? prefs.notifyPayments,
      notifySecurity: patch.notifySecurity ?? prefs.notifySecurity,
      notifyProduct: patch.notifyProduct ?? prefs.notifyProduct,
    };
    const prefKeys = [
      "theme",
      "currency",
      "hideBalances",
      "showTestnetFiat",
      "developerMode",
      "notifyPayments",
      "notifySecurity",
      "notifyProduct",
    ] as const;
    const prefsChanged = prefKeys.some((key) => key in patch);
    if (prefsChanged) await chrome.storage.local.set({ [PREFS_KEY]: merged });

    this.emit();
    return this.getSettings();
  }

  // --- helpers -------------------------------------------------------------------------

  private async getPrefs(): Promise<UiPrefs> {
    const stored = (await chrome.storage.local.get(PREFS_KEY))[PREFS_KEY] as
      | Partial<UiPrefs>
      | undefined;
    // Merge key by key so stale keys from older builds (settings that no longer
    // exist) never ride a spread back into the UI. The next settings write also
    // drops them from storage, since updateSettings persists exactly the known
    // keys.
    const prefs = { ...DEFAULT_PREFS };
    if (stored) {
      for (const key of Object.keys(prefs) as (keyof UiPrefs)[]) {
        const value = stored[key];
        if (value !== undefined) (prefs as Record<string, unknown>)[key] = value;
      }
    }
    return prefs;
  }

  private async requireAccount(accountId: string): Promise<Account> {
    const cached = this.accountsCache.find((a) => a.id === accountId);
    if (cached) return cached;
    const account = (await this.listAccounts()).find((a) => a.id === accountId);
    if (!account) throw new ServiceError("Wallet not found.", "not-found");
    return account;
  }
}

function hostLabel(origin: string): string {
  try {
    return new URL(origin).hostname.replace(/^www\./, "");
  } catch {
    return origin;
  }
}
