/**
 * Service worker entry: polyfills FIRST (the Stellar SDK expects a global
 * Buffer, and its absence throws exactly when the first transaction builds),
 * then the port router for dApp providers, the popup message router, and the
 * alarm handlers. Static imports only - dynamic import() is illegal here.
 */

import "../polyfills";
import {
  PROVIDER_PORT,
  type PopupRequest,
  type PopupResponse,
  type PortMessage,
  type Diagnostics,
  type PortRequest,
  type VaultStatus,
} from "../lib/messages";
import { toSerializedError, type SerializedError } from "../lib/errors";
import { compactErrorText, toUserError } from "../lib/user-error";
import {
  ENABLED_CHAINS,
  activeStellarNetwork,
  horizonOverride,
  sorobanRpcOverride,
  getSettings,
} from "../lib/config";
import { handleProviderRequest } from "./stellar-handler";
import { addProviderPort, broadcastToOrigin, portOrigins, removeProviderPort } from "./ports";
import { applySettingsPatch } from "./settings";
import {
  handleWindowRemoved,
  listApprovals,
  pruneStaleApprovals,
  rejectAllApprovals,
  resolveApproval,
} from "./approvals";
import {
  AUTOLOCK_ALARM,
  changePassword,
  confirmBackup,
  createVault,
  lock,
  onLock,
  eraseVault,
  recoveryPhrase,
  requirePassword,
  resetInactiveVault,
  restoreVault,
  revealRecovery,
  touchActivity,
  unlock,
  vaultStatus,
} from "./keyring";
import { clearAllConnections, listConnections, removeConnection } from "./origin-tracker";
import { invalidateDappRoot } from "./derivation";
import {
  SCAN_ALARM,
  checkReceiveAddress,
  clearLadderRecoveryMark,
  markLadderRecovered,
  clearScanState,
  ensureScanAlarm,
  runScan,
  scanCursors,
  scanIfStale,
  scannerState,
} from "./scanner";
import {
  clearReceiveState,
  clearSendIndex,
  resetSendIndexForNewIdentity,
  currentReceiveAddress,
  listReceiveAddresses,
  mintReceiveAddress,
} from "./receive";
import { clearActivity, listActivity } from "./activity";
import { sweepOutputTo } from "./funding";
import {
  clearPendingAnnounces,
  listSendSources,
  listSpendableSources,
  pendingAnnounceAddresses,
  privateKeyForSource,
  quoteSend,
  reconcilePendingActivity,
  retryPendingAnnounces,
  submitSend,
} from "./send";
import { getMetaAddress, invalidateClient } from "./opaque-session";
import {
  accountBalances,
  clearTokens,
  importToken,
  importedTokenCount,
  listTokens,
  removeToken,
} from "./tokens";
import { applyStoredToolbarMode } from "../lib/side-panel";

// A fresh SW instance owns no approval resolvers; anything left in the session queue
// is an orphan from a killed instance (its dApp request already got 4001 from the bridge).
void pruneStaleApprovals();

// The toolbar's popup-vs-side-panel mode is runtime chrome.action/chrome.sidePanel
// state, not manifest state: re-assert it from settings on every SW start so it
// survives browser restarts and extension reloads.
void applyStoredToolbarMode();

// --- dApp provider ports ---------------------------------------------------------------

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PROVIDER_PORT) return;
  const origin = port.sender?.origin;
  if (!origin) {
    port.disconnect();
    return;
  }
  addProviderPort(origin, port);

  port.onMessage.addListener((raw: PortRequest) => {
    void (async () => {
      let msg: PortMessage;
      try {
        const result = await handleProviderRequest(origin, raw.method, raw.params);
        msg = { kind: "response", id: raw.id, result };
      } catch (err) {
        msg = { kind: "response", id: raw.id, error: toSerializedError(err) };
      }
      try {
        port.postMessage(msg);
      } catch {
        // Port died while we worked; the bridge already rejected its pending requests.
      }
    })();
  });

  port.onDisconnect.addListener(() => {
    removeProviderPort(origin, port);
  });
});

// --- popup messages ---------------------------------------------------------------------

/**
 * The popup channel speaks to PEOPLE, so failures cross it humanized: the
 * message is curated copy, the classification rides in `data.kivuliError`
 * with the redacted technical text for the developer-mode details panel.
 * The dApp provider port above stays protocol-faithful: sites get the raw
 * serialized error their libraries expect.
 */
