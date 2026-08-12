/**
 * MockWalletService — the interactive stand-in for the background service worker during
 * the UI phase. In-memory, deterministic, latency-simulated. Behavior rules screens can
 * rely on (documented, stable):
 *
 *  - unlock passcode: whatever createVault set; preset vaults use MOCK_PASSWORD.
 *  - sign-in: startEmailSignIn accepts any email; verifyEmailCode(MOCK_SIGNIN_CODE)
 *    succeeds, anything else fails with calm copy; the FIRST sign-in of a fresh
 *    account reports needsHandle. checkHandle("jordan") is taken (with suggestions);
 *    claimHandle takes ~1.2s (the Setting-up screen); signInWithProvider simulates a
 *    ~1.5s tab round-trip. signOut keeps device data.
 *  - resolveRecipient: G+55 base32 → valid; "@jordan" (HANDLE_FIXTURES) → handle
 *    with privacy "private"; meta-addresses (bare 0x hex or `st:`-prefixed) →
 *    meta-address; M… muxed addresses → a precise refusal.
 *  - refreshOneTimeAddress mints a new address each call; earlier ones stay valid.
 *  - submitSend: an amount whose decimal string ends in "13" fails at broadcast —
 *    use it to exercise the failure state. Sends confirm ~4s later (event: "changed").
 *  - scenarios: "slow" stretches latency; "error" rejects with internal errors;
 *    "offline" rejects with offline errors; "empty" starts as a fresh account.
 */

import {
  ACCOUNTS,
  ACTIVITY,
  APPROVAL_FIXTURES,
  BALANCES,
  CONTACTS,
  FIAT_RATES,
  HANDLE_FIXTURES,
  INBOX,
  MOCK_EMAIL,
  MOCK_META_ADDRESS,
  MOCK_PASSWORD,
  MOCK_PROFILE,
  MOCK_RECOVERY_WORDS,
  MOCK_SIGNIN_CODE,
  NETWORKS,
  NOTIFICATIONS,
  ONE_TIME_ADDRESSES,
  TAKEN_HANDLES,
} from "./fixtures";
import {
  ServiceError,
  type Account,
  type ActivityItem,
  type Diagnostics,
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
  type Scenario,
  type SendQuote,
  type SendRequest,
  type SendResult,
  type SessionInfo,
  type SessionState,
  type SignInProvider,
  type TokenInfo,
  type UiSettings,
  type VaultStatus,
  type WalletCapabilities,
  type WalletService,
} from "./types";

export type VaultPreset = "uninitialized" | "unactivated" | "locked" | "unlocked";

export interface MockOptions {
  scenario?: Scenario;
  /** Initial vault state; default "unlocked" for frictionless click-through. */
  vault?: VaultPreset;
  /** Initial Kivuli session; defaults to signed-in unless the vault is uninitialized. */
  session?: SessionState;
  /** Pre-queued approvals by fixture key (see APPROVAL_FIXTURES). */
  approvals?: (keyof typeof APPROVAL_FIXTURES)[];
  /** Capability overrides — e.g. { kivuliLogin: false } exercises the local-vault flow. */
  capabilities?: Partial<WalletCapabilities>;
}

