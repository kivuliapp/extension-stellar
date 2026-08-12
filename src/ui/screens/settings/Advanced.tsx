/**
 * Advanced (SET-09): the network endpoints (Soroban RPC + Horizon), raw
 * transaction data, state logs, developer options, and the clear-this-device
 * flow (SET-10) — a typed CLEAR confirm.
 *
 * The endpoint rows are not a power-user nicety: the built-in defaults are free
 * public endpoints that rate-limit under real scan traffic, so without a way to
 * point at a funded endpoint a user whose inbox stops updating has no move
 * except uninstalling. Two rows because Stellar splits its read surface:
 * Horizon serves accounts/payments/submission, Soroban RPC serves contract
 * reads and events.
 */

import { useEffect, useState } from "react";
import { Button, Input, Modal } from "../../components";
import { ensureRpcHostPermission } from "../../lib/rpc-permissions";
import { useServices, useSession } from "../../state/provider";
import {
  errorMessage,
  PageHeader,
  SettingRow,
  SettingsLoadError,
  SettingsSkeleton,
  ToggleRow,
  useSettingsGate,
  useSettingsSaver,
} from "./shared";

export function AdvancedPage({
  onBack,
  onStateLogs,
  onDeveloper,
  initialClearOpen = false,
}: {
  onBack: () => void;
  onStateLogs: () => void;
  onDeveloper: () => void;
  /** Deep link (#/settings/clear-device) — open the SET-10 confirm on mount. */
  initialClearOpen?: boolean;
}) {
  const { settings, error, retry } = useSettingsGate();
  const { savingKey, save } = useSettingsSaver();
  const networks = useSession((s) => s.networks);
  const capabilities = useSession((s) => s.capabilities);
  const activeNetworkId = useSession((s) => s.activeNetworkId);
  const networkName = networks.find((n) => n.id === activeNetworkId)?.name ?? "the active network";
  // Device-local preference: no WalletService field yet.
  const [rawTx, setRawTx] = useState(true);
  const [clearOpen, setClearOpen] = useState(initialClearOpen);

  return (
    <div className="h-full flex flex-col">
      <PageHeader title="Advanced" onBack={onBack} />
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {error ? (
          <div className="px-2 pb-2">
            <SettingsLoadError message={error} onRetry={retry} />
          </div>
        ) : !settings ? (
          <SettingsSkeleton />
        ) : (
          <>
            <EndpointRow
              label={`${networkName} Soroban RPC`}
              hint="The default is a shared public endpoint: it rate-limits, and scanning is what suffers first. Your own endpoint is faster and sees more history."
              value={settings.sorobanRpcUrl ?? ""}
              saving={savingKey === "sorobanRpcUrl"}
              onSave={(sorobanRpcUrl) => void save("sorobanRpcUrl", { sorobanRpcUrl })}
            />
            <EndpointRow
              label={`${networkName} Horizon`}
              hint="Horizon serves balances, payment history, and transaction submission. Leave empty for the public default."
              value={settings.horizonUrl ?? ""}
              saving={savingKey === "horizonUrl"}
              onSave={(horizonUrl) => void save("horizonUrl", { horizonUrl })}
            />
            {/* null capabilities means the fetch failed, not "no side panel" —
                assume present; a browser without the API reports false and the
                row (like the toolbar mode itself) simply doesn't exist. The
                background flips chrome.action/chrome.sidePanel on save and
                re-asserts the stored choice on every service-worker start. */}
            {capabilities?.sidePanel !== false && (
              <ToggleRow
                label="Open in side panel from the toolbar"
                checked={settings.openInSidePanel}
                disabled={savingKey === "openInSidePanel"}
                onChange={(next) => void save("openInSidePanel", { openInSidePanel: next })}
              />
            )}
          </>
        )}
        <ToggleRow label="Show raw transaction data" checked={rawTx} onChange={setRawTx} />
        <SettingRow title="State logs" onPress={onStateLogs} />
        <SettingRow title="Developer options" onPress={onDeveloper} />
        <button
          type="button"
          onClick={() => setClearOpen(true)}
          className="block w-full text-left px-4 py-3 text-body text-danger rounded-md transition-colors duration-(--motion-fast) ease-standard hover:bg-surface-hover active:bg-surface-pressed"
        >
          Clear this device…
        </button>
      </div>
      <ClearDeviceDialog open={clearOpen} onClose={() => setClearOpen(false)} />
    </div>
  );
}

/**
 * Endpoints this build can actually call: https anywhere, or plain http on
 * loopback. A local node (the Stellar quickstart container, a private
 * Horizon) is served over http and is a secure context by origin, so
 * rejecting it made the one endpoint a developer is most likely to point
 * Kivuli at unenterable.
 */
