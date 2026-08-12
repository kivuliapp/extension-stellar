/**
 * UI-layer service contract. The interface is a superset of the real popup⇄background
 * bridge (src/lib/messages.ts) so that wiring the finished UI to the service worker is a
 * swap of implementations, not a redesign:
 *
 *  - Types imported from lib/messages.ts are ALREADY BACKED by the real background.
 *  - Types defined here (activity, networks, address book, fiat, send quotes) are
 *    UI-phase constructs that the background will grow into or that stay client-side.
 *
 * Everything is async and instance-scoped; no singletons — Storybook mounts many
 * isolated instances.
 */

import type {
  Diagnostics,
  NoteTokenBalance,
  PendingApproval,
  ScannedOutput,
  TokenInfo,
  VaultStatus,
} from "../../lib/messages";

export type { Diagnostics, NoteTokenBalance, PendingApproval, ScannedOutput, TokenInfo, VaultStatus };
export type { AuthEntrySummary, OperationSummary, TxInsight } from "../../lib/messages";

/** Mock behavior profile — drives the global-states showcase and story variants. */
export type Scenario = "default" | "empty" | "slow" | "error" | "offline";

export type ChainKey = "stellar";

export type AccountKind = "dapp-persistent" | "dapp-ephemeral" | "standalone";

/**
 * An Kivuli account. Unlike a generic wallet, accounts are (mostly) provisioned
 * per dApp origin: each is an unlinkable wallet derived for that origin.
 */
export interface Account {
  id: string;
  /** dApp origin this wallet is bound to; absent for standalone accounts. */
  origin?: string;
  label: string;
  address: string;
  chain: ChainKey;
  kind: AccountKind;
  createdAt: number;
}

export interface AssetBalance {
  assetId: string;
  symbol: string;
  name: string;
  decimals: number;
  /** Raw units as decimal string (stroops for XLM / issued-asset units). */
  amount: string;
  /** Fiat value in the user's display currency; null when no quote exists (testnet). */
  fiatValue: number | null;
  change24hPct: number | null;
  /** Issued-asset id ("CODE:ISSUER") when applicable (drives icons + explorer links). */
  address?: string;
}

export type ActivityKind =
  | "send"
  | "receive"
  | "sweep"
  | "approve"
  | "contract"
  | "swap"
  /** Auto-shield: funds moved to the user's private balance (no counterparty/origin). */
  | "shield";
export type ActivityStatus = "pending" | "confirmed" | "failed";

export interface ActivityItem {
  id: string;
  kind: ActivityKind;
  status: ActivityStatus;
  chain: ChainKey;
  txHash: string;
  /** Counterparty address, origin, or meta-address — whatever is most meaningful. */
  counterparty?: string;
  amount?: string;
  decimals?: number;
  assetSymbol?: string;
  fiatValue?: number | null;
  timestamp: number;
  /** dApp origin that initiated it, when applicable. */
  origin?: string;
  accountId?: string;
  /**
   * Stealth sends only: the transfer is out but the announcement that lets the
   * recipient FIND the money has not landed. The wallet keeps retrying in the
   * background; the row must not pretend the payment is fully delivered.
   */
  announcePending?: boolean;
}

export interface Network {
  id: string;
  name: string;
  chain: ChainKey;
  /** SEP-0035 network passphrase — the Stellar analogue of a chain id. */
  chainRef: string;
  rpcUrl: string;
  currencySymbol: string;
  explorerUrl: string;
  kind: "builtin" | "custom";
  testnet: boolean;
}

export type NetworkInput = Omit<Network, "id" | "kind">;

export interface AddressBookEntry {
  id: string;
  label: string;
  address: string;
  chain: ChainKey;
  memo?: string;
}

export type RecipientKind = "address" | "handle" | "meta-address";

export interface RecipientResolution {
  input: string;
  status: "valid" | "invalid" | "not-found";
  kind?: RecipientKind;
  /** Resolved concrete destination (address or meta-address). */
  resolved?: string;
  /** private = recipient has a meta-address → end-to-end; public = raw address,
   *  visible on their side. */
  privacy?: "private" | "public";
  /** Friendly identity for review rows: "@jordan". */
  displayName?: string;
  /** Non-blocking cautions: new address, contract address, checksum fixed, … */
  warnings: string[];
  /** Blocking reason when status is invalid/not-found. */
  reason?: string;
}