const DEFAULT_SETTINGS: UiSettings = {
  theme: "dark",
  currency: "USD",
  hideBalances: false,
  autoLockMinutes: 30,
  scanIntervalMinutes: 2,
  showTestnetFiat: true,
  // On in the mock so stories exercise the technical-details panel.
  developerMode: true,
  notifyPayments: true,
  notifySecurity: true,
  notifyProduct: true,
  openInSidePanel: false,
};

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export class MockWalletService implements WalletService {
  readonly scenario: Scenario;

  private vault: { initialized: boolean; unlocked: boolean; activated: boolean };
  private password: string | null = null;
  private unlockFailures = 0;
  private capabilityOverrides: Partial<WalletCapabilities>;

  // Kivuli account session (@maya persona once signed in).
  private session: { state: SessionState; email?: string; handle?: string };
  /** Whether this account has ever claimed a handle — drives needsHandle. */
  private handleClaimed: boolean;
  private pendingEmail: string | null = null;

  private notifications: NotificationItem[];
  /** One-time receive addresses minted so far, newest last. Earlier ones stay valid. */
  private mintedOneTime: Record<ChainKey, string[]> = { stellar: [] };

  private accounts: Account[];
  private balances: Record<string, AssetBalance[]>;
  private activity: ActivityItem[];
  private inbox: ScannerSnapshot;
  private approvals: PendingApproval[];
  private networks: Network[];
  private activeNetworkId: string;
  private contacts: AddressBookEntry[];
  private settings: UiSettings = { ...DEFAULT_SETTINGS };
  private importedTokens: TokenInfo[] = [];

  private listeners = new Set<() => void>();
  private seq = 0;

  constructor(opts: MockOptions = {}) {
    this.scenario = opts.scenario ?? "default";
    this.capabilityOverrides = opts.capabilities ?? {};
    const empty = this.scenario === "empty";
    const vault = opts.vault ?? "unlocked";

    this.vault = {
      initialized: vault !== "uninitialized",
      activated: vault === "locked" || vault === "unlocked",
      unlocked: vault === "unlocked" || vault === "unactivated",
    };
    if (vault !== "uninitialized") this.password = MOCK_PASSWORD;

    // An uninitialized device starts signed out (fresh install); everything else
    // carries the signed-in @maya persona. Stories can override via opts.session.
    const sessionState = opts.session ?? (vault === "uninitialized" ? "signed-out" : "signed-in");
    this.session =
      sessionState === "signed-in"
        ? { state: "signed-in", email: MOCK_EMAIL, handle: MOCK_PROFILE.handle }
        : { state: sessionState };
    this.handleClaimed = sessionState === "signed-in";

    this.notifications = empty ? [] : clone(NOTIFICATIONS);

    // The empty persona keeps only the standalone Primary wallet, zeroed below.
    this.accounts = empty
      ? [clone(ACCOUNTS.find((a) => a.id === "acc-main")!)]
      : clone(ACCOUNTS);
    this.balances = empty
      ? { "acc-main": [{ ...clone(BALANCES["acc-main"][0]), amount: "0", fiatValue: 0 }] }
      : clone(BALANCES);
    this.activity = empty ? [] : clone(ACTIVITY);
    this.inbox = { outputs: empty ? [] : clone(INBOX), lastScanAt: Date.now() - 90_000, scanning: false };
    this.approvals = (opts.approvals ?? []).map((k) => clone(APPROVAL_FIXTURES[k]));
    this.networks = clone(NETWORKS);
    this.activeNetworkId = this.networks[0].id;
    this.contacts = empty ? [] : clone(CONTACTS);
  }

  // --- plumbing ------------------------------------------------------------------------

  async capabilities(): Promise<WalletCapabilities> {
    // The mock exercises every surface; the bridge narrows to what the background
    // has. Stories override per-flag (e.g. kivuliLogin: false → local-vault flow).
    return {
      ephemeralWallets: true,
      networkChoiceOnConnect: true,
      walletSend: true,
      standaloneAccounts: true,
      customNetworks: true,
      passwordChange: true,
      ensResolution: true,
      activityFeed: true,
      kivuliLogin: true,
      localVault: true,
      notifications: true,
      sidePanel: true,
      ...this.capabilityOverrides,
    };
  }

  on(_event: "changed", cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }

  private async step(kind: "read" | "write" = "read"): Promise<void> {
    if (this.scenario === "offline") {
      await sleep(600);
      throw new ServiceError("You appear to be offline. Check your connection and retry.", "offline");
    }
    if (this.scenario === "error") {
      await sleep(400);
      throw new ServiceError("The wallet service hit an unexpected error.", "internal");
    }
    const base = this.scenario === "slow" ? 2200 : kind === "write" ? 420 : 220;
    await sleep(base + Math.random() * 180);
  }

  private requireUnlocked(): void {
    if (!this.vault.unlocked) throw new ServiceError("Wallet is locked.", "unauthorized");
  }

  private id(prefix: string): string {
    return `${prefix}-${++this.seq}-${Date.now().toString(36)}`;
  }

  /** Dev/story hook (not part of WalletService): queue an approval prompt. */
  debugEnqueueApproval(key: keyof typeof APPROVAL_FIXTURES): PendingApproval {
    const approval = { ...clone(APPROVAL_FIXTURES[key]), id: this.id("apr"), createdAt: Date.now() };
    this.approvals.push(approval);
    this.emit();
    return approval;
  }

  // --- vault ---------------------------------------------------------------------------

  async getVaultStatus(): Promise<VaultStatus> {
    // Status must stay reachable in every scenario or the shell can't even mount.
    if (this.scenario !== "offline" && this.scenario !== "error") await this.step();
    return {
      initialized: this.vault.initialized,
      unlocked: this.vault.unlocked,
      activated: this.vault.activated,
      metaAddress: this.vault.unlocked ? MOCK_META_ADDRESS.metaAddress : undefined,
    };
  }

  async createVault(password: string): Promise<void> {
    await this.step("write");
    if (password.length < 8)
      throw new ServiceError("Your passcode needs at least 8 characters.", "invalid-password");
    this.password = password;
    // Login model (signed in): no backup ceremony — the passcode activates the
    // device. Local model (signed out): the vault stays inert until the backup
    // step calls confirmBackup, mirroring the real background's vault:create.
    const activated = this.session.state === "signed-in";
    this.vault = { initialized: true, unlocked: true, activated };
    this.emit();
  }

  async unlock(password: string): Promise<void> {
    await this.step("write");
    if (!this.vault.initialized) throw new ServiceError("No wallet exists yet.", "not-found");
    if (password !== this.password) {
      this.unlockFailures += 1;
      const wait = this.unlockFailures >= 3 ? ` Try again in ${Math.min(2 ** (this.unlockFailures - 3) * 5, 60)}s.` : "";
      throw new ServiceError(`That passcode isn't right.${wait}`, "invalid-password");
    }
    this.unlockFailures = 0;
    this.vault.unlocked = true;
    this.emit();
  }

  async lock(): Promise<void> {
    await this.step("write");
    this.vault.unlocked = false;
    this.emit();
  }

  async changePassword(current: string, next: string): Promise<void> {
    await this.step("write");
    this.requireUnlocked();
    if (current !== this.password)
      throw new ServiceError("Your current passcode isn't right.", "invalid-password");
    if (next.length < 8)
      throw new ServiceError("Your new passcode needs at least 8 characters.", "invalid-password");
    this.password = next;
    this.emit();
  }

  async resetVault(): Promise<void> {
    await this.step("write");
    this.vault = { initialized: false, unlocked: false, activated: false };
    this.password = null;
    // Clearing the device ends the session too; the account itself lives on, so a
    // later sign-in with the same email won't need a new handle.
    this.session = { state: "signed-out" };
    this.pendingEmail = null;
    this.emit();
  }

  // --- recovery phrase (capabilities.localVault) ---------------------------------------

  async getRecoveryPhrase(): Promise<string[]> {
    await this.step();
    this.requireUnlocked();
    return [...MOCK_RECOVERY_WORDS];
  }

  async revealRecoveryPhrase(password: string): Promise<string[]> {
    await this.step();
    if (!this.vault.initialized) throw new ServiceError("No wallet exists yet.", "not-found");
    if (password !== this.password)
      throw new ServiceError("That passcode isn't right.", "invalid-password");
    return [...MOCK_RECOVERY_WORDS];
  }

  async revealAddressKey(password: string, accountId: string): Promise<string> {
    await this.step();
    if (!this.vault.initialized) throw new ServiceError("No wallet exists yet.", "not-found");
    if (password !== this.password)
      throw new ServiceError("That passcode isn't right.", "invalid-password");
    // Deterministic per account so the reveal screen is stable across renders,
    // and obviously synthetic (a repeating pattern) so a Storybook key can
    // never be mistaken for a real S… secret.
    let h = 7;
    for (const c of accountId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let body = "";
    for (let i = 0; i < 55; i++) {
      h = (h * 31 + i) >>> 0;
      body += alphabet[h % 32];
    }
    return `S${body}`;
  }

  async importVault(recovery: string, password: string): Promise<void> {
    await this.step("write");
    // Parity with the background keyring: exactly 12 words (RECOVERY_WORD_COUNT).
    const words = recovery.trim().toLowerCase().split(/\s+/);
    if (words.length !== 12)
      throw new ServiceError(`Expected 12 words, got ${words.length}.`, "rejected");
    if (password.length < 8)
      throw new ServiceError("Your passcode needs at least 8 characters.", "invalid-password");
    this.password = password;
    // The phrase IS the backup — a restored wallet is active immediately.
    this.vault = { initialized: true, unlocked: true, activated: true };
    // A restore replaces the identity, so identity-scoped state goes with it —
    // the real bridge clears connections, tokens, scan cache, contacts and
    // prefs, and a mock that kept them would make QA pass on a state the
    // shipped build never produces.
    this.accounts = [];
    this.contacts = [];
    this.importedTokens = [];
    this.inbox = { outputs: [], lastScanAt: null, scanning: false, error: null };
    this.settings = { ...DEFAULT_SETTINGS };
    this.activity = [];
    this.notifications = [];
    this.approvals = [];
    this.emit();
  }

  async confirmBackup(): Promise<void> {
    await this.step("write");
    if (!this.vault.initialized) throw new ServiceError("No wallet exists yet.", "not-found");
    this.vault.activated = true;
    this.emit();
  }

  // --- session / identity (Kivuli account) ---------------------------------------------

  async getSession(): Promise<SessionInfo> {
    // Like getVaultStatus, the session must stay readable in every scenario or the
    // shell can't route at all.
    if (this.scenario !== "offline" && this.scenario !== "error") await this.step();
    const { state, email, handle } = this.session;
    return {
      state,
      email,
      handle,
      kivuliName: handle ? `${handle}.kivuli.xyz` : undefined,
    };
  }

  async startEmailSignIn(email: string): Promise<void> {
    await this.step("write");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      throw new ServiceError("That doesn't look like an email address.", "rejected");
    this.pendingEmail = email.trim();
    this.session = { ...this.session, state: "signing-in" };
    this.emit();
  }

  async verifyEmailCode(code: string): Promise<{ needsHandle: boolean }> {
    await this.step("write");
    if (code.trim() !== MOCK_SIGNIN_CODE)
      throw new ServiceError(
        "That code didn't match. Check the newest email we sent and try again.",
        "invalid-password",
      );
    return this.completeSignIn(this.pendingEmail ?? MOCK_EMAIL);
  }

  async signInWithProvider(p: SignInProvider): Promise<{ needsHandle: boolean }> {
    if (this.scenario === "offline" || this.scenario === "error") await this.step("write");
    // Simulated tab round-trip (~1.5s).
    this.session = { ...this.session, state: "signing-in" };
    this.emit();
    await sleep(this.scenario === "slow" ? 3000 : 1500);
    const email = p === "apple" ? "maya@icloud.com" : p === "google" ? "maya@gmail.com" : MOCK_EMAIL;
    return this.completeSignIn(email);
  }

  /** Shared tail of every sign-in path: first-timers still owe a handle. */
  private completeSignIn(email: string): { needsHandle: boolean } {
    const needsHandle = !this.handleClaimed;
    this.session = needsHandle
      ? { state: "signing-in", email }
      : { state: "signed-in", email, handle: this.session.handle ?? MOCK_PROFILE.handle };
    this.pendingEmail = null;
    this.emit();
    return { needsHandle };
  }

  async checkHandle(handle: string): Promise<{ available: boolean; suggestions: string[] }> {
    await this.step();
    const bare = handle.trim().replace(/^@/, "").toLowerCase();
    const taken = TAKEN_HANDLES[bare];
    return taken ? { available: false, suggestions: [...taken] } : { available: true, suggestions: [] };
  }

  async claimHandle(handle: string): Promise<void> {
    await this.step("write");
    const bare = handle.trim().replace(/^@/, "").toLowerCase();
    if (TAKEN_HANDLES[bare])
      throw new ServiceError(`@${bare} was taken just now. Pick another.`, "rejected");
    // Provisioning delay — the Setting-up screen (~1.2s on top of base latency).
    await sleep(this.scenario === "slow" ? 2400 : 1200);
    this.handleClaimed = true;
    this.session = { state: "signed-in", email: this.session.email ?? MOCK_EMAIL, handle: bare };
    this.emit();
  }

  async signOut(): Promise<void> {
    await this.step("write");
    // Ends the session but keeps device data; the vault locks behind it.
    this.session = { ...this.session, state: "signed-out" };
    this.vault.unlocked = false;
    this.pendingEmail = null;
    this.emit();
  }

  async getProfile(): Promise<Profile> {
    await this.step();
    if (this.session.state !== "signed-in")
      throw new ServiceError("Sign in to see your profile.", "unauthorized");
    const handle = this.session.handle ?? MOCK_PROFILE.handle;
    return {
      handle,
      kivuliName: `${handle}.kivuli.xyz`,
      payLink: `pay.kivuli.xyz/${handle}`,
      metaAddress: MOCK_PROFILE.metaAddress,
    };
  }

  // --- accounts ------------------------------------------------------------------------

  async listAccounts(): Promise<Account[]> {
    await this.step();
    this.requireUnlocked();
    return clone(this.accounts);
  }

  async createAccount(input: { label: string; chain: ChainKey }): Promise<Account> {
    await this.step("write");
    this.requireUnlocked();
    const account: Account = {
      id: this.id("acc"),
      label: input.label,
      chain: input.chain,
      kind: "standalone",
      address: randStellarAddress(),
      createdAt: Date.now(),
    };
    this.accounts.push(account);
    this.balances[account.id] = [
      {
        assetId: "xlm",
        symbol: "XLM",
        name: "Stellar Lumens",
        decimals: 7,
        amount: "0",
        fiatValue: 0,
        change24hPct: null,
      },
    ];
    this.emit();
    return clone(account);
  }

  async renameAccount(id: string, label: string): Promise<Account> {
    await this.step("write");
    const account = this.accounts.find((a) => a.id === id);
    if (!account) throw new ServiceError("Account not found.", "not-found");
    account.label = label;
    this.emit();
    return clone(account);
  }

  async removeAccount(id: string): Promise<void> {
    await this.step("write");
    const account = this.accounts.find((a) => a.id === id);
    if (!account) throw new ServiceError("Account not found.", "not-found");
    if (account.kind !== "standalone")
      throw new ServiceError("Disconnect the dApp instead of deleting its wallet.", "rejected");
    this.accounts = this.accounts.filter((a) => a.id !== id);
    this.emit();
  }

  async disconnectDapp(origin: string): Promise<void> {
    await this.step("write");
    this.accounts = this.accounts.filter((a) => a.origin !== origin);
    this.emit();
  }

  // --- assets + activity ---------------------------------------------------------------

  async getBalances(accountId: string): Promise<AssetBalance[]> {
    await this.step();
    this.requireUnlocked();
    return clone(this.balances[accountId] ?? []);
  }

  async getSpendableBalances(): Promise<Record<string, AssetBalance[]>> {
    await this.step();
    this.requireUnlocked();
    return Object.fromEntries(
      this.accounts.map((a) => [a.id, clone(this.balances[a.id] ?? [])]),
    );
  }

  async clearActivity(): Promise<void> {
    await this.step("write");
    this.requireUnlocked();
    this.activity = [];
    this.emit();
  }

  async retryAnnouncements(): Promise<void> {
    // The mock has no announcement rail; the retry simply "succeeds" by
    // clearing any fixture rows that were flagged as not-yet-announced.
    await this.step("write");
    this.requireUnlocked();
    for (const item of this.activity) delete item.announcePending;
    this.emit();
  }

  async getDiagnostics(): Promise<Diagnostics> {
    await this.step();
    return {
      version: "0.0.0-mock",
      vault: { ...this.vault },
      scan: {
        lastScanAt: this.inbox.lastScanAt,
        scanning: this.inbox.scanning,
        error: this.inbox.error ?? null,
        nextFromLedger: "800000",
        noteCount: this.inbox.outputs.length,
      },
      receive: { addressCount: 3, nextIndex: 3, unusedCount: 1 },
      connections: this.accounts.filter((a) => a.origin).length,
      importedTokens: this.importedTokens.length,
      activityEntries: this.activity.length,
      settings: { scanIntervalMinutes: 2, autoLockMinutes: 30, customRpc: false },
      network: this.activeNetworkId,
      chains: ["stellar"],
    };
  }

  async getActivity(accountId?: string): Promise<ActivityItem[]> {
    await this.step();
    this.requireUnlocked();
    const items = accountId
      ? this.activity.filter((a) => a.accountId === accountId)
      : this.activity;
    return clone(items).sort((a, b) => b.timestamp - a.timestamp);
  }

  async importToken(assetId: string): Promise<TokenInfo> {
    await this.step("write");
    this.requireUnlocked();
    const [code, issuer] = assetId.trim().split(":");
    if (!code || !/^[A-Za-z0-9]{1,12}$/.test(code) || !/^G[A-Z2-7]{55}$/.test(issuer ?? ""))
      throw new ServiceError(
        "Asset ids look like CODE:ISSUER (a code and the issuer's G address).",
        "rejected",
      );
    const token: TokenInfo = {
      id: `${code}:${issuer}`,
      code,
      issuer,
      symbol: code,
      name: code,
      decimals: 7,
    };
    this.importedTokens.push(token);
    this.emit();
    return clone(token);
  }

  async removeToken(assetId: string): Promise<void> {
    await this.step("write");
    this.importedTokens = this.importedTokens.filter((t) => t.id !== assetId);
    this.emit();
  }

  // --- send / receive ------------------------------------------------------------------

  async resolveRecipient(input: string, _chain: ChainKey): Promise<RecipientResolution> {
    await this.step();
    const trimmed = input.trim();
    // Mirrors the bridge: the `st:` prefix strips off, then the bare 66-byte
    // hex form is the one canonical meta-address shape.
    const bare = trimmed.replace(/^st:/, "");
    if (/^0x[0-9a-fA-F]{132}$/.test(bare)) {
      return {
        input,
        status: "valid",
        kind: "meta-address",
        resolved: bare,
        privacy: "private",
        warnings: ["Delivered privately: they'll see it in their Kivuli inbox."],
      };
    }
    if (trimmed.startsWith("st:") || /^0x[0-9a-fA-F]*$/.test(trimmed)) {
      return { input, status: "invalid", warnings: [], reason: "Incomplete meta-address." };
    }
    // @handles are chain-agnostic: they resolve to a meta-address (end-to-end private).
    if (trimmed.startsWith("@")) {
      const handle = trimmed.slice(1).toLowerCase();
      const meta = HANDLE_FIXTURES[handle];
      if (meta)
        return {
          input,
          status: "valid",
          kind: "handle",
          resolved: meta,
          privacy: "private",
          displayName: `@${handle}`,
          warnings: [],
        };
      return handle.length > 0
        ? { input, status: "not-found", warnings: [], reason: "No one has claimed this handle yet." }
        : { input, status: "invalid", warnings: [], reason: "Enter a handle after the @." };
    }
    if (/^G[A-Z2-7]{55}$/.test(trimmed)) {
      const warnings: string[] = [];
      if (!this.contacts.some((c) => c.address === trimmed))
        warnings.push("First time sending to this address.");
      return { input, status: "valid", kind: "address", resolved: trimmed, privacy: "public", warnings };
    }
    if (/^M[A-Z2-7]{68}$/.test(trimmed))
      return { input, status: "invalid", warnings: [], reason: "Muxed addresses are not supported yet." };
    if (/^G[A-Z2-7]*$/.test(trimmed))
      return { input, status: "invalid", warnings: [], reason: "Address is too short: expected 56 characters." };
    return { input, status: "invalid", warnings: [], reason: "Enter an address, meta-address, or @handle." };
  }

  async getSendQuote(request: SendRequest): Promise<SendQuote> {
    await this.step();
    this.requireUnlocked();
    // Stellar fees are stroops, always XLM-side, and tiny; the tiers exist so
    // the picker UI stays exercised even though the real bridge quotes one.
    const fees = [
      { tier: "slow" as const, fee: "100", fiatValue: 0.00001 * FIAT_RATES.XLM, etaSeconds: 10 },
      { tier: "normal" as const, fee: "100", fiatValue: 0.00001 * FIAT_RATES.XLM, etaSeconds: 5 },
      { tier: "fast" as const, fee: "200", fiatValue: 0.00002 * FIAT_RATES.XLM, etaSeconds: 5 },
    ];
    const balance = (this.balances[request.accountId] ?? []).find((b) => b.assetId === request.assetId);
    let blocker: string | undefined;
    if (balance) {
      const native = balance.assetId === "xlm";
      const fee = native ? BigInt(fees[1].fee) : 0n;
      if (request.max) {
        // A send-everything request re-clamps at submit; the only honest
        // blocker left is a balance the fee alone would eat.
        if (fee >= BigInt(balance.amount)) blocker = "This wallet can't cover its own network fee.";
      } else if (BigInt(request.amount) + fee > BigInt(balance.amount)) {
        blocker = "Amount plus network fee exceeds this wallet's balance.";
      }
    }
    return { request, fees, blocker };
  }

  async submitSend(request: SendRequest, _tier: FeeTier): Promise<SendResult> {
    await this.step("write");
    this.requireUnlocked();
    if (request.amount.endsWith("13"))
      throw new ServiceError("Broadcast failed: the network rejected the transaction.", "internal");
    const account = this.accounts.find((a) => a.id === request.accountId);
    const chain = account?.chain ?? "stellar";
    const balance = (this.balances[request.accountId] ?? []).find((b) => b.assetId === request.assetId);
    // MAX sends re-clamp at submit, downward only, mirroring the real bridge.
    const requested = BigInt(request.amount);
    const amount =
      request.max && balance && BigInt(balance.amount) < requested
        ? BigInt(balance.amount)
        : requested;
    const amountRaw = amount.toString();
    const txHash = randHex(64);
    const item: ActivityItem = {
      id: this.id("act"),
      kind: "send",
      status: "pending",
      chain,
      txHash,
      counterparty: request.recipient,
      accountId: request.accountId,
      amount: amountRaw,
      decimals: balance?.decimals,
      assetSymbol: balance?.symbol,
      fiatValue: balance?.decimals != null && FIAT_RATES[balance.symbol]
        ? (Number(amountRaw) / 10 ** balance.decimals) * FIAT_RATES[balance.symbol]
        : null,
      timestamp: Date.now(),
    };
    this.activity.unshift(item);
    if (balance) balance.amount = (BigInt(balance.amount) - amount).toString();
    this.emit();
    setTimeout(() => {
      item.status = "confirmed";
      this.emit();
    }, 4000);
    return { txHash, chain, amount: amountRaw };
  }

  async getMetaAddress(): Promise<MetaAddressInfo> {
    await this.step();
    this.requireUnlocked();
    return clone(MOCK_META_ADDRESS);
  }

  // --- receive identities ---------------------------------------------------------------

  async getReceiveIdentity(kind: ReceiveIdentityKind, chain?: ChainKey): Promise<ReceiveIdentity> {
    await this.step();
    this.requireUnlocked();
    const handle = this.session.handle ?? MOCK_PROFILE.handle;
    if (kind === "handle") {
      return {
        kind,
        qrValue: `https://pay.kivuli.xyz/${handle}`,
        display: `@${handle}`,
        note: "Anyone can pay this: they see your handle, never your balance or history.",
      };
    }
    if (kind === "kivuli-name") {
      return {
        kind,
        qrValue: `${handle}.kivuli.xyz`,
        display: `${handle}.kivuli.xyz`,
        note: "Anyone can pay this: it works from any wallet that understands names.",
      };
    }
    const c = chain ?? "stellar";
    const minted = this.mintedOneTime[c];
    const address = minted[minted.length - 1] ?? this.mintOneTime(c);
    return this.oneTimeIdentity(c, address);
  }

  async refreshOneTimeAddress(chain: ChainKey): Promise<ReceiveIdentity> {
    await this.step("write");
    this.requireUnlocked();
    const address = this.mintOneTime(chain);
    this.emit();
    return this.oneTimeIdentity(chain, address);
  }

  /** Mint the next one-time address: fixture pool first, then random format-valid. */
  private mintOneTime(chain: ChainKey): string {
    const minted = this.mintedOneTime[chain];
    const pool = ONE_TIME_ADDRESSES[chain];
    const address = pool[minted.length] ?? randStellarAddress();
    minted.push(address);
    return address;
  }

  async checkReceiveAddress(_address: string): Promise<{ funded: boolean }> {
    // The mock has no incoming-payment simulation: the Receive fast poll just
    // sees "nothing yet" forever, which is also the common real-world frame.
    await this.step();
    this.requireUnlocked();
    return { funded: false };
  }

  private oneTimeIdentity(chain: ChainKey, address: string): ReceiveIdentity {
    return {
      kind: "one-time",
      qrValue: address,
      display: address,
      chain,
      address,
      note: "Only send XLM on Stellar Testnet to this address. Addresses you shared earlier keep working.",
    };
  }

  // --- notifications --------------------------------------------------------------------

  async getNotifications(): Promise<NotificationItem[]> {
    await this.step();
    return clone(this.notifications).sort((a, b) => b.timestamp - a.timestamp);
  }

  async markNotificationsRead(): Promise<void> {
    await this.step("write");
    let changed = false;
    for (const n of this.notifications) {
      if (!n.read) {
        n.read = true;
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  // --- inbox ---------------------------------------------------------------------------

  async getInbox(): Promise<ScannerSnapshot> {
    await this.step();
    this.requireUnlocked();
    return clone(this.inbox);
  }

  async scanNow(): Promise<ScannerSnapshot> {
    this.requireUnlocked();
    this.inbox.scanning = true;
    this.emit();
    try {
      await this.step("write");
      await sleep(this.scenario === "slow" ? 2000 : 900);
      this.inbox.lastScanAt = Date.now();
    } finally {
      // step() throws in the offline/error scenarios — never leave the snapshot
      // stuck on "Scanning…" for later readers.
      this.inbox.scanning = false;
      this.emit();
    }
    return clone(this.inbox);
  }

  async sweep(outputId: string, destination: string): Promise<{ txHash: string }> {
    await this.step("write");
    this.requireUnlocked();
    const output = this.inbox.outputs.find((o) => o.id === outputId);
    if (!output) throw new ServiceError("Output or destination missing.", "not-found");
    // destination: an account id, or a pasted G address.
    const account = this.accounts.find((a) => a.id === destination);
    const address = account
      ? account.address
      : /^G[A-Z2-7]{55}$/.test(destination)
        ? destination
        : null;
    if (!address) throw new ServiceError("Output or destination missing.", "not-found");
    if (output.sweptTo) throw new ServiceError("Output already swept.", "rejected");
    output.sweptTo = address;
    const txHash = randHex(64);
    this.activity.unshift({
      id: this.id("act"),
      kind: "sweep",
      status: "confirmed",
      chain: output.chain,
      txHash,
      counterparty: "From your inbox",
      accountId: account?.id,
      amount: output.balance ?? undefined,
      decimals: 7,
      assetSymbol: "XLM",
      fiatValue: null,
      timestamp: Date.now(),
    });
    this.emit();
    return { txHash };
  }

  // --- approvals -----------------------------------------------------------------------

  async listApprovals(): Promise<PendingApproval[]> {
    await this.step();
    return clone(this.approvals);
  }

  async resolveApproval(
    id: string,
    approve: boolean,
    opts?: {
      accountId?: string;
      mode?: "persistent" | "ephemeral";
    },
  ): Promise<void> {
    await this.step("write");
    // dApp prompts queue behind the unlock screen — a locked vault must never
    // approve connects, transactions, or signatures.
    this.requireUnlocked();
    const approval = this.approvals.find((a) => a.id === id);
    if (!approval) throw new ServiceError("Approval expired.", "not-found");
    this.approvals = this.approvals.filter((a) => a.id !== id);
    if (approve && approval.request.type === "connect") {
      const exists = this.accounts.some((a) => a.origin === approval.origin);
      if (!exists && !opts?.accountId) {
        this.accounts.unshift({
          id: this.id("acc"),
          origin: approval.origin,
          label: new URL(approval.origin).hostname.replace(/^www\./, ""),
          // The prompt showed the pre-derived address; the wallet the site gets
          // must be that address — approving one and handing over another is
          // the consent bug the approval layer exists to stop.
          address: approval.request.address,
          chain: "stellar",
          // The connect prompt's lifetime choice decides the wallet kind.
          kind: opts?.mode === "ephemeral" ? "dapp-ephemeral" : "dapp-persistent",
          createdAt: Date.now(),
        });
      }
    }
    this.emit();
  }

  // --- networks ------------------------------------------------------------------------

  async listNetworks(): Promise<Network[]> {
    await this.step();
    return clone(this.networks);
  }

  async addNetwork(input: NetworkInput): Promise<Network> {
    await this.step("write");
    if (!/^https:\/\//.test(input.rpcUrl))
      throw new ServiceError("RPC URL must use https.", "rejected");
    const network: Network = { ...input, id: this.id("net"), kind: "custom" };
    this.networks.push(network);
    this.emit();
    return clone(network);
  }

  async removeNetwork(id: string): Promise<void> {
    await this.step("write");
    const network = this.networks.find((n) => n.id === id);
    if (!network) throw new ServiceError("Network not found.", "not-found");
    if (network.kind === "builtin") throw new ServiceError("Built-in networks can't be removed.", "rejected");
    this.networks = this.networks.filter((n) => n.id !== id);
    if (this.activeNetworkId === id) this.activeNetworkId = this.networks[0].id;
    this.emit();
  }

  async getActiveNetworkId(): Promise<string> {
    await this.step();
    return this.activeNetworkId;
  }

  async setActiveNetwork(id: string): Promise<void> {
    await this.step("write");
    if (!this.networks.some((n) => n.id === id)) throw new ServiceError("Network not found.", "not-found");
    this.activeNetworkId = id;
    this.emit();
  }

  // --- address book --------------------------------------------------------------------

  async listContacts(): Promise<AddressBookEntry[]> {
    await this.step();
    return clone(this.contacts);
  }

  async saveContact(entry: Omit<AddressBookEntry, "id"> & { id?: string }): Promise<AddressBookEntry> {
    await this.step("write");
    if (entry.id) {
      const existing = this.contacts.find((c) => c.id === entry.id);
      if (!existing) throw new ServiceError("Contact not found.", "not-found");
      Object.assign(existing, entry);
      this.emit();
      return clone(existing);
    }
    const contact: AddressBookEntry = { ...entry, id: this.id("ct") };
    this.contacts.push(contact);
    this.emit();
    return clone(contact);
  }

  async removeContact(id: string): Promise<void> {
    await this.step("write");
    this.contacts = this.contacts.filter((c) => c.id !== id);
    this.emit();
  }

  // --- settings ------------------------------------------------------------------------

  async getSettings(): Promise<UiSettings> {
    await this.step();
    return { ...this.settings };
  }

  async updateSettings(patch: Partial<UiSettings>): Promise<UiSettings> {
    await this.step("write");
    this.settings = { ...this.settings, ...patch };
    this.emit();
    return { ...this.settings };
  }
}

// --- helpers ---------------------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randHex(chars: number): string {
  let out = "";
  while (out.length < chars) out += Math.random().toString(16).slice(2);
  return out.slice(0, chars);
}

/** Random format-valid fake Stellar account ("G" + 55 chars of A-Z2-7). */
function randStellarAddress(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let out = "";
  for (let i = 0; i < 55; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return `G${out}`;
}

export function createMockService(opts?: MockOptions): MockWalletService {
  return new MockWalletService(opts);
}
