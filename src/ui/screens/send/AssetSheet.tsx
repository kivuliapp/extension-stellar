/**
 * SEND-03 — "Choose what to send" bottom sheet. One row per funded source and
 * asset across every wallet; the token picked sets the network for this send,
 * so rows whose chain can't reach the resolved recipient are disabled.
 *
 * Built for both three rows and a thousand: the list is windowed (fixed-height
 * rows, dependency-free hook), an aggregate line keeps the total visible, and
 * a filter appears once the list is long enough to need one. The one-row-per
 * source privacy rationale is untouched; scale must never become the reason
 * the wallet starts choosing which address pays.
 */

import { useMemo, useState } from "react";
import { Inbox, Search } from "lucide-react";
import { Banner, Button, EmptyState, Modal, SkeletonList, TokenIcon } from "../../components";
import { navigate } from "../../app/router";
import { formatFiat, formatUnits } from "../../lib/format";
import { useWindowedList } from "../../lib/windowed";
import type { RecipientResolution } from "../../services/types";
import { chainName, eligibleChains, type Load, type SpendableAsset } from "./flow";

/** Fixed row height (px) — what makes the windowing arithmetic. */
const ROW_H = 56;
/** Rows before the filter input appears. */
const FILTER_THRESHOLD = 20;

/** Case-insensitive match on symbol, source label, chain, or address. */
export function matchesFilter(s: SpendableAsset, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    s.asset.symbol.toLowerCase().includes(q) ||
    s.account.label.toLowerCase().includes(q) ||
    (s.account.origin ?? "").toLowerCase().includes(q) ||
    s.account.address.toLowerCase().includes(q) ||
    chainName(s.account.chain).toLowerCase().includes(q)
  );
}

/** "12 sources · 482.1 XLM" (+ fiat when quotes exist) — the aggregate line. */
export function summarizeSpendables(
  spendables: SpendableAsset[],
  currency: string,
): string {
  const count = spendables.length;
  const parts = [`${count} ${count === 1 ? "source" : "sources"}`];
  const totalXlm = spendables
    .filter((s) => s.asset.assetId === "xlm")
    .reduce((sum, s) => sum + BigInt(s.asset.amount), 0n);
  if (totalXlm > 0n)
    parts.push(`${formatUnits(totalXlm.toString(), 7, { maxFraction: 4 })} XLM`);
  const totalFiat = spendables.reduce((sum, s) => sum + (s.asset.fiatValue ?? 0), 0);
  if (totalFiat > 0) {
    const fiat = formatFiat(totalFiat, currency);
    if (fiat) parts.push(fiat);
  }
  return parts.join(" · ");
}

export function AssetSheet({
  open,
  onClose,
  spendables,
  onRetry,
  resolution,
  currency,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  spendables: Load<SpendableAsset[]>;
  onRetry: () => void;
  resolution: RecipientResolution | null;
  currency: string;
  onPick: (choice: SpendableAsset) => void;
}) {
  const chains = eligibleChains(resolution);
  const [query, setQuery] = useState("");

  const all = spendables.status === "ready" ? spendables.data : [];
  const rows = useMemo(() => all.filter((s) => matchesFilter(s, query)), [all, query]);
  const { start, end, topPad, bottomPad, containerRef, onScroll } = useWindowedList({
    count: rows.length,
    rowHeight: ROW_H,
  });

  return (
    <Modal open={open} onClose={onClose} sheet title="Choose what to send">
      <div className="flex flex-col gap-1 pt-1">
        {spendables.status === "loading" && <SkeletonList rows={3} />}
        {spendables.status === "error" && (
          <Banner
            variant={spendables.offline ? "warning" : "danger"}
            title={spendables.offline ? "You appear to be offline" : "Couldn’t load your balances"}
            action={
              <Button size="sm" variant="secondary" onClick={onRetry}>
                Retry
              </Button>
            }
          >
            {spendables.message}
          </Banner>
        )}
        {spendables.status === "ready" && all.length === 0 && (
          <EmptyState
            icon={<Inbox size={22} aria-hidden="true" />}
            title="Nothing to send yet"
            body="Money you receive shows up here, ready to send."
            action={
              <Button variant="secondary" onClick={() => navigate("/receive")}>
                Go to receive
              </Button>
            }
          />
        )}
        {spendables.status === "ready" && all.length > 0 && (
          <>
            <p className="text-caption text-content-muted m-0 px-1 pb-1" aria-live="polite">
              {summarizeSpendables(all, currency)}
            </p>

            {all.length > FILTER_THRESHOLD && (
              <div className="relative px-1 pb-1">
                <Search
                  size={14}
                  aria-hidden="true"
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 mt-[-2px] text-content-faint pointer-events-none"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter by token, site, or address"
                  aria-label="Filter sources"
                  className="w-full rounded-md border border-border bg-surface-raised pl-8 pr-3 py-1.5 text-body-sm text-content placeholder:text-content-faint outline-none focus:border-border-strong"
                />
              </div>
            )}

            {rows.length === 0 ? (
              <p className="text-caption text-content-faint m-0 px-1 py-3">
                Nothing matches that filter.
              </p>
            ) : (
              <div
                ref={containerRef}
                onScroll={onScroll}
                className="overflow-y-auto min-h-0 max-h-[55dvh]"
              >
                <div
                  role="list"
                  aria-label={`Sources, ${rows.length} shown`}
                  style={{ paddingTop: topPad, paddingBottom: bottomPad }}
                >
                  {rows.slice(start, end).map((s, i) => {
                    const eligible = chains.includes(s.account.chain);
                    return (
                      <div
                        role="listitem"
                        aria-setsize={rows.length}
                        aria-posinset={start + i + 1}
                        key={`${s.account.id}:${s.asset.assetId}`}
                      >
                        <button
                          type="button"
                          disabled={!eligible}
                          onClick={() => onPick(s)}
                          aria-label={`Send ${s.asset.symbol} from ${s.account.label} on ${chainName(s.account.chain)}`}
                          style={{ height: ROW_H }}
                          className="flex items-center gap-3 w-full px-1 rounded-md text-left transition-colors duration-(--motion-fast) ease-standard hover:bg-surface-hover active:bg-surface-pressed disabled:opacity-45 disabled:pointer-events-none"
                        >
                          <TokenIcon symbol={s.asset.symbol} size={36} />
                          <span className="flex-1 min-w-0">
                            <span className="text-body-strong text-content block truncate">
                              {s.asset.symbol}
                            </span>
                            <span className="text-caption text-content-muted block mt-0.5 truncate">
                              {/* WHICH address pays, not just which chain — the rows are
                                  per-source, and without this two of them read
                                  identically. */}
                              {s.account.label} · {chainName(s.account.chain)}
                            </span>
                          </span>
                          <span className="flex flex-col items-end shrink-0">
                            <span className="text-mono-body text-content" translate="no">
                              {formatUnits(s.asset.amount, s.asset.decimals, { maxFraction: 2 })}
                            </span>
                            {s.asset.fiatValue != null && (
                              <span className="text-mono-caption text-content-faint" translate="no">
                                {formatFiat(s.asset.fiatValue, currency)}
                              </span>
                            )}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
        <p className="text-caption text-content-faint m-0 px-1 pt-2">
          The token you pick sets the network for this send.
        </p>
      </div>
    </Modal>
  );
}