export type FeeTier = "slow" | "normal" | "fast";

export interface SendRequest {
  accountId: string;
  assetId: string;
  /** Raw units, decimal string. */
  amount: string;
  recipient: string;
  recipientKind: RecipientKind;
  /**
   * Send-everything request. The amount above came from a quote's spendable
   * figure and may be minutes stale by submit; implementations re-clamp it
   * against a fresh balance and fee at broadcast, downward only, instead of
   * failing the whole send on fee drift.
   */
  max?: boolean;
}

export interface FeeOption {
  tier: FeeTier;
  /** Raw native units, decimal string. */
  fee: string;
  fiatValue: number | null;
  etaSeconds: number;
}

export interface SendQuote {
  request: SendRequest;
  fees: FeeOption[];
  /** Set when the quote already knows the send cannot succeed. */
  blocker?: string;
}

export interface SendResult {
  txHash: string;
  chain: ChainKey;
  /**
   * Raw units actually sent, when the implementation reports them. A MAX send
   * can broadcast slightly less than reviewed (the submit-time clamp), and the
   * Sent screen must echo the real figure.
   */
  amount?: string;
}

export interface MetaAddressInfo {
  /** The shareable stealth meta-address (chain-agnostic Kivuli encoding). */
  metaAddress: string;
  chains: ChainKey[];
}

// --- session / identity (Kivuli account) -----------------------------------------------

export type SessionState = "signed-out" | "signing-in" | "signed-in";

export interface SessionInfo {
  state: SessionState;
  email?: string;
  /** "@maya" (leading @ included in display helpers, stored bare). */
  handle?: string;
  /** "maya.kivuli.xyz" */
  kivuliName?: string;
}

export type SignInProvider = "google" | "apple" | "passkey";

export interface Profile {
  /** "maya" */
  handle: string;
  /** "maya.kivuli.xyz" */
  kivuliName: string;
  /** "pay.kivuli.xyz/maya" */
  payLink: string;
  metaAddress: string;
}

// --- receive ---------------------------------------------------------------------------

export type ReceiveIdentityKind = "handle" | "kivuli-name" | "one-time";

export interface ReceiveIdentity {
  kind: ReceiveIdentityKind;
  /** What the QR encodes (pay link, name, or concrete address). */
  qrValue: string;
  /** Human display line under the QR. */
  display: string;
  /** Concrete chain + address for one-time identities. */
  chain?: ChainKey;
  address?: string;
  /** Calm guidance line ("Anyone can pay this — …" / "Only send X on Y…"). */
  note: string;
}

// --- notifications ---------------------------------------------------------------------

export interface NotificationItem {
  id: string;
  type: "payment" | "security" | "product";
  title: string;
  body?: string;
  amountFiat?: number;
  timestamp: number;
  read: boolean;
}

export interface ScannerSnapshot {
  outputs: ScannedOutput[];
  lastScanAt: number | null;
  scanning: boolean;
  /** Stroops a note needs to move at all (reserve + fee); null until the first quote. */
  dustFloor?: string | null;
  /** Last scan failure, if any — a failed scan must never present as a completed one. */
  error?: string | null;
}

/**
 * What this service implementation actually supports. Screens gate optional
 * surfaces on these flags so the UI never offers a choice the backend silently
 * ignores (the ephemeral-wallet consent downgrade class of bug).
 */
export interface WalletCapabilities {
  /** Connect prompt may offer one-time (ephemeral) wallets. */
  ephemeralWallets: boolean;
  /** Connect prompt may offer a network choice. */
  networkChoiceOnConnect: boolean;
  /** Wallet-initiated sends (vs dApp-initiated only). */
  walletSend: boolean;
  /** Create/rename/remove standalone wallets. */
  standaloneAccounts: boolean;
  customNetworks: boolean;
  passwordChange: boolean;
  ensResolution: boolean;
  activityFeed: boolean;
  /** Kivuli account sign-in (email OTP / provider / passkey) + handle claiming. */
  kivuliLogin: boolean;
  /**
   * Device wallet secured by a 12-word recovery phrase: create with a backup
   * ceremony, import from a phrase, reveal the phrase behind the passcode.
   * The onboarding flow runs its local variant on this when kivuliLogin is off.
   */
  localVault: boolean;
  /** Notification center + notification preferences. */
  notifications: boolean;
  /**
   * This browser can host the wallet in Chrome's side panel. False hides the
   * open-in-panel affordance and the toolbar-mode setting — offering either on
   * a Chromium build without chrome.sidePanel would be a control that can only
   * dead-end.
   */
  sidePanel: boolean;
}

