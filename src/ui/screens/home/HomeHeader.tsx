/**
 * Home header (HOME-01): the @handle identity chip (opens Profile), the network
 * pill with ambient connection state (opens the network selector), and the
 * overflow menu. Identity is the Kivuli account — one @handle, no per-wallet
 * chrome on the anchor screen.
 */

import { useState, type ReactNode } from "react";
import { Bell, ChevronDown, Lock, Maximize2, PanelRight, Settings, SlidersHorizontal } from "lucide-react";
import { navigate } from "../../app/router";
import {
  Avatar,
  IconButton,
  KivuliMark,
  ListRow,
  Modal,
  Skeleton,
  Spinner,
  StatusDot,
} from "../../components";
import { useSession } from "../../state/provider";
import { openExternal } from "../../lib/external";
import {
  openSidePanelInCurrentWindow,
  sidePanelSupported,
  surfaceFromPathname,
} from "../../../lib/side-panel";
import { messageOf, shortNetworkName } from "./lib";

export type ConnectionState = "ok" | "degraded" | "offline";

const DOT: Record<ConnectionState, { variant: "success" | "warning" | "danger"; label: string }> = {
  ok: { variant: "success", label: "Connected" },
  degraded: { variant: "warning", label: "Connection degraded" },
  offline: { variant: "danger", label: "Offline" },
};

