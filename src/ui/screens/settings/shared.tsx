/**
 * Shared plumbing for the settings pages: the settings load gate (skeleton /
 * error / retry), the save-with-feedback hook, and the small presentation
 * pieces every settings page composes (raised page header, plain setting rows,
 * toggle rows, the bottom option sheet). Local to this directory on purpose —
 * nothing here is a general primitive yet.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowUpRight, ChevronRight } from "lucide-react";
import { Banner, Button, IconButton, Modal, Skeleton, Toggle } from "../../components";
import { cx } from "../../lib/cx";
import { errorMessage } from "../../lib/errors";
import { useServices, useSession } from "../../state/provider";
import type { UiSettings } from "../../services/types";

/**
 * Build identity, read from the installed manifest so About (and any bug report
 * quoting it) can never disagree with the build that is actually running.
 * Storybook and the demo render outside an extension context, where there is no
 * manifest to read — they show "dev".
 */
export const APP_VERSION: string =
  typeof chrome !== "undefined" && chrome.runtime?.getManifest
    ? chrome.runtime.getManifest().version
    : "dev";

// The one shared curated-copy helper; re-exported so settings pages keep their import.
export { errorMessage };

/**
 * Settings live in the session store; this gate covers the not-yet-loaded and
 * load-failed states. When the store has no settings it probes the service —
 * success triggers a session refresh, failure becomes an inline error + retry.
 */
export function useSettingsGate() {
  const settings = useSession((s) => s.settings);
  const refresh = useSession((s) => s.refresh);
  const services = useServices();
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (settings) return;
    let alive = true;
    services.getSettings().then(
      () => {
        if (alive) void refresh();
      },
      (err: unknown) => {
        if (alive) setError(errorMessage(err, "Couldn't reach the wallet service."));
      },
    );
    return () => {
      alive = false;
    };
  }, [settings, attempt, services, refresh]);

  const retry = useCallback(() => {
    setError(null);
    setAttempt((n) => n + 1);
  }, []);

  return { settings, error, retry };
}

/**
 * Persist a settings patch with feedback: the changed control disables while
 * saving (savingKey), success flashes a quiet "Saved" status, failure becomes
 * an error toast (the store keeps the previous value, so nothing lies).
 */
export function useSettingsSaver() {
  const saveSettings = useSession((s) => s.saveSettings);
  const pushToast = useSession((s) => s.pushToast);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const save = useCallback(
    async (key: keyof UiSettings, patch: Partial<UiSettings>) => {
      setSavingKey(key);
      setSaved(false);
      try {
        await saveSettings(patch);
        setSaved(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setSaved(false), 1800);
      } catch (err) {
        pushToast("error", "Couldn't save that setting", errorMessage(err));
      } finally {
        setSavingKey(null);
      }
    },
    [saveSettings, pushToast],
  );

  return { savingKey, saved, save };
}

/** Quiet confirmation in the page header; always mounted so aria-live fires. */
export function SavedFlash({ visible }: { visible: boolean }) {
  return (
    <span role="status" aria-live="polite" className="text-caption text-success">
      {visible ? "Saved" : ""}
    </span>
  );
}

/** List-shaped loading placeholder for settings pages. */
export function SettingsSkeleton() {
  return (
    <div role="status" aria-label="Loading settings" className="flex flex-col gap-4 px-2 pt-4">
      <Skeleton className="h-5 w-2/5" />
      <Skeleton className="h-5 w-1/2" />
      <Skeleton className="h-5 w-2/5" />
      <Skeleton className="h-5 w-3/5" />
    </div>
  );
}

export function SettingsLoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Banner
      variant="danger"
      title="Couldn't load settings"
      action={
        <Button size="sm" variant="secondary" onClick={onRetry}>
          Retry
        </Button>
      }
    >
      {message}
    </Banner>
  );
}

/**
 * Settings page header: raised band, centered display-font title, back on the
 * left. Same skeleton as the shared StepHeader but styled to the settings
 * frames (SET-02…SET-14) — a promotion candidate once other areas adopt it.
 */
export function PageHeader({
  title,
  onBack,
  trailing,
}: {
  title: string;
  onBack?: () => void;
  trailing?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-1 px-2 py-2 shrink-0 bg-surface-raised border-b border-border-subtle">
      <span className="w-10 inline-flex">
        {onBack && (
          <IconButton label="Back" size="sm" onClick={onBack}>
            <ArrowLeft size={18} aria-hidden="true" />
          </IconButton>
        )}
      </span>
      <h1 className="flex-1 min-w-0 text-center text-heading text-content m-0 truncate">{title}</h1>
      <span className="w-10 inline-flex justify-end items-center">{trailing}</span>
    </div>
  );
}

/**
 * Plain settings row (SET-01/02/03…): quiet title, optional value on the
 * right, chevron for internal pages or ↗ for links that leave the popup.
 */
export function SettingRow({
  title,
  value,
  onPress,
  external = false,
  className,
}: {
  title: string;
  value?: string;
  onPress: () => void;
  /** Renders the outward arrow instead of a chevron (opens outside this page stack). */
  external?: boolean;
  className?: string;
}) {
  const Arrow = external ? ArrowUpRight : ChevronRight;
  return (
    <button
      type="button"
      onClick={onPress}
      className={cx(
        "flex w-full items-center gap-2 h-14 px-4 rounded-md text-left",
        "transition-colors duration-(--motion-fast) ease-standard",
        "hover:bg-surface-hover active:bg-surface-pressed",
        className,
      )}
    >
      <span className="flex-1 min-w-0 text-body text-content truncate">{title}</span>
      {value && <span className="shrink-0 text-body text-content-muted">{value}</span>}
      <Arrow
        size={16}
        aria-hidden="true"
        className={cx("shrink-0", external ? "text-content-muted" : "text-content-faint")}
      />
    </button>
  );
}

/** Toggle row sized to match SettingRow so mixed lists sit on one rhythm. */
export function ToggleRow({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center h-14 px-4">
      <Toggle label={label} checked={checked} onChange={onChange} disabled={disabled} className="flex-1" />
    </div>
  );
}

export interface SheetOption<T extends string | number> {
  value: T;
  label: string;
}

/**
 * Single-choice bottom sheet (SET-06 "Lock after"): tap an option to pick it
 * and close; the current choice is the raised, outlined row.
 */
export function OptionSheet<T extends string | number>({
  open,
  onClose,
  title,
  value,
  options,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  value: T;
  options: readonly SheetOption<T>[];
  onSelect: (value: T) => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} sheet>
      {/* Plain tap-to-pick buttons, not a listbox: each row is its own Tab stop
          and there's no arrow-key model, so composite-widget roles would lie to
          AT. The current choice is conveyed with aria-pressed. */}
      <div className="flex flex-col gap-1 pb-2">
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                if (!selected) onSelect(option.value);
                onClose();
              }}
              className={cx(
                "w-full text-left px-3 py-2.5 rounded-md text-body text-content border",
                "transition-colors duration-(--motion-fast) ease-standard",
                selected
                  ? "bg-surface-hover border-border"
                  : "border-transparent hover:bg-surface-hover active:bg-surface-pressed",
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