export interface UiSettings {
  theme: "dark" | "light" | "system";
  currency: "USD" | "EUR" | "GBP";
  hideBalances: boolean;
  autoLockMinutes: number;
  scanIntervalMinutes: number;
  /** Soroban RPC override for the ACTIVE network (per-network storage behind it). */
  sorobanRpcUrl?: string;
  /** Horizon REST override for the ACTIVE network (per-network storage behind it). */
  horizonUrl?: string;
  /** Toolbar click opens the side panel instead of the popup (capabilities.sidePanel). */
  openInSidePanel: boolean;
  /**
   * Show fiat next to TESTNET amounts when a quote exists. Real quotes only, on
   * any network: an amount with no quote renders without fiat — never a
   * synthetic rate dressed up as a price.
   */
  showTestnetFiat: boolean;
  /**
   * Developer options: show the redacted technical detail behind failures
   * (collapsible, secondary). The curated copy is always the primary line;
   * with this off the technical text renders nowhere.
   */
  developerMode: boolean;
  notifyPayments: boolean;
  notifySecurity: boolean;
  notifyProduct: boolean;
}

/** Structured failure every service call may reject with. */
export class ServiceError extends Error {
  constructor(
    message: string,
    readonly code:
      | "offline"
      | "unauthorized"
      | "invalid-password"
      | "not-found"
      | "rejected"
      | "internal",
    /**
     * Redacted technical detail behind the curated message, when one exists.
     * Rendered ONLY by developer-mode surfaces; the primary line is always
     * `message`.
     */
    readonly detail?: string,
  ) {
    super(message);
    this.name = "ServiceError";
  }
}

export interface WalletService {
  /** Static feature flags for this implementation — see WalletCapabilities. */
  capabilities(): Promise<WalletCapabilities>;

  // --- vault (device passcode; method names keep "password" for wiring compat) --------
  getVaultStatus(): Promise<VaultStatus>;
  createVault(password: string): Promise<void>;
  unlock(password: string): Promise<void>;
  lock(): Promise<void>;
  changePassword(current: string, next: string): Promise<void>;
  resetVault(): Promise<void>;

  // --- recovery phrase (capabilities.localVault) ---------------------------------------
  /** The 12 words of the just-created vault — onboarding backup step only (unlocked, pre-activation). */
  getRecoveryPhrase(): Promise<string[]>;
  /** Settings reveal: requires the passcode again even while unlocked (SRP-reveal contract). */
  revealRecoveryPhrase(password: string): Promise<string[]>;
  /** Restore a wallet from its phrase; activates immediately (the phrase IS the backup). */
  importVault(recovery: string, password: string): Promise<void>;
  /** Local create flow: flips the vault active after the user confirms the phrase backup. */
  confirmBackup(): Promise<void>;
  /**
   * Reveal one funded address's secret key (Settings → Security & privacy).
   * Same contract as revealRecoveryPhrase: the passcode is required again even
   * while unlocked and the check shares the unlock throttle. `accountId` is a
   * spendable source id (a received payment or a connected site's wallet); the
   * S… key is derived on demand and never stored.
   */
  revealAddressKey(password: string, accountId: string): Promise<string>;

  // --- session / identity (Kivuli account) ---------------------------------------------
  getSession(): Promise<SessionInfo>;
  /** Sends the 6-digit code. */
  startEmailSignIn(email: string): Promise<void>;
  verifyEmailCode(code: string): Promise<{ needsHandle: boolean }>;
  /** Opens a tab; resolves on return. */
  signInWithProvider(p: SignInProvider): Promise<{ needsHandle: boolean }>;
  checkHandle(handle: string): Promise<{ available: boolean; suggestions: string[] }>;
  /** Resolves when provisioning completes. */
  claimHandle(handle: string): Promise<void>;
  /** Keeps device data, ends the session. */
  signOut(): Promise<void>;
  getProfile(): Promise<Profile>;

