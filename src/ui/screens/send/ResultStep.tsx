/**
 * SEND-08/09/10 — the closing screens. Sending: calm full-screen wait you can
 * abandon. Sent: emblem, amount echo, explorer link, pill Done. Couldn't send:
 * the safety line first, the technical reason quiet, Try again + Get help.
 */

import { useState } from "react";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { navigate } from "../../app/router";
import { Banner, Button, Spinner } from "../../components";
import { formatFiat, formatUnits } from "../../lib/format";
import { useSession } from "../../state/provider";
import { openExternal } from "../../lib/external";
import { explorerName, txExplorerUrl } from "../activity/lib";
import type { AssetBalance, ChainKey, RecipientResolution } from "../../services/types";
import { rawToUnitsNumber, recipientDisplay, splitFailure } from "./flow";
import { SentMark } from "./parts";

/** SEND-08 — "Sending…". */
export function SendingView() {
  return (
    <div
      role="status"
      className="flex-1 min-h-0 flex flex-col items-center justify-center gap-3 px-6 text-center"
    >
      <Spinner size={28} className="text-accent" />
      <h2 className="text-heading-lg text-content m-0 mt-2">Sending…</h2>
      <p className="text-body-sm text-content-muted m-0 max-w-64">
        Usually a few seconds. You can close this. We’ll finish in the background.
      </p>
    </div>
  );
}

/** SEND-09 — "Sent". */
export function SentView({
  chain,
  txHash,
  resolution,
  asset,
  amountRaw,
  rate,
  currency,
  onDone,
}: {
  chain: ChainKey;
  /** Present once the send actually broadcast — what the explorer link needs. */
  txHash?: string;
  resolution: RecipientResolution | null;
  asset: AssetBalance | null;
  amountRaw: string | null;
  rate: number | null;
  currency: string;
  onDone: () => void;
}) {
  const pushToast = useSession((s) => s.pushToast);
  const networks = useSession((s) => s.networks);

  const explorer = networks?.find((n) => n.chain === chain)?.explorerUrl;
  const explorerLabel = explorerName(chain, explorer);
  const viewExplorer = () => {
    // The transaction is the one thing here the user can verify independently,
    // so this link is the difference between "the wallet says it sent" and
    // proof that it did.
    if (!txHash) {
      pushToast("info", "No transaction yet", "This payment hasn’t been broadcast.");
      return;
    }
    if (!openExternal(txExplorerUrl(explorer, chain, txHash))) {
      pushToast("error", `Couldn’t open ${explorerLabel}`, "The link didn’t look safe to open.");
    }
  };

  const amountLine = (() => {
    const to = resolution ? ` to ${recipientDisplay(resolution)}` : "";
    if (asset && amountRaw && rate != null)
      return `${formatFiat(rawToUnitsNumber(amountRaw, asset.decimals) * rate, currency)}${to}`;
    if (asset && amountRaw) return `${formatUnits(amountRaw, asset.decimals)} ${asset.symbol}${to}`;
    return `Payment sent${to}`;
  })();

  return (
    <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
      <span className="mb-4">
        <SentMark />
      </span>

      <div role="status" className="flex flex-col items-center gap-1">
        <h2 className="text-heading-lg text-content m-0">Sent</h2>
        <p className="text-body text-content-muted m-0" translate="no">
          {amountLine}
        </p>
      </div>

      <button
        type="button"
        onClick={viewExplorer}
        className="inline-flex items-center gap-1 text-body-sm text-accent hover:text-accent-hover transition-colors duration-(--motion-fast) ease-standard"
      >
        View on {explorerLabel}
        <ArrowUpRight size={14} aria-hidden="true" />
      </button>

      <Button className="rounded-full px-8 mt-3" onClick={onDone}>
        Done
      </Button>
    </div>
  );
}

/** SEND-10 — "Couldn’t send". */
export function FailedView({
  message,
  detail,
  onRetry,
}: {
  message: string;
  /** Redacted technical text; rendered only when developer mode is on. */
  detail?: string | null;
  onRetry: () => void;
}) {
  const { summary, reason } = splitFailure(message);
  const settings = useSession((s) => s.settings);
  const pushToast = useSession((s) => s.pushToast);
  const [detailOpen, setDetailOpen] = useState(false);
  const showDetail = settings?.developerMode === true && !!detail;

  const copyDetail = async () => {
    try {
      await navigator.clipboard.writeText(detail ?? "");
      pushToast("success", "Copied");
    } catch {
      pushToast("error", "Couldn't copy", "Clipboard access was blocked.");
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-3 px-4 text-center">
      <Banner variant="danger" title="Couldn’t send" className="w-full text-left">
        {summary} Your money is safe: nothing left your wallet.
      </Banner>
      {reason && (
        <p className="text-mono-body text-content-muted m-0" translate="no">
          Reason: {reason}
        </p>
      )}
      {showDetail && (
        <div className="w-full text-left">
          <button
            type="button"
            onClick={() => setDetailOpen((o) => !o)}
            aria-expanded={detailOpen}
            className="inline-flex items-center gap-1 text-caption text-content-muted hover:text-content transition-colors duration-(--motion-fast) ease-standard"
          >
            <ChevronRight
              size={14}
              aria-hidden="true"
              className={detailOpen ? "rotate-90 transition-transform" : "transition-transform"}
            />
            Technical details
          </button>
          {detailOpen && (
            <div className="mt-2 rounded-md border border-border-subtle bg-surface-raised p-3">
              <pre
                translate="no"
                className="text-mono-caption text-content-muted m-0 whitespace-pre-wrap break-all max-h-40 overflow-y-auto"
              >
                {detail}
              </pre>
              <Button size="sm" variant="ghost" className="mt-2" onClick={() => void copyDetail()}>
                Copy details
              </Button>
            </div>
          )}
        </div>
      )}
      <Button className="rounded-full px-7 mt-1" onClick={onRetry}>
        Try again
      </Button>
      <button
        type="button"
        onClick={() =>
          // Settings has a real help page now; a toast apologising for its
          // absence was the only thing standing between the two.
          navigate("/settings/help")
        }
        className="text-body-sm text-accent hover:text-accent-hover transition-colors duration-(--motion-fast) ease-standard"
      >
        Get help
      </button>
    </div>
  );
}