export function HomeHeader({
  handle,
  connection,
  loginEnabled = true,
}: {
  /** Bare handle ("maya"); null while the session is still loading. */
  handle: string | null;
  connection: ConnectionState;
  /** False on builds without Kivuli sign-in — no identity chip, no skeleton. */
  loginEnabled?: boolean;
}) {
  const networks = useSession((s) => s.networks);
  const activeNetworkId = useSession((s) => s.activeNetworkId);
  const capabilities = useSession((s) => s.capabilities);
  const lock = useSession((s) => s.lock);
  const pushToast = useSession((s) => s.pushToast);

  const [menuOpen, setMenuOpen] = useState(false);
  const [locking, setLocking] = useState(false);

  const network = networks.find((n) => n.id === activeNetworkId) ?? networks[0] ?? null;
  const dot = DOT[connection];
  // null capabilities means the fetch failed, not "no notifications" — assume enabled.
  const notificationsOk = capabilities?.notifications !== false;

  const lockNow = async () => {
    setLocking(true);
    try {
      await lock();
    } catch (err) {
      pushToast("error", "Couldn't lock", messageOf(err));
    } finally {
      setLocking(false);
      setMenuOpen(false);
    }
  };

  return (
    <header className="flex items-center gap-1.5 pl-2.5 pr-1.5 py-2 border-b border-border-subtle shrink-0">
      {handle ? (
        <button
          type="button"
          onClick={() => navigate("/profile")}
          aria-label={`Profile: @${handle}`}
          className={
            "flex items-center gap-2 min-w-0 flex-1 justify-start px-1 py-1 rounded-md " +
            "hover:bg-surface-hover active:bg-surface-pressed transition-colors duration-(--motion-fast) ease-standard"
          }
        >
          <Avatar address={handle} size={28} />
          <span className="text-body-strong text-content truncate" translate="no">
            @{handle}
          </span>
          <ChevronDown size={13} aria-hidden="true" className="text-content-faint shrink-0" />
        </button>
      ) : loginEnabled ? (
        <span className="flex items-center gap-2 flex-1 px-1 py-1" aria-hidden="true">
          <Skeleton circle className="h-7 w-7" />
          <Skeleton className="h-4 w-20" />
        </span>
      ) : (
        // Loginless build: no identity exists, so no chip and no shimmer — just
        // the app mark where the @handle would be.
        <span className="flex items-center gap-2 min-w-0 flex-1 px-1 py-1">
          <KivuliMark size={26} />
          <span className="text-body-strong text-content truncate">Kivuli</span>
        </span>
      )}

      <button
        type="button"
        onClick={() => navigate("/networks")}
        title={network?.name ?? "Networks"}
        aria-label={`Network: ${network?.name ?? "unknown"}, ${dot.label}. Choose network`}
        className={
          "flex items-center gap-1.5 h-8 px-2.5 rounded-full shrink-0 " +
          "bg-surface-overlay border border-border-subtle text-caption text-content " +
          "hover:bg-surface-hover active:bg-surface-pressed transition-colors duration-(--motion-fast) ease-standard"
        }
      >
        <StatusDot variant={dot.variant} label={dot.label} />
        <span className="truncate max-w-20">
          {network ? shortNetworkName(network.name) : "Network"}
        </span>
        <ChevronDown size={12} aria-hidden="true" className="text-content-faint shrink-0" />
      </button>

      <IconButton label="Menu" size="sm" onClick={() => setMenuOpen(true)} aria-haspopup="dialog">
        <SlidersHorizontal size={17} aria-hidden="true" />
      </IconButton>

      <Modal open={menuOpen} onClose={() => (locking ? undefined : setMenuOpen(false))} title="Menu" sheet>
        {notificationsOk && (
          <ListRow
            onPress={() => {
              setMenuOpen(false);
              navigate("/notifications");
            }}
            leading={<MenuIcon icon={<Bell size={15} aria-hidden="true" />} />}
            title="Notifications"
            subtitle="Payments and security alerts"
          />
        )}
        <ListRow
          onPress={() => {
            setMenuOpen(false);
            // Same page, same bridge — the frame param picks the wider shell.
            // The popup closes itself: leaving both open would have two views
            // of one wallet racing each other's refreshes.
            // Through the shared helper so Storybook and the mock preview —
            // which have no `chrome` at all — render this screen instead of
            // throwing on the click.
            const runtime = (globalThis as { chrome?: { runtime?: { getURL?: (p: string) => string } } })
              .chrome?.runtime;
            const url = runtime?.getURL?.("src/ui/popup.html?frame=expanded#/home");
            if (url && openExternal(url)) window.close();
            else pushToast("info", "Expanded view", "Available when Kivuli runs as an extension.");
          }}
          leading={<MenuIcon icon={<Maximize2 size={15} aria-hidden="true" />} />}
          title="Expand view"
          subtitle="Open Kivuli in a full browser tab"
        />
        {/* Hidden rather than disabled when chrome.sidePanel is absent (Storybook,
            the mock preview, non-Chrome Chromium) — and when this document IS the
            panel, where the row could only reopen the surface it lives in. */}
        {sidePanelSupported() && surfaceFromPathname(window.location.pathname) !== "side-panel" && (
          <ListRow
            onPress={() => {
              setMenuOpen(false);
              // sidePanel.open must ride the menu tap's user gesture. The popup
              // closes only once the panel is actually open — a failure leaves
              // the user where they were, not staring at nothing.
              void openSidePanelInCurrentWindow().then(
                (opened) => {
                  if (opened) window.close();
                  else pushToast("info", "Side panel", "Available when Kivuli runs as an extension.");
                },
                (err: unknown) => pushToast("error", "Couldn't open the side panel", messageOf(err)),
              );
            }}
            leading={<MenuIcon icon={<PanelRight size={15} aria-hidden="true" />} />}
            title="Open in side panel"
            subtitle="Keep Kivuli beside the page"
          />
        )}
        <ListRow
          onPress={() => void lockNow()}
          disabled={locking}
          leading={<MenuIcon icon={<Lock size={15} aria-hidden="true" />} />}
          title="Lock now"
          subtitle="Your passcode is required to unlock spending"
          trailing={locking ? <Spinner size={14} /> : undefined}
        />
        <ListRow
          onPress={() => {
            setMenuOpen(false);
            navigate("/settings");
          }}
          leading={<MenuIcon icon={<Settings size={15} aria-hidden="true" />} />}
          title="Settings"
          subtitle="Security, privacy, and preferences"
        />
      </Modal>
    </header>
  );
}

function MenuIcon({ icon }: { icon: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-surface-overlay border border-border-subtle text-content-muted"
    >
      {icon}
    </span>
  );
}
