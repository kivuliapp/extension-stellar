/**
 * Security & privacy (SET-03): change passcode, recovery-phrase reveal (local
 * builds only — capabilities.localVault), auto-lock (SET-06 sheet), connected
 * sites, and clearing the on-device activity list.
 */

import { useState } from "react";
import { navigate } from "../../app/router";
import { useServices, useSession } from "../../state/provider";
import { ConfirmDialog } from "../../components";
import {
  errorMessage,
  OptionSheet,
  PageHeader,
  SavedFlash,
  SettingRow,
  SettingsLoadError,
  SettingsSkeleton,
  useSettingsGate,
  useSettingsSaver,
} from "./shared";

const AUTO_LOCK_OPTIONS: { value: number; label: string }[] = [
  { value: 1, label: "1 minute" },
  { value: 5, label: "5 minutes" },
  { value: 15, label: "15 minutes" },
  { value: 30, label: "30 minutes" },
  { value: 60, label: "1 hour" },
];

function autoLockLabel(minutes: number): string {
  return minutes >= 60 ? "1 hour" : `${minutes} min`;
}

export function SecurityPage({
  onBack,
  onChangePasscode,
  onRevealPhrase,
  onExportKey,
  initialAutoLockOpen = false,
}: {
  onBack: () => void;
  onChangePasscode: () => void;
  onRevealPhrase: () => void;
  onExportKey: () => void;
  /** Deep link (#/settings/auto-lock) — open the SET-06 sheet on mount. */
  initialAutoLockOpen?: boolean;
}) {
  const { settings, error, retry } = useSettingsGate();
  const { saved, save } = useSettingsSaver();
  const pushToast = useSession((s) => s.pushToast);
  const capabilities = useSession((s) => s.capabilities);
  // Phrase reveal exists only where a phrase does (local-vault builds).
  const hasPhrase = capabilities?.localVault === true;

  const [autoLockOpen, setAutoLockOpen] = useState(initialAutoLockOpen);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const services = useServices();

  const clearActivity = async () => {
    setClearing(true);
    try {
      await services.clearActivity();
      setClearOpen(false);
      pushToast("success", "Activity data cleared");
    } catch (err) {
      pushToast("error", "Couldn't clear your activity", errorMessage(err));
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="h-full flex flex-col">
      <PageHeader
        title="Security & privacy"
        onBack={onBack}
        trailing={<SavedFlash visible={saved} />}
      />
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {error ? (
          <div className="px-2 pt-2">
            <SettingsLoadError message={error} onRetry={retry} />
          </div>
        ) : !settings ? (
          <SettingsSkeleton />
        ) : (
          <>
            <SettingRow title="Change passcode" onPress={onChangePasscode} />
            {hasPhrase && <SettingRow title="Recovery phrase" onPress={onRevealPhrase} />}
            <SettingRow title="Export secret key" onPress={onExportKey} />
            <SettingRow
              title="Auto-lock"
              value={autoLockLabel(settings.autoLockMinutes)}
              onPress={() => setAutoLockOpen(true)}
            />
            <SettingRow title="Connected sites" onPress={() => navigate("/connected-sites")} />
            <SettingRow title="Clear activity data" onPress={() => setClearOpen(true)} />
          </>
        )}
      </div>

      {settings && (
        <OptionSheet
          open={autoLockOpen}
          onClose={() => setAutoLockOpen(false)}
          title="Lock after"
          value={settings.autoLockMinutes}
          options={AUTO_LOCK_OPTIONS}
          onSelect={(autoLockMinutes) => void save("autoLockMinutes", { autoLockMinutes })}
        />
      )}

      <ConfirmDialog
        open={clearOpen}
        title="Clear activity data?"
        // No server copy, no indexer: this record exists here or nowhere. The
        // transactions themselves stay on-chain — what is lost is the wallet's
        // ability to tell the user which of them were its own.
        body="Kivuli keeps your history only on this device, so clearing it can't be undone. Your balances and the transactions themselves are unaffected."
        confirmLabel="Clear history"
        destructive
        loading={clearing}
        onConfirm={() => void clearActivity()}
        onClose={() => setClearOpen(false)}
      />
    </div>
  );
}
