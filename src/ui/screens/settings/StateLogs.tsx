/**
 * State logs (Settings → Advanced) and the developer options beside them.
 *
 * What the wallet believes about itself, in numbers: when it last scanned, where
 * its cursor sits, how many notes and receive addresses it holds. This is the
 * screen that answers "why is my money not showing up" without a debugger
 * attached.
 *
 * Deliberately no addresses, counterparties or amounts. A diagnostics panel gets
 * pasted into support threads and screenshots, and in a wallet whose entire
 * purpose is that its addresses cannot be linked, that paste must not be the
 * thing that links them.
 */

import { useCallback, useEffect, useState } from "react";
import { Banner, Button, ConfirmDialog, ListRow } from "../../components";
import { formatRelativeTime } from "../../lib/format";
import { useServices, useSession } from "../../state/provider";
import type { Diagnostics } from "../../services/types";
import { errorMessage, PageHeader, ToggleRow } from "./shared";

export function StateLogsPage({ onBack }: { onBack: () => void }) {
  const services = useServices();
  const pushToast = useSession((s) => s.pushToast);
  const [data, setData] = useState<Diagnostics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => {
    setError(null);
    services.getDiagnostics().then(setData, (err: unknown) => setError(errorMessage(err)));
  }, [services]);

  useEffect(load, [load]);

  const copy = async () => {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      pushToast("error", "Couldn't copy", "Clipboard access was blocked.");
    }
  };

  return (
    <div className="h-full flex flex-col">
      <PageHeader title="State logs" onBack={onBack} />
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {error ? (
          <div className="px-2">
            <Banner
              variant="danger"
              title="Couldn't read the wallet's state"
              action={
                <Button size="sm" variant="secondary" onClick={load}>
                  Retry
                </Button>
              }
            >
              {error}
            </Banner>
          </div>
        ) : !data ? (
          <p className="text-body-sm text-content-muted px-4 py-3 m-0">Reading…</p>
        ) : (
          <>
            {data.scan.error && (
              <div className="px-2 pb-2">
                <Banner variant="warning" title="The last check didn't finish">
                  {data.scan.error}
                </Banner>
              </div>
            )}

            <Row label="Version" value={data.version} />
            <Row label="Active network" value={data.network} />
            <Row label="Chains" value={data.chains.join(", ")} />

            <SectionLabel>Checking for money</SectionLabel>
            <Row
              label="Last checked"
              value={
                data.scan.scanning
                  ? "Checking now…"
                  : data.scan.lastScanAt
                    ? formatRelativeTime(data.scan.lastScanAt)
                    : "Never"
              }
            />
            <Row label="Every" value={`${data.settings.scanIntervalMinutes} min`} />
            <Row label="Resuming from ledger" value={data.scan.nextFromLedger ?? "the beginning"} />
            <Row label="Payments found" value={String(data.scan.noteCount)} />

            <SectionLabel>Your receive addresses</SectionLabel>
            <Row label="Handed out" value={String(data.receive.addressCount)} />
            <Row label="Still unused" value={String(data.receive.unusedCount)} />
            <Row label="Next on the ladder" value={`#${data.receive.nextIndex}`} />

            <SectionLabel>This device</SectionLabel>
            <Row label="Connected sites" value={String(data.connections)} />
            <Row label="Imported tokens" value={String(data.importedTokens)} />
            <Row label="History entries" value={String(data.activityEntries)} />
            <Row label="Locks after" value={`${data.settings.autoLockMinutes} min idle`} />
            <Row label="Custom RPC" value={data.settings.customRpc ? "Yes" : "No"} />

            <div className="px-4 pt-4 pb-2 flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => void copy()}>
                {copied ? "Copied" : "Copy for support"}
              </Button>
              <Button size="sm" variant="ghost" onClick={load}>
                Refresh
              </Button>
            </div>
            <p className="text-caption text-content-faint px-4 pb-3 m-0">
              Counts and timings only: no addresses, amounts, or who you paid.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-micro uppercase text-content-muted px-4 pt-4 pb-1 m-0">{children}</p>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2">
      <span className="text-body-sm text-content-muted">{label}</span>
      <span translate="no" className="text-mono-body text-content text-right break-all">
        {value}
      </span>
    </div>
  );
}

/**
 * Developer options. Everything here acts on local state only — nothing spends,
 * nothing signs, and nothing touches the recovery phrase, so the worst outcome
 * is a re-scan.
 */
export function DeveloperPage({ onBack }: { onBack: () => void }) {
  const services = useServices();
  const pushToast = useSession((s) => s.pushToast);
  const settings = useSession((s) => s.settings);
  const saveSettings = useSession((s) => s.saveSettings);
  const [scanning, setScanning] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [savingDevMode, setSavingDevMode] = useState(false);

  const toggleDeveloperMode = async (next: boolean) => {
    setSavingDevMode(true);
    try {
      await saveSettings({ developerMode: next });
    } catch (err) {
      pushToast("error", "Couldn't update developer options", errorMessage(err));
    } finally {
      setSavingDevMode(false);
    }
  };

  const rescan = async () => {
    setScanning(true);
    try {
      await services.scanNow();
      pushToast("success", "Check complete");
    } catch (err) {
      pushToast("error", "The check didn't finish", errorMessage(err));
    } finally {
      setScanning(false);
    }
  };

  const clearHistory = async () => {
    setClearing(true);
    try {
      await services.clearActivity();
      setClearOpen(false);
      pushToast("success", "History cleared");
    } catch (err) {
      pushToast("error", "Couldn't clear your history", errorMessage(err));
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="h-full flex flex-col">
      <PageHeader title="Developer options" onBack={onBack} />
      <div className="flex-1 overflow-y-auto px-2 py-2">
        <ListRow
          onPress={() => void rescan()}
          disabled={scanning}
          title="Check for money now"
          subtitle="Runs the scan that normally happens on a timer"
        />
        <ListRow
          onPress={() => setClearOpen(true)}
          title="Clear activity data"
          subtitle="Deletes this device's record of what you sent and moved"
        />
        <ToggleRow
          label="Show technical error details"
          checked={settings?.developerMode ?? false}
          disabled={savingDevMode || !settings}
          onChange={(next) => void toggleDeveloperMode(next)}
        />
        <p className="text-caption text-content-faint px-4 pb-1 m-0">
          When something fails, adds a collapsible section with the underlying
          error text. Endpoints are redacted; the plain explanation always shows
          either way.
        </p>
        <p className="text-caption text-content-faint px-4 pt-3 m-0">
          Your money and your recovery phrase are untouched by anything on this screen.
        </p>
      </div>

      <ConfirmDialog
        open={clearOpen}
        title="Clear activity data?"
        // Said plainly because it is true: there is no server copy and no
        // indexer to re-read. Once this is gone the wallet cannot tell the user
        // what it did, even though the transactions remain on-chain.
        body="Kivuli keeps this history only on this device, so clearing it cannot be undone. Your balances and the transactions themselves are unaffected."
        confirmLabel="Clear history"
        destructive
        loading={clearing}
        onConfirm={() => void clearHistory()}
        onClose={() => setClearOpen(false)}
      />
    </div>
  );
}