function toPopupError(err: unknown): SerializedError {
  const base = toSerializedError(err);
  const user = toUserError(err);
  return {
    code: base.code,
    message: user.message,
    // user.raw is already URL-redacted and length-bounded by toUserError.
    data: { kivuliError: { code: user.code, raw: user.raw } },
  };
}

chrome.runtime.onMessage.addListener((req: PopupRequest, _sender, sendResponse) => {
  void (async () => {
    let res: PopupResponse;
    try {
      res = { ok: true, result: await handlePopupRequest(req) };
    } catch (err) {
      res = { ok: false, error: toPopupError(err) };
    }
    sendResponse(res);
  })();
  return true; // async sendResponse
});

async function handlePopupRequest(req: PopupRequest): Promise<unknown> {
  // Every popup message is user-visible activity: these can only originate
  // from the wallet's own UI, and a wallet the user is actively looking at
  // must not hard-lock mid-session and silently turn every scan tick into a
  // no-op. Alarm-driven work never routes through here, so the idle timer
  // stays honest once the popup closes. Deliberate consequence: a popup left
  // open holds the wallet unlocked, the same trade MetaMask makes.
  void touchActivity();
  switch (req.type) {
    case "vault:status": {
      const status = await vaultStatus();
      const out: VaultStatus = { ...status };
      if (status.unlocked) {
        // The popup asks for status the moment it opens — the exact moment
        // "open the wallet and it checks for money" has to hold, alarm health
        // notwithstanding. Fire-and-forget; the UI live-updates off storage.
        void scanIfStale();
        try {
          out.metaAddress = await getMetaAddress();
        } catch (err) {
          // Status must still resolve — but this is where key derivation and
          // config resolution first run, so a silent catch here is the
          // difference between a diagnosable failure and a wallet that says
          // "retry in a moment" forever with nothing in any console.
          console.error("[kivuli] meta-address derivation failed:", err);
          // Bounded and URL-redacted (compactErrorText does both): this string
          // reaches the Receive screen and support pastes, so it must stay one
          // readable line.
          out.metaAddressError = compactErrorText(err);
        }
      }
      return out;
    }
    case "vault:create":
      await createVault(req.password);
      // Same reason as restore: a build that started for a previous identity can
      // still resolve into the cache after this point.
      invalidateClient();
      invalidateDappRoot();
      // A new identity starts with an empty inbox. Any cache still on disk
      // belongs to a wallet that is gone, and its notes are unsweepable here.
      await Promise.all([
        clearScanState(),
        clearReceiveState(),
        clearActivity(),
        clearPendingAnnounces(),
        clearSendIndex(),
      ]);
      // Nothing to recover: this wallet has never handed out an address, so the
      // ladder walk would spend ~40 RPC calls proving it.
      await markLadderRecovered();
      return null;
    case "vault:recoveryPhrase":
      return recoveryPhrase();
    case "vault:revealPhrase":
      return revealRecovery(req.password);
    case "keys:reveal":
      // Passcode re-verified first (shared attempt counter with unlock), THEN
      // the key is derived through the same guards a send resolves through: a
      // disconnected site or a vanished note is refused, never derived blind.
      await requirePassword(req.password);
      return privateKeyForSource(req.sourceId);
    case "vault:reset":
      await resetInactiveVault();
      return null;
    case "vault:erase":
      // Forgot-password / danger zone: destroys local state only (funds stay
      // recoverable from the phrase). eraseVault -> lock() -> onLock already
      // rejects pending approvals and broadcasts accountsChanged.
      await eraseVault();
      await Promise.all([clearAllConnections(), clearTokens(), clearScanState(), clearReceiveState(), clearActivity(), clearLadderRecoveryMark(), clearPendingAnnounces(), clearSendIndex()]);
      return null;
    case "vault:confirmBackup":
      await confirmBackup();
      void ensureScanAlarm();
      return null;
    case "vault:unlock":
      await unlock(req.password);
      // Locking told every connected dApp accountsChanged: [] — tell them the
      // accounts are back, or a site connected before the auto-lock stays
      // "disconnected" until the user thinks to reload it.
      await restoreConnectionsAfterUnlock();
      void runScan();
      return null;
    case "vault:lock":
      await lock();
      return null;
    case "vault:restore": {
      // Everything the REPLACED identity was mid-way through dies with it. A
      // pending approval still holds an account derived from the old keys,
      // and resolving it after the swap would sign with a wallet the user just
      // replaced; connected pages must be told their account is gone, exactly
      // as the erase path does via lock().
      await restoreVault(req.recovery, req.password);
      // Rejected AFTER the swap, not before: restoreVault awaits the vault seal
      // and the session write, and an approval enqueued during that window would
      // survive a sweep that ran first — then resolve against the replaced
      // wallet's key.
      rejectAllApprovals("Wallet was replaced.");
      // restoreVault deliberately does not lock, so the in-memory caches keyed
      // to the old identity have to be dropped by hand: the client + identity
      // that scan and sweep, and the dappRoot every per-site wallet derives from.
      invalidateClient();
      invalidateDappRoot();
      await Promise.all([clearAllConnections(), clearTokens(), clearScanState(), clearReceiveState(), clearActivity(), clearLadderRecoveryMark(), clearPendingAnnounces(), resetSendIndexForNewIdentity()]);
      for (const origin of portOrigins()) {
        broadcastToOrigin(origin, "accountsChanged", []);
        broadcastToOrigin(origin, "disconnect", {
          code: 4900,
          message: "Wallet was replaced.",
        });
      }
      void ensureScanAlarm();
      // A restored wallet knows none of the addresses it handed out before —
      // walk the seed-derived ladder and re-adopt the ones the chain has seen,
      // then scan, so the money that arrived at them comes back too.
      // The scan pass itself retries this until it succeeds — one rate-limited
      // call at exactly this moment must not leave the wallet blind to every
      // address it ever handed out.
      void runScan();
      return null;
    }

    case "approvals:list":
      return listApprovals();
    case "approvals:resolve":
      await resolveApproval(req.id, req.approve);
      return null;

    case "dapps:list":
      return listConnections();
    case "dapps:disconnect":
      await removeConnection(req.origin);
      broadcastToOrigin(req.origin, "accountsChanged", []);
      broadcastToOrigin(req.origin, "disconnect", {
        code: 4900,
        message: "Disconnected by user.",
      });
      return null;

    case "receive:current": {
      // Check the address being shown right away: money may already have
      // landed on it, and the alarm is up to a full interval away.
      const entry = await currentReceiveAddress();
      void checkReceiveAddress(entry.address).catch(() => {});
      return entry;
    }
    case "receive:new": {
      // A minted address is watched from the moment it exists. The ladder
      // itself is re-read from storage every pass, so membership was never the
      // gap — the gap was that no check ran between mint and the next alarm.
      const entry = await mintReceiveAddress();
      void checkReceiveAddress(entry.address).catch(() => {});
      return entry;
    }
    case "receive:check":
      // Receive-screen fast poll: one targeted balance read, so a payment
      // appears the moment it lands while the QR is on screen.
      return checkReceiveAddress(req.address);

    case "send:sources":
      return listSendSources();
    case "send:spendables":
      return listSpendableSources();
    case "send:quote":
      return quoteSend(req);
    case "send:submit":
      return submitSend(req);

    case "activity:list": {
      // Joined with the pending-announcement queue so a stealth send whose
      // announcement has not landed SAYS so — the transfer settling is not
      // the same thing as the recipient being able to find the money.
      const [entries, pendingAddresses] = await Promise.all([
        listActivity(),
        pendingAnnounceAddresses(),
      ]);
      const pending = new Set(pendingAddresses);
      return entries.map((e) =>
        e.stealthAddress && pending.has(e.stealthAddress)
          ? { ...e, announcePending: true }
          : e,
      );
    }
    case "activity:clear":
      await clearActivity();
      return null;
    case "announce:retry":
      // User-initiated "Retry now" from the history; the same loop the scan
      // tick runs, just on demand.
      await retryPendingAnnounces();
      return { remaining: (await pendingAnnounceAddresses()).length };
    case "diagnostics":
      return collectDiagnostics();

    case "vault:changePassword":
      await changePassword(req.current, req.next);
      return null;

    case "scanner:state":
      return scannerState();
    case "scanner:scanNow":
      await runScan();
      return scannerState();

    case "funding:sweep":
      return sweepOutputTo(req.outputId, req.destination);

    case "tokens:list":
      return listTokens();
    case "tokens:import":
      return importToken(req.assetId);
    case "tokens:remove":
      await removeToken(req.assetId);
      return null;
    case "balances:account":
      return accountBalances(req.address);

    case "keepalive":
      return null;

    case "settings:get":
      return getSettings();
    case "settings:set":
      return applySettingsPatch(req.patch);
  }
}