export function isUsableRpcUrl(input: string): boolean {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return false;
  }
  if (url.protocol === "https:") return true;
  if (url.protocol !== "http:") return false;
  return url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
}

/**
 * One endpoint override for the ACTIVE network (each network stores its own).
 * Saves on blur or Enter rather than per keystroke — each save rebuilds the
 * background client, and doing that mid-URL would thrash it against a dozen
 * malformed endpoints. Empty restores the built-in default.
 *
 * A custom host also needs a runtime host-permission grant (the manifest only
 * pre-authorizes the built-in endpoints), so the save asks for it first; a
 * dismissed prompt keeps the old endpoint instead of saving one whose every
 * request would fail as CORS-blocked "offline". Both the Soroban RPC and
 * Horizon rows go through this same gate.
 */
function EndpointRow({
  label,
  hint,
  value,
  saving,
  onSave,
}: {
  label: string;
  hint: string;
  value: string;
  saving: boolean;
  onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [problem, setProblem] = useState<"invalid" | "denied" | null>(null);
  const [requesting, setRequesting] = useState(false);

  // Adopt external changes (another popup, a fresh load) unless mid-edit.
  useEffect(() => setDraft(value), [value]);

  const commit = async () => {
    const next = draft.trim();
    if (next === value.trim()) return;
    if (next !== "" && !isUsableRpcUrl(next)) {
      setProblem("invalid");
      return;
    }
    if (next !== "") {
      setRequesting(true);
      const granted = await ensureRpcHostPermission(next);
      setRequesting(false);
      if (!granted) {
        setProblem("denied");
        return;
      }
    }
    setProblem(null);
    onSave(next);
  };

  return (
    <div className="px-4 py-3 flex flex-col gap-1.5">
      <Input
        label={label}
        placeholder="Default: a public endpoint"
        value={draft}
        spellCheck={false}
        autoComplete="off"
        disabled={saving || requesting}
        onChange={(e) => {
          setDraft(e.target.value);
          setProblem(null);
        }}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        error={
          problem === "invalid"
            ? "Enter an https:// URL (or http:// on localhost), or leave it empty for the default."
            : problem === "denied"
              ? "Kivuli needs Chrome's permission to reach that address. Approve the access prompt to use it."
              : undefined
        }
        hint={problem ? undefined : hint}
      />
    </div>
  );
}

/** SET-10 — typed CLEAR confirm; the shell routes to sign-in once vault state refreshes. */
function ClearDeviceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const services = useServices();
  const pushToast = useSession((s) => s.pushToast);
  const capabilities = useSession((s) => s.capabilities);
  // The calm "sign in again and everything comes back" promise only holds when
  // this build can actually sign in. A local-vault build has a narrower promise:
  // recoverable, but only with the recovery phrase. Neither → clearing is final.
  const canSignBackIn = !capabilities || capabilities.kivuliLogin;
  const canRestoreFromPhrase = !canSignBackIn && capabilities?.localVault === true;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const armed = text.trim().toUpperCase() === "CLEAR";

  const close = () => {
    if (busy) return;
    setText("");
    onClose();
  };

  const confirm = async () => {
    if (!armed || busy) return;
    setBusy(true);
    try {
      await services.resetVault();
      setBusy(false);
      setText("");
      onClose();
    } catch (err) {
      pushToast("error", "Couldn't clear this device", errorMessage(err));
      setBusy(false); // stay open so the user can retry
    }
  };

  return (
    <Modal open={open} onClose={close} title="Clear Kivuli from this browser?" dismissable={!busy}>
      <div className="flex flex-col gap-4">
        <p className="text-body text-content-muted m-0">
          {canSignBackIn
            ? "Settings and activity are wiped from this browser. Your money is safe: sign in again anytime and everything comes back."
            : canRestoreFromPhrase
              ? "Everything Kivuli keeps in this browser is wiped, including the wallet's keys. Your 12-word recovery phrase becomes the only way to bring this wallet back. Make sure you have it before clearing."
              : "Everything Kivuli keeps in this browser is wiped. Sign-in isn't available in this build yet, so there's no way to bring this wallet back afterwards."}
        </p>
        <Input
          label="Type CLEAR to confirm"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && armed) void confirm();
          }}
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
        />
        <div className="flex items-center justify-center gap-3 pb-1">
          <Button variant="secondary" onClick={close} disabled={busy} className="rounded-full!">
            Cancel
          </Button>
          <Button
            variant={armed ? "danger-solid" : "ghost"}
            onClick={() => void confirm()}
            disabled={!armed}
            loading={busy}
            className="rounded-full!"
          >
            Clear
          </Button>
        </div>
      </div>
    </Modal>
  );
}
