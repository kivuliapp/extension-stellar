/**
 * ACT-01 — the full activity surface Home's Activity tab links into: every
 * wallet's history in one stream, day-grouped, with a filter summary row
 * ("Filter: All types · All assets") opening the ACT-02 sheet and a per-row
 * ACT-03 detail sheet. Deep-linkable: #/activity?tx=<id> opens straight into
 * the matching transaction's detail.
 *
 * Rendering rules (Figma ground truth): money-in rows show the fiat figure in
 * the gold value tone; money-out and crypto figures stay neutral; the auto-
 * shield kind reads "Moved to your private balance · Automatic".
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUp,
  Check,
  ChevronDown,
  FileCode2,
  ListFilter,
  X,
} from "lucide-react";
import {
  Badge,
  Banner,
  Button,
  IconButton,
  ListRow,
  SectionLabel,
  SkeletonList,
} from "../../components";
import { goBack, navigate, parseRoute } from "../../app/router";
import { cx } from "../../lib/cx";
import { formatFiat, formatRelativeTime, formatUnits, hostFromOrigin, truncateMiddle } from "../../lib/format";
import type { Account, ActivityItem, ActivityKind, ServiceError } from "../../services/types";
import { useServices, useSession } from "../../state/provider";
import { fiatVisible } from "../home/lib";
import { DetailSheet } from "./DetailSheet";
import { FiltersSheet } from "./FiltersSheet";
import {
  ACTIVITY_SIGN,
  applyFilters,
  CHAIN_NAME,
  CHAIN_NATIVE,
  DEFAULT_FILTERS,
  filterSummary,
  groupByDay,
  looksLikeAddress,
  titleOf,
  toServiceError,
  type ActivityFilters,
} from "./lib";

export function Activity({
  initialFiltersOpen = false,
  initialDetailId,
}: {
  /** Story hooks — open the ACT-02 sheet / an ACT-03 detail on mount. */
  initialFiltersOpen?: boolean;
  initialDetailId?: string;
}) {
  const accounts = useSession((s) => s.accounts);
  const networks = useSession((s) => s.networks);
  const activeNetworkId = useSession((s) => s.activeNetworkId);
  const settings = useSession((s) => s.settings);
  const capabilities = useSession((s) => s.capabilities);
  // Same gate ActionRow applies: when sends are dApp-initiated only, the empty
  // state must not funnel users into a send flow that can never complete.
  const sendEnabled = capabilities?.walletSend !== false;

  const feed = useActivityFeed();
  const [filters, setFilters] = useState<ActivityFilters>(DEFAULT_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(initialFiltersOpen);
  const [detail, setDetail] = useState<ActivityItem | null>(null);

  // Deep link (#/activity?tx=<id>) — resolves once, after the first load.
  const wantedRef = useRef<string | null>(initialDetailId ?? parseRoute().query.get("tx"));
  useEffect(() => {
    if (feed.status !== "ready" || !wantedRef.current) return;
    const item = feed.items.find((i) => i.id === wantedRef.current);
    wantedRef.current = null;
    if (item) setDetail(item);
  }, [feed]);

  const hidden = settings?.hideBalances ?? false;
  const showFiat = fiatVisible(settings, networks.find((n) => n.id === activeNetworkId));
  const currency = settings?.currency ?? "USD";

  const filtered = feed.status === "ready" ? applyFilters(feed.items, filters) : [];

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center justify-between gap-2 pl-4 pr-2 py-2.5 border-b border-border-subtle shrink-0">
        <h1 className="text-heading text-content m-0 truncate">Activity</h1>
        <IconButton label="Close" size="sm" onClick={() => goBack("/home")}>
          <X size={18} aria-hidden="true" />
        </IconButton>
      </div>

      <button
        type="button"
        onClick={() => setFiltersOpen(true)}
        className={cx(
          "self-start inline-flex items-center gap-1 mx-4 mt-3 mb-1 rounded-xs text-body-sm text-accent",
          "transition-colors duration-(--motion-fast) ease-standard hover:text-accent-hover",
        )}
      >
        {filterSummary(filters)}
        <ChevronDown size={14} aria-hidden="true" />
      </button>

      <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-3 flex flex-col">
        {feed.status === "loading" && <SkeletonList rows={6} />}

        {feed.status === "error" && (
          <Banner
            className="mx-2 mt-2"
            variant={feed.error?.code === "offline" ? "warning" : "danger"}
            title={feed.error?.code === "offline" ? "You're offline" : "Couldn't load activity"}
            action={
              <Button size="sm" variant="secondary" onClick={feed.reload}>
                Retry
              </Button>
            }
          >
            {feed.error?.message}
          </Banner>
        )}

        {feed.status === "ready" &&
          (feed.items.length === 0 ? (
            <EmptyActivity sendEnabled={sendEnabled} />
          ) : filtered.length === 0 ? (
            <FilteredEmpty onClear={() => setFilters(DEFAULT_FILTERS)} />
          ) : (
            groupByDay(filtered).map((group) => (
              <div key={group.key}>
                <SectionLabel className="px-2">{group.label}</SectionLabel>
                {group.items.map((item) => (
                  <ActivityRow
                    key={item.id}
                    item={item}
                    accounts={accounts}
                    hidden={hidden}
                    showFiat={showFiat}
                    currency={currency}
                    onPress={() => setDetail(item)}
                  />
                ))}
              </div>
            ))
          ))}
      </div>

      <FiltersSheet
        open={filtersOpen}
        value={filters}
        onClose={() => setFiltersOpen(false)}
        onApply={setFilters}
      />
      <DetailSheet
        item={detail}
        accounts={accounts}
        networks={networks}
        hidden={hidden}
        showFiat={showFiat}
        currency={currency}
        onClose={() => setDetail(null)}
      />
    </div>
  );
}