// --- lifecycle ---------------------------------------------------------------------------

onLock(() => {
  rejectAllApprovals("Wallet locked.");
  for (const origin of portOrigins()) {
    broadcastToOrigin(origin, "accountsChanged", []);
  }
});

/**
 * The mirror of the lock broadcast above. Auto-lock tells every open dApp its
 * accounts vanished; unlocking has to tell them the accounts are back, or a page
 * that was connected before the 30-minute timeout sits there looking disconnected
 * until the user thinks to reload it — which reads as the wallet dropping them.
 */
async function restoreConnectionsAfterUnlock(): Promise<void> {
  const [connections, settings] = await Promise.all([
    listConnections().catch(() => []),
    getSettings(),
  ]);
  const network = activeStellarNetwork(settings);
  const byOrigin = new Map(connections.map((c) => [c.origin, c.address]));
  for (const origin of portOrigins()) {
    const address = byOrigin.get(origin);
    if (!address) continue;
    broadcastToOrigin(origin, "connect", { networkPassphrase: network.networkPassphrase });
    broadcastToOrigin(origin, "accountsChanged", [address]);
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === AUTOLOCK_ALARM) void lock();
  if (alarm.name === SCAN_ALARM) {
    // Driven from here rather than inside the scan so the modules stay acyclic
    // (send already reads the scan cache). A stealth payment whose announcement
    // never landed is money the recipient cannot find, so this has to run on a
    // timer, not only at the moment of sending.
    void runScan().finally(() => {
      void retryPendingAnnounces().catch(() => {});
      void reconcilePendingActivity().catch(() => {});
    });
  }
});

