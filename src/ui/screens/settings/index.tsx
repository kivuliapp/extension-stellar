/**
 * Settings — a root list (SET-01) plus internal subpages held in component
 * state (multi-step flows never leak into the route). Contacts and Networks
 * are their own screens and get plain navigation rows; everything else is a
 * page inside this stack.
 */

import { useRef, useState } from "react";
import { X } from "lucide-react";
import { IconButton } from "../../components";
import { goBack, navigate } from "../../app/router";
import { useSession } from "../../state/provider";
import { AboutPage } from "./About";
import { AdvancedPage } from "./Advanced";
import { DeveloperPage, StateLogsPage } from "./StateLogs";
import { ExperimentalPage } from "./Experimental";
import { ExportKeyPage } from "./ExportKey";
import { GeneralPage } from "./General";
import { HelpPage } from "./Help";
import { NotificationsPage } from "./Notifications";
import { PasscodePage } from "./Passcode";
import { RecoveryPhrasePage } from "./RecoveryPhrase";
import { SecurityPage } from "./Security";
import { SettingRow } from "./shared";

type Page =
  | "root"
  | "general"
  | "security"
  | "passcode"
  | "phrase"
  | "export-key"
  | "advanced"
  | "state-logs"
  | "developer"
  | "notifications"
  | "experimental"
  | "about"
  | "help";

/** #/settings/<segment> deep links → the page (or the page hosting the dialog). */
const ROUTE_PAGE: Record<string, Page> = {
  general: "general",
  security: "security",
  "auto-lock": "security",
  "change-passcode": "passcode",
  "recovery-phrase": "phrase",
  "export-key": "export-key",
  advanced: "advanced",
  "clear-device": "advanced",
  "state-logs": "state-logs",
  developer: "developer",
  notifications: "notifications",
  experimental: "experimental",
  about: "about",
  help: "help",
};

export function Settings({ initialPage }: { initialPage?: string }) {
  /** A deep-linked dialog belongs to the first render, not to every return. */
  const deepConsumed = useRef(false);
  const capabilities = useSession((s) => s.capabilities);
  // The phrase page only means something where a phrase exists; a deep link on a
  // login build would otherwise render a passcode form whose reveal can only
  // dead-end (the bug class WalletCapabilities exists to prevent). The Security
  // row is gated the same way — this covers the route.
  const hasPhrase = capabilities?.localVault === true;
  const [page, setPage] = useState<Page>(() => {
    const target = ROUTE_PAGE[initialPage ?? ""] ?? "root";
    return target === "phrase" && !hasPhrase ? "security" : target;
  });
  // Deep-linked sheet/dialog (auto-lock, clear-device) — cleared once the user
  // leaves the page so revisits inside the stack don't re-open it.
  const [deep, setDeep] = useState<string | null>(initialPage ?? null);
  const toRoot = () => {
    setDeep(null);
    setPage("root");
  };

  if (page === "general") return <GeneralPage onBack={toRoot} />;
  if (page === "security")
    return (
      <SecurityPage
        onBack={toRoot}
        onChangePasscode={() => setPage("passcode")}
        onRevealPhrase={() => setPage("phrase")}
        onExportKey={() => setPage("export-key")}
        initialAutoLockOpen={deep === "auto-lock"}
      />
    );
  if (page === "passcode") return <PasscodePage onBack={() => setPage("security")} />;
  if (page === "phrase" && hasPhrase)
    return <RecoveryPhrasePage onBack={() => setPage("security")} />;
  if (page === "export-key") return <ExportKeyPage onBack={() => setPage("security")} />;
  if (page === "advanced")
    return (
      <AdvancedPage
        onBack={toRoot}
        onStateLogs={() => setPage("state-logs")}
        onDeveloper={() => setPage("developer")}
        // Consumed once: coming BACK from State logs would otherwise re-open
        // the typed-CLEAR dialog, because the deep link is still in the URL.
        initialClearOpen={deep === "clear-device" && !deepConsumed.current}
      />
    );
  if (page === "state-logs") {
    deepConsumed.current = true;
    return <StateLogsPage onBack={() => setPage("advanced")} />;
  }
  if (page === "developer") {
    deepConsumed.current = true;
    return <DeveloperPage onBack={() => setPage("advanced")} />;
  }
  if (page === "notifications") return <NotificationsPage onBack={toRoot} />;
  if (page === "experimental") return <ExperimentalPage onBack={toRoot} />;
  if (page === "about") return <AboutPage onBack={toRoot} />;
  if (page === "help") return <HelpPage onBack={toRoot} />;
  return <Root onOpen={setPage} />;
}

function Root({ onOpen }: { onOpen: (page: Page) => void }) {
  const lock = useSession((s) => s.lock);
  const [locking, setLocking] = useState(false);

  const lockNow = async () => {
    if (locking) return;
    setLocking(true);
    try {
      await lock(); // the shell swaps to the unlock screen once vault state refreshes
    } finally {
      setLocking(false);
    }
  };

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 shrink-0 bg-surface-raised border-b border-border-subtle">
        <h1 className="text-heading text-content m-0">Settings</h1>
        <IconButton label="Close" size="sm" onClick={() => goBack()} className="-mr-1.5">
          <X size={18} aria-hidden="true" />
        </IconButton>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-2">
        <SettingRow title="General" onPress={() => onOpen("general")} />
        <SettingRow title="Security & privacy" onPress={() => onOpen("security")} />
        <SettingRow title="Contacts" onPress={() => navigate("/contacts")} />
        <SettingRow title="Networks" onPress={() => navigate("/networks")} />
        <SettingRow title="Advanced" onPress={() => onOpen("advanced")} />
        <SettingRow title="Notifications" onPress={() => onOpen("notifications")} />
        <SettingRow title="Experimental" onPress={() => onOpen("experimental")} />
        <SettingRow title="About" onPress={() => onOpen("about")} />
        {/* In-stack page: chevron, not the ↗ external affordance (the Help page's
            genuinely outbound rows keep it). */}
        <SettingRow title="Help & support" onPress={() => onOpen("help")} />
      </div>

      <div className="shrink-0 px-4 pb-4 pt-1">
        <button
          type="button"
          onClick={() => void lockNow()}
          disabled={locking}
          className="text-body text-accent hover:text-accent-hover text-left transition-colors duration-(--motion-fast) ease-standard disabled:opacity-45"
        >
          Lock wallet
        </button>
      </div>
    </div>
  );
}
