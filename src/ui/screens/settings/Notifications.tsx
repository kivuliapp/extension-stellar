/**
 * Notifications (SET-11): exactly three toggles, each wired straight to its
 * notify* setting.
 */

import { Banner } from "../../components";
import { useSession } from "../../state/provider";
import {
  PageHeader,
  SavedFlash,
  SettingsLoadError,
  SettingsSkeleton,
  ToggleRow,
  useSettingsGate,
  useSettingsSaver,
} from "./shared";

export function NotificationsPage({ onBack }: { onBack: () => void }) {
  // Nothing delivers notifications in this build, so the toggles record an
  // intention rather than changing anything. Saying so beats three switches
  // that look like they work.
  const deliveryWired = useSession((s) => s.capabilities)?.notifications !== false;
  const { settings, error, retry } = useSettingsGate();
  const { savingKey, saved, save } = useSettingsSaver();

  return (
    <div className="h-full flex flex-col">
      <PageHeader title="Notifications" onBack={onBack} trailing={<SavedFlash visible={saved} />} />
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {error ? (
          <div className="px-2 pt-2">
            <SettingsLoadError message={error} onRetry={retry} />
          </div>
        ) : !settings ? (
          <SettingsSkeleton />
        ) : (
          <>
            {!deliveryWired && (
              <div className="px-2 pb-2">
                <Banner variant="info" title="Notifications aren't delivered yet">
                  Kivuli can't show system notifications in this version. These switches remember
                  what you want for when it can. Nothing is sent either way today.
                </Banner>
              </div>
            )}
            <ToggleRow
              label="Payments received"
              checked={settings.notifyPayments}
              disabled={savingKey === "notifyPayments"}
              onChange={(next) => void save("notifyPayments", { notifyPayments: next })}
            />
            <ToggleRow
              label="Security alerts"
              checked={settings.notifySecurity}
              disabled={savingKey === "notifySecurity"}
              onChange={(next) => void save("notifySecurity", { notifySecurity: next })}
            />
            <ToggleRow
              label="Product updates"
              checked={settings.notifyProduct}
              disabled={savingKey === "notifyProduct"}
              onChange={(next) => void save("notifyProduct", { notifyProduct: next })}
            />
          </>
        )}
      </div>
    </div>
  );
}
