/**
 * Network selector (NET-01, 629:917): the curated built-in list with health
 * dots. Deliberately NO add-custom-network surface — a user-supplied endpoint
 * can observe wallet activity from one IP (ux-research §12), so Kivuli ships a
 * vetted list only. Any custom entries an older build left behind are simply
 * not shown here. v1 ships a single row (Stellar Testnet), so this is mostly a
 * display; the switching machinery stays wired for the day a second row lands.
 */

import { useState } from "react";
import { Check, X } from "lucide-react";
import { goBack } from "../../app/router";
import {
  ConfirmDialog,
  IconButton,
  SkeletonList,
  Spinner,
  StatusDot,
} from "../../components";
import { cx } from "../../lib/cx";
import type { Network, WalletService } from "../../services/types";
import { useSession } from "../../state/provider";
import { LoadErrorBanner, messageOf, useServiceLoad } from "./common";

interface NetworksData {
  networks: Network[];
  activeId: string;
}

const fetchNetworks = async (svc: WalletService): Promise<NetworksData> => {
  const [networks, activeId] = await Promise.all([svc.listNetworks(), svc.getActiveNetworkId()]);
  return { networks: networks.filter((n) => n.kind === "builtin"), activeId };
};

export function Networks() {
  const sessionSetActive = useSession((s) => s.setActiveNetwork);
  const pushToast = useSession((s) => s.pushToast);
  const { data, loading, error, retry } = useServiceLoad(fetchNetworks);

  const [localActiveId, setLocalActiveId] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Network | null>(null);

  const networks = data?.networks ?? [];
  const activeId = localActiveId ?? data?.activeId ?? null;
  const active = networks.find((n) => n.id === activeId) ?? null;

  const activate = async (network: Network) => {
    setConfirming(null);
    setPendingId(network.id);
    try {
      await sessionSetActive(network.id);
      setLocalActiveId(network.id);
      pushToast("success", "Active network changed", `${network.name} is now the default for new activity.`);
    } catch (err) {
      pushToast("error", "Couldn't switch network", messageOf(err));
    } finally {
      setPendingId(null);
    }
  };

  // Confirmed, never immediate: the inbox and history are per-network views,
  // and a mistaken tap that silently emptied both reads as lost money.
  const requestActivate = (network: Network) => {
    if (pendingId || network.id === activeId) return;
    setConfirming(network);
  };

  return (
    <div className="h-full flex flex-col">
      <header className="flex items-center justify-between pl-4 pr-2 py-2.5 border-b border-border-subtle shrink-0">
        <h1 className="text-heading text-content m-0">Networks</h1>
        <IconButton label="Close" size="sm" onClick={() => goBack()}>
          <X size={18} aria-hidden="true" />
        </IconButton>
      </header>
      <div className="flex-1 overflow-y-auto px-3 pb-4 pt-2">
        {loading ? (
          <SkeletonList rows={4} withAvatar={false} />
        ) : error ? (
          <LoadErrorBanner title="Couldn't load networks" error={error} onRetry={retry} className="mt-2" />
        ) : data ? (
          <>
            {networks.map((n) => (
              <NetworkRow
                key={n.id}
                network={n}
                active={n.id === activeId}
                pending={n.id === pendingId}
                disabled={pendingId != null && n.id !== pendingId}
                onActivate={() => requestActivate(n)}
              />
            ))}
            <p className="text-caption text-content-faint px-3 py-1.5 m-0">
              Kivuli runs on Stellar Testnet in this version. Mainnet arrives
              once the protocol's security review is complete.
            </p>
          </>
        ) : null}
      </div>

      <ConfirmDialog
        open={confirming != null}
        title={confirming ? `Switch to ${confirming.name}?` : ""}
        body={
          confirming
            ? `Kivuli runs on one network at a time. Your balances, inbox and history will show ${confirming.name} activity only${
                active ? `. Nothing on ${active.name} is lost: switch back and Kivuli re-checks your addresses there` : ""
              }.${confirming.testnet ? " This is a test network; its XLM has no value." : ""}`
            : ""
        }
        confirmLabel="Switch network"
        loading={pendingId != null}
        onConfirm={() => confirming && void activate(confirming)}
        onClose={() => setConfirming(null)}
      />
    </div>
  );
}

/** Name + health dot + active check. Health is ambient — no API yet, so "Healthy". */
function NetworkRow({
  network,
  active,
  pending,
  disabled,
  onActivate,
}: {
  network: Network;
  active: boolean;
  pending: boolean;
  disabled: boolean;
  onActivate: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onActivate}
      disabled={disabled}
      aria-pressed={active}
      aria-label={active ? `${network.name}, active network` : `Switch to ${network.name}`}
      className={cx(
        "w-full flex items-center gap-3 px-3 py-3 rounded-md text-left",
        "transition-colors duration-(--motion-fast) ease-standard",
        "hover:bg-surface-hover active:bg-surface-pressed",
        "disabled:opacity-45 disabled:pointer-events-none",
        active && "bg-accent-soft",
      )}
    >
      <StatusDot variant="success" label="Healthy" />
      <span className="flex-1 min-w-0 text-body-strong text-content truncate">{network.name}</span>
      <span className="shrink-0 inline-flex items-center">
        {pending ? (
          <Spinner size={14} className="text-content-faint" />
        ) : active ? (
          <Check size={16} aria-hidden="true" className="text-accent" />
        ) : null}
      </span>
    </button>
  );
}