// --- rows --------------------------------------------------------------------------------

const KIND_ICON: Record<ActivityKind, ReactNode> = {
  send: <ArrowUp size={15} />,
  receive: <ArrowDown size={15} />,
  sweep: <ArrowDownToLine size={15} />,
  approve: <Check size={15} />,
  contract: <FileCode2 size={15} />,
  swap: <ArrowLeftRight size={15} />,
  shield: <ArrowDown size={15} />,
};

function ActivityRow({
  item,
  accounts,
  hidden,
  showFiat,
  currency,
  onPress,
}: {
  item: ActivityItem;
  accounts: Account[];
  hidden: boolean;
  showFiat: boolean;
  currency: string;
  onPress: () => void;
}) {
  const subtitle = `${subtitleOf(item, accounts)} · ${formatRelativeTime(item.timestamp)}`;
  const moneyIn = ACTIVITY_SIGN[item.kind] === "+";
  return (
    <ListRow
      onPress={onPress}
      aria-label={`${titleOf(item)}, ${subtitle}, ${item.status}`}
      leading={
        <span
          aria-hidden="true"
          className={cx(
            "inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface-overlay",
            moneyIn ? "text-accent" : "text-content-muted",
          )}
        >
          {KIND_ICON[item.kind]}
        </span>
      }
      title={
        <span className="inline-flex items-center gap-1.5">
          {titleOf(item)}
          {item.status === "pending" && <Badge variant="info">Pending</Badge>}
          {item.status === "failed" && <Badge variant="danger">Failed</Badge>}
          {/* The transfer landed but the announcement didn't: the recipient
              can't find the money yet, and the row must not read as done. */}
          {item.status !== "failed" && item.announcePending && (
            <Badge variant="warning">Delivering</Badge>
          )}
        </span>
      }
      subtitle={subtitle}
      trailing={
        <TrailingAmount item={item} hidden={hidden} showFiat={showFiat} currency={currency} />
      }
    />
  );
}

/** "From @jordan" / "To GBBD…3C21" / "Spender: StellarX" / "Automatic" … */
function subtitleOf(item: ActivityItem, accounts: Account[]): string {
  const short = (v: string) => (looksLikeAddress(v) ? truncateMiddle(v) : v);
  const originLabel = item.origin
    ? (accounts.find((a) => a.origin === item.origin)?.label ?? hostFromOrigin(item.origin))
    : null;

  switch (item.kind) {
    case "shield":
      return "Automatic";
    case "send":
      return item.counterparty ? `To ${short(item.counterparty)}` : CHAIN_NAME[item.chain];
    case "receive":
      return item.counterparty
        ? looksLikeAddress(item.counterparty) ||
          item.counterparty.startsWith("@") ||
          /\.(eth|sol)$/i.test(item.counterparty)
          ? `From ${short(item.counterparty)}`
          : item.counterparty
        : CHAIN_NAME[item.chain];
    case "approve":
      return `Spender: ${originLabel ?? (item.counterparty ? short(item.counterparty) : CHAIN_NAME[item.chain])}`;
    case "sweep":
      return item.counterparty ?? "From your inbox";
    default:
      return originLabel ?? item.counterparty ?? CHAIN_NAME[item.chain];
  }
}

/**
 * Money-in fiat figures render gold; everything else neutral. Swaps lead with
 * the crypto amount (fiat below); approvals show their cap when known.
 */