chrome.windows.onRemoved.addListener((windowId) => handleWindowRemoved(windowId));

chrome.runtime.onInstalled.addListener(() => {
  void ensureScanAlarm();
  // Storage-schema migrations for the versioned vault blob land here.
});

chrome.runtime.onStartup.addListener(() => {
  void pruneStaleApprovals();
  void ensureScanAlarm();
  void applyStoredToolbarMode();
});

/**
 * Diagnostics for Settings → State logs. Counts and timestamps only: the point
 * is to explain a stuck scan without handing the user a file they can paste into
 * a support thread that names everyone they have ever paid.
 */
/** Replace any URL in a message with its host, keeping the message readable. */
function redactUrls(message: string | null): string | null {
  if (!message) return message;
  return message.replace(/https?:\/\/[^\s"')]+/gi, (match) => {
    try {
      return `<${new URL(match).host}>`;
    } catch {
      return "<endpoint>";
    }
  });
}

async function collectDiagnostics(): Promise<Diagnostics> {
  const [vault, scan, receive, connections, importedTokens, activity, settings] = await Promise.all([
    vaultStatus(),
    scannerState(),
    listReceiveAddresses(),
    listConnections().catch(() => []),
    // Imported only: curated rows would ship with the build, so counting them
    // would make every fresh wallet's diagnostics claim user-added assets.
    importedTokenCount().catch(() => 0),
    listActivity().catch(() => []),
    getSettings(),
  ]);
  // Through the scanner module, not a raw storage read: the cache at rest is
  // ciphertext, and only the scanner holds the shape (and the key) to open it.
  const cursor = await scanCursors();

  return {
    version: chrome.runtime.getManifest().version,
    vault,
    scan: {
      lastScanAt: scan.lastScanAt,
      scanning: scan.scanning,
      // Redacted, not passed through: RPC libraries put the request URL in
      // their error messages, and a custom endpoint usually carries an API
      // key in its path. This payload exists to be pasted.
      error: redactUrls(scan.error),
      nextFromLedger: cursor.nextFromLedger,
      noteCount: scan.outputs.length,
    },
    receive: {
      addressCount: receive.length,
      nextIndex: receive.length > 0 ? receive[receive.length - 1].index + 1 : 0,
      unusedCount: receive.filter((a) => !a.used).length,
    },
    connections: connections.length,
    importedTokens,
    activityEntries: activity.length,
    settings: {
      scanIntervalMinutes: settings.scanIntervalMinutes,
      autoLockMinutes: settings.autoLockMinutes,
      // The FACT of an override, never the URL: a custom endpoint usually
      // carries an API key in its path, and this payload exists to be pasted
      // into support threads.
      customRpc: Boolean(sorobanRpcOverride(settings) || horizonOverride(settings)),
    },
    network: activeStellarNetwork(settings).id,
    chains: [...ENABLED_CHAINS],
  };
}
