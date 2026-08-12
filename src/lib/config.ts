/**
 * Network + settings config. One Stellar network is active at a time: Stellar
 * testnet, where the Opaque protocol contracts are deployed. Contract addresses
 * come from `@opaquecash/stellar`; RPC endpoints are decided here and are
 * user-overridable per network, because public defaults rate-limit under a real
 * dApp's read traffic.
 *
 * Mainnet is deliberately absent: the Opaque protocol blocks mainnet until its
 * security register is signed off. Adding a network here is the single place a
 * future mainnet row lands.
 */

// --- Stellar networks -------------------------------------------------------------------

export type StellarNetworkId = "testnet";

export interface StellarNetwork {
  id: StellarNetworkId;
  /** Display name ("Stellar Testnet"). */
  name: string;
  /** SEP-0035 network passphrase; the Stellar analogue of a chain id. */
  networkPassphrase: string;
  /** Horizon REST endpoint: accounts, payments, fee stats, tx submission. */
  horizonUrl: string;
  /** Soroban JSON-RPC endpoint: contract reads, events, simulation. */
  sorobanRpcUrl: string;
  explorerUrl: string;
  testnet: boolean;
  /** Friendbot faucet, where the network has one. */
  friendbotUrl?: string;
  /**
   * Stroops reserved for the announce leg of a stealth send. The announce is a
   * Soroban contract invocation whose resource fee is discovered by simulation
   * at submit time; quoting needs a ceiling before the user commits, so this is
   * a measured constant with headroom rather than an estimate: announce() on
   * the testnet stealth-announcer simulates around 80k-120k stroops of
   * resource fee, so 0.05 XLM is roughly 4x the observed worst case.
   */
  announceFeeStroops: bigint;
}

/** Built-in Stellar networks — the default network first. No custom-network surface: a
 *  user-supplied network definition is a phishing/observation vector this build refuses. */
export const STELLAR_NETWORKS: readonly StellarNetwork[] = [
  {
    id: "testnet",
    name: "Stellar Testnet",
    networkPassphrase: "Test SDF Network ; September 2015",
    horizonUrl: "https://horizon-testnet.stellar.org",
    sorobanRpcUrl: "https://soroban-testnet.stellar.org",
    explorerUrl: "https://stellar.expert/explorer/testnet",
    testnet: true,
    friendbotUrl: "https://friendbot.stellar.org",
    announceFeeStroops: 500_000n,
  },
];

export const DEFAULT_STELLAR_NETWORK_ID: StellarNetworkId = "testnet";

export function isStellarNetworkId(value: unknown): value is StellarNetworkId {
  return STELLAR_NETWORKS.some((n) => n.id === value);
}

export function getStellarNetwork(id: StellarNetworkId): StellarNetwork {
  const network = STELLAR_NETWORKS.find((n) => n.id === id);
  if (!network) throw new Error(`Unknown Stellar network: ${id}`);
  return network;
}

/**
 * The single active Stellar network. Anything stored that this build doesn't know
 * (downgrade, corruption) resolves to the default rather than wedging the wallet
 * on a network it cannot describe.
 */
export function activeStellarNetwork(s: Settings): StellarNetwork {
  return isStellarNetworkId(s.stellarNetworkId)
    ? getStellarNetwork(s.stellarNetworkId)
    : getStellarNetwork(DEFAULT_STELLAR_NETWORK_ID);
}

/**
 * Chains this build ships — the single source of truth, read by the background
 * scanner, the sweep guard, and the popup's network list.
 *
 * v1 is Stellar-only on purpose. The inpage script injects a Freighter-compatible
 * Stellar provider only; no other chain has an account surface, so nothing here
 * should pretend otherwise.
 */
export const ENABLED_CHAINS = ["stellar"] as const;
export type EnabledChain = (typeof ENABLED_CHAINS)[number];

/**
 * Narrows to EnabledChain so callers get the same type-safety explicit chain
 * comparisons gave them. If ENABLED_CHAINS ever grows a chain the message types
 * don't model yet, that shows up here as a compile error — which is the point:
 * adding a chain should force the surfaces that carry it to be updated.
 */
export function isChainEnabled(chain: string): chain is EnabledChain {
  return (ENABLED_CHAINS as readonly string[]).includes(chain);
}

const SETTINGS_KEY = "kivuli:settings";

export interface Settings {
  v: 1;
  /** Active Stellar network. Absent or unknown resolves to the default (testnet). */
  stellarNetworkId?: StellarNetworkId;
  /** Per-network overrides for the Soroban JSON-RPC endpoint. */
  sorobanRpcUrls?: Partial<Record<StellarNetworkId, string>>;
  /** Per-network overrides for the Horizon REST endpoint. */
  horizonUrls?: Partial<Record<StellarNetworkId, string>>;
  /** Background scan cadence (chrome.alarms minimum is 0.5). */
  scanIntervalMinutes: number;
  /** Idle auto-lock; mirrors the app's 30-minute session policy. */
  autoLockMinutes: number;
  /**
   * Toolbar click opens the side panel instead of the popup (Settings →
   * Advanced). Absent means off — the popup is the default surface. The
   * background re-applies the matching chrome.action/chrome.sidePanel state on
   * every service-worker start (src/lib/side-panel.ts).
   */
  openInSidePanel?: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  v: 1,
  scanIntervalMinutes: 2,
  autoLockMinutes: 30,
};

/** Pure shape of the read migration — exported for tests. */
export function normalizeSettings(stored: Partial<Settings> | undefined): Settings {
  const merged: Settings = { ...DEFAULT_SETTINGS, ...stored, v: 1 };
  if (!isStellarNetworkId(merged.stellarNetworkId)) delete merged.stellarNetworkId;
  // Anything but an explicit boolean resolves to the default (popup) rather
  // than wedging the toolbar on a corrupt value.
  if (typeof merged.openInSidePanel !== "boolean") delete merged.openInSidePanel;
  return merged;
}

export async function getSettings(): Promise<Settings> {
  const stored = (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY] as
    | Partial<Settings>
    | undefined;
  return normalizeSettings(stored);
}

export async function setSettings(patch: Partial<Omit<Settings, "v">>): Promise<Settings> {
  const next = normalizeSettings({ ...(await getSettings()), ...patch, v: 1 as const });
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

/** The user's Soroban RPC override for the ACTIVE network, if any. */
export function sorobanRpcOverride(s: Settings): string | undefined {
  const override = s.sorobanRpcUrls?.[activeStellarNetwork(s).id]?.trim();
  return override || undefined;
}

/** The Soroban RPC endpoint every background call uses: active network's override or default. */
export function sorobanRpcUrl(s: Settings): string {
  return sorobanRpcOverride(s) ?? activeStellarNetwork(s).sorobanRpcUrl;
}

/** The user's Horizon override for the ACTIVE network, if any. */
export function horizonOverride(s: Settings): string | undefined {
  const override = s.horizonUrls?.[activeStellarNetwork(s).id]?.trim();
  return override || undefined;
}

/** The Horizon endpoint every background fetch uses: active network's override or default. */
export function horizonUrl(s: Settings): string {
  return horizonOverride(s) ?? activeStellarNetwork(s).horizonUrl;
}