function TrailingAmount({
  item,
  hidden,
  showFiat,
  currency,
}: {
  item: ActivityItem;
  hidden: boolean;
  showFiat: boolean;
  currency: string;
}) {
  if (item.amount == null) return null;
  const decimals = item.decimals ?? CHAIN_NATIVE[item.chain].decimals;
  const symbol = item.assetSymbol ?? CHAIN_NATIVE[item.chain].symbol;
  const sign = ACTIVITY_SIGN[item.kind] ?? "";
  const fiat = showFiat ? formatFiat(item.fiatValue, currency) : null;
  const crypto = `${formatUnits(item.amount, decimals)} ${symbol}`;

  if (item.kind === "approve") {
    return (
      <span className="text-mono-body text-content-muted">
        Cap: {hidden ? "••••" : (fiat ?? crypto)}
      </span>
    );
  }

  const cryptoPrimary = item.kind === "swap" || fiat == null;
  const main = cryptoPrimary ? `${sign}${crypto}` : `${sign}${fiat}`;
  return (
    <span className="inline-flex flex-col items-end">
      <span
        className={cx(
          "text-mono-body",
          !cryptoPrimary && sign === "+" ? "text-value" : "text-content",
          hidden && "blur-sm select-none",
        )}
        role="img"
        aria-label={hidden ? "Amount hidden" : `${sign}${crypto}`}
      >
        {hidden ? "••••••" : main}
      </span>
      {cryptoPrimary && fiat && !hidden && (
        <span className="text-mono-caption text-content-faint">{fiat}</span>
      )}
    </span>
  );
}

// --- empty states ------------------------------------------------------------------------

/** ACT-01 empty — the rings illustration, calm copy, one primary action. When
 *  wallet-initiated sends aren't available the CTA routes to Receive instead. */
function EmptyActivity({ sendEnabled }: { sendEnabled: boolean }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 px-6 py-10">
      <div aria-hidden="true" className="flex flex-col items-center mb-2">
        <span className="inline-flex h-24 w-24 items-center justify-center rounded-full bg-surface-raised border border-border">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-full border-2 border-value">
            <span className="h-8 w-8 rounded-full border border-value" />
          </span>
        </span>
        <span className="mt-4 h-0.5 w-14 rounded-full bg-border-strong" />
      </div>
      <h2 className="text-heading text-content m-0">No activity yet</h2>
      <p className="text-body-sm text-content-muted m-0 max-w-64">
        Every send, receive, and approval shows up here.
      </p>
      {sendEnabled ? (
        <Button className="rounded-full px-6 mt-3" onClick={() => navigate("/send")}>
          Send money
        </Button>
      ) : (
        <Button className="rounded-full px-6 mt-3" onClick={() => navigate("/receive")}>
          Add money
        </Button>
      )}
    </div>
  );
}

/** Filters matched nothing — offer the way back out. */
function FilteredEmpty({ onClear }: { onClear: () => void }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 px-6 py-10">
      <span
        aria-hidden="true"
        className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-accent-soft text-accent mb-1"
      >
        <ListFilter size={22} />
      </span>
      <h2 className="text-body-strong text-content m-0">Nothing matches these filters</h2>
      <p className="text-body-sm text-content-muted m-0 max-w-60">
        Try widening the type, asset, or status.
      </p>
      <Button variant="secondary" size="sm" className="rounded-full mt-2" onClick={onClear}>
        Clear filters
      </Button>
    </div>
  );
}

// --- data --------------------------------------------------------------------------------

type FeedState =
  | { status: "loading"; items: ActivityItem[]; error: null }
  | { status: "ready"; items: ActivityItem[]; error: null }
  | { status: "error"; items: ActivityItem[]; error: ServiceError };

/**
 * All-accounts activity with stale-while-revalidate: initial load and explicit
 * retries show loading; backend "changed" events refresh silently (a failed
 * silent refresh keeps the last known list). Race-safe via a run counter.
 */
function useActivityFeed(): FeedState & { reload: () => void } {
  const service = useServices();
  const [state, setState] = useState<FeedState>({ status: "loading", items: [], error: null });
  const runRef = useRef(0);

  const load = useCallback(
    (silent: boolean) => {
      const run = ++runRef.current;
      if (!silent) setState({ status: "loading", items: [], error: null });
      service.getActivity().then(
        (items) => {
          if (run === runRef.current) setState({ status: "ready", items, error: null });
        },
        (err: unknown) => {
          if (run !== runRef.current) return;
          // A failed silent refresh keeps the last known list — but only when
          // one exists. If it superseded a still-loading initial load, it must
          // surface the error or the skeleton wedges forever with no retry.
          setState((s) =>
            silent && s.status === "ready"
              ? s
              : { status: "error", items: [], error: toServiceError(err) },
          );
        },
      );
    },
    [service],
  );

  useEffect(() => {
    load(false);
    return service.on("changed", () => load(true));
  }, [load, service]);

  const reload = useCallback(() => load(false), [load]);
  return { ...state, reload };
}