  // --- accounts ----------------------------------------------------------------------
  listAccounts(): Promise<Account[]>;
  createAccount(input: { label: string; chain: ChainKey }): Promise<Account>;
  renameAccount(id: string, label: string): Promise<Account>;
  removeAccount(id: string): Promise<void>;
  disconnectDapp(origin: string): Promise<void>;

  // --- assets + activity ---------------------------------------------------------------
  getBalances(accountId: string): Promise<AssetBalance[]>;
  /**
   * Balances for EVERY spendable source in one call, keyed by account id.
   * The send sheet lists one row per funded (source, asset) pair; fetching
   * per-account balances N times cost ~3N round trips at a thousand sources.
   */
  getSpendableBalances(): Promise<Record<string, AssetBalance[]>>;
  getActivity(accountId?: string): Promise<ActivityItem[]>;
  /** Wipe the local history. Destructive: nothing reconstructs it. */
  clearActivity(): Promise<void>;
  /** Retry every stuck stealth-payment announcement now (announcePending rows). */
  retryAnnouncements(): Promise<void>;
  /** Counts and timestamps for Settings → State logs; never addresses or amounts. */
  getDiagnostics(): Promise<Diagnostics>;
  /** `assetId` is the canonical "CODE:ISSUER" form. */
  importToken(assetId: string): Promise<TokenInfo>;
  removeToken(assetId: string): Promise<void>;

  // --- send / receive ------------------------------------------------------------------
  resolveRecipient(input: string, chain: ChainKey): Promise<RecipientResolution>;
  getSendQuote(request: SendRequest): Promise<SendQuote>;
  submitSend(request: SendRequest, tier: FeeTier): Promise<SendResult>;
  getMetaAddress(): Promise<MetaAddressInfo>;
  getReceiveIdentity(kind: ReceiveIdentityKind, chain?: ChainKey): Promise<ReceiveIdentity>;
  refreshOneTimeAddress(chain: ChainKey): Promise<ReceiveIdentity>;
  /**
   * Live check of one of the wallet's own receive addresses, polled while the
   * Receive screen shows it so an incoming payment appears the moment it
   * lands. `funded: true` means money arrived and the note now exists; the
   * usual "changed" invalidation follows, so open screens refresh themselves.
   */
  checkReceiveAddress(address: string): Promise<{ funded: boolean }>;

  // --- notifications -------------------------------------------------------------------
  getNotifications(): Promise<NotificationItem[]>;
  markNotificationsRead(): Promise<void>;

  // --- inbox / funding -----------------------------------------------------------------
  getInbox(): Promise<ScannerSnapshot>;
  scanNow(): Promise<ScannerSnapshot>;
  /** destination: an Account id, or a raw G address (pasting a destination must work). */
  sweep(outputId: string, destination: string): Promise<{ txHash: string }>;

  // --- approvals (connect, tx confirm, signatures) -------------------------------------
  // Wiring note: PendingApproval sign payloads (sign_message / sign_auth_entry)
  // carry no signer address today, so the approval screens can't render a "Signing as"
  // identity line for them. The real background knows the per-origin wallet — attach it
  // to the approval payload when this layer is wired up.
  listApprovals(): Promise<PendingApproval[]>;
  resolveApproval(
    id: string,
    approve: boolean,
    opts?: {
      accountId?: string;
      /** Connect only: wallet lifetime for the new per-site wallet. */
      mode?: "persistent" | "ephemeral";
    },
  ): Promise<void>;

  // --- networks ------------------------------------------------------------------------
  listNetworks(): Promise<Network[]>;
  addNetwork(input: NetworkInput): Promise<Network>;
  removeNetwork(id: string): Promise<void>;
  getActiveNetworkId(): Promise<string>;
  setActiveNetwork(id: string): Promise<void>;

  // --- address book --------------------------------------------------------------------
  listContacts(): Promise<AddressBookEntry[]>;
  saveContact(entry: Omit<AddressBookEntry, "id"> & { id?: string }): Promise<AddressBookEntry>;
  removeContact(id: string): Promise<void>;

  // --- settings ------------------------------------------------------------------------
  getSettings(): Promise<UiSettings>;
  updateSettings(patch: Partial<UiSettings>): Promise<UiSettings>;

  /** Coarse invalidation: fired after any state-changing operation (incl. async tx confirmations). */
  on(event: "changed", cb: () => void): () => void;
}
