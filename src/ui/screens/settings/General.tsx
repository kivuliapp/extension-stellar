/**
 * General (SET-02): display currency, language, theme — each picked from a
 * bottom option sheet — plus the hide-small-balances toggle.
 */

import { useState } from "react";
import type { UiSettings } from "../../services/types";
import {
  OptionSheet,
  PageHeader,
  SavedFlash,
  SettingRow,
  SettingsLoadError,
  SettingsSkeleton,
  ToggleRow,
  useSettingsGate,
  useSettingsSaver,
} from "./shared";

const CURRENCY_OPTIONS: { value: UiSettings["currency"]; label: string }[] = [
  { value: "USD", label: "USD · US dollar" },
  { value: "EUR", label: "EUR · euro" },
  { value: "GBP", label: "GBP · pound sterling" },
];

const THEME_OPTIONS: { value: UiSettings["theme"]; label: string }[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "system", label: "System" },
];

const THEME_LABEL: Record<UiSettings["theme"], string> = {
  dark: "Dark",
  light: "Light",
  system: "System",
};

/** English-only for now; the row still opens a sheet so the pattern holds. */
const LANGUAGE_OPTIONS = [{ value: "en", label: "English" }] as const;

type Sheet = "currency" | "language" | "theme" | null;

export function GeneralPage({ onBack }: { onBack: () => void }) {
  const { settings, error, retry } = useSettingsGate();
  const { savingKey, saved, save } = useSettingsSaver();
  const [sheet, setSheet] = useState<Sheet>(null);
  const closeSheet = () => setSheet(null);

  return (
    <div className="h-full flex flex-col">
      <PageHeader title="General" onBack={onBack} trailing={<SavedFlash visible={saved} />} />
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {error ? (
          <div className="px-2 pt-2">
            <SettingsLoadError message={error} onRetry={retry} />
          </div>
        ) : !settings ? (
          <SettingsSkeleton />
        ) : (
          <>
            <SettingRow
              title="Display currency"
              value={settings.currency}
              onPress={() => setSheet("currency")}
            />
            <SettingRow title="Language" value="English" onPress={() => setSheet("language")} />
            <SettingRow
              title="Theme"
              value={THEME_LABEL[settings.theme]}
              onPress={() => setSheet("theme")}
            />
            <ToggleRow
              label="Hide small balances"
              checked={settings.hideBalances}
              disabled={savingKey === "hideBalances"}
              onChange={(next) => void save("hideBalances", { hideBalances: next })}
            />
          </>
        )}
      </div>

      {settings && (
        <>
          <OptionSheet
            open={sheet === "currency"}
            onClose={closeSheet}
            title="Display currency"
            value={settings.currency}
            options={CURRENCY_OPTIONS}
            onSelect={(currency) => void save("currency", { currency })}
          />
          <OptionSheet
            open={sheet === "language"}
            onClose={closeSheet}
            title="Language"
            value="en"
            options={LANGUAGE_OPTIONS}
            onSelect={() => {}}
          />
          <OptionSheet
            open={sheet === "theme"}
            onClose={closeSheet}
            title="Theme"
            value={settings.theme}
            options={THEME_OPTIONS}
            onSelect={(theme) => void save("theme", { theme })}
          />
        </>
      )}
    </div>
  );
}
