/**
 * Activity tab (HOME-01): the identity's history across every wallet, grouped by
 * day, with pending rows badged until confirmation. Titles, signs, and icons come
 * from the canonical Activity-screen maps, and rows open the same ACT-03 detail
 * sheet — one ActivityItem, one rendering, on both surfaces.
 */

import { useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUp,
  Check,
  FileCode2,
  History,
} from "lucide-react";
import {
  Amount,
  Badge,
  Banner,
  Button,
  EmptyState,
  ListRow,
  SectionLabel,
  SkeletonList,
} from "../../components";
import { navigate } from "../../app/router";
import { formatRelativeTime, hostFromOrigin, truncateMiddle } from "../../lib/format";
import { useSession } from "../../state/provider";
import type { ActivityItem, ActivityKind } from "../../services/types";
import { DetailSheet } from "../activity/DetailSheet";
import type { ServiceData } from "./useServiceData";
import {
  ACTIVITY_SIGN,
  CHAIN_LABEL,
  CHAIN_NATIVE,
  groupByDay,
  looksLikeAddress,
  titleOf,
} from "./lib";

/** Same glyph set as the Activity screen rows (ACT-01) — one kind, one icon. */
const KIND_ICON: Record<ActivityKind, ReactNode> = {
  send: <ArrowUp size={15} />,
  receive: <ArrowDown size={15} />,
  sweep: <ArrowDownToLine size={15} />,
  approve: <Check size={15} />,
  contract: <FileCode2 size={15} />,
  swap: <ArrowLeftRight size={15} />,
  shield: <ArrowDown size={15} />,
};

function counterpartyText(item: ActivityItem): string {
  if (item.origin) return hostFromOrigin(item.origin);
  if (!item.counterparty) return CHAIN_LABEL[item.chain];
  return looksLikeAddress(item.counterparty)
    ? truncateMiddle(item.counterparty)
    : item.counterparty;
}

export function ActivityTab({
  activity,
  booting,
  hidden,
  showFiat,
  currency,
}: {
  activity: ServiceData<ActivityItem[]>;
  booting: boolean;
  hidden: boolean;
  showFiat: boolean;
  currency: string;
}) {
  const accounts = useSession((s) => s.accounts);
  const networks = useSession((s) => s.networks);
  const [detail, setDetail] = useState<ActivityItem | null>(null);

  if (booting || activity.status === "loading") return <SkeletonList rows={5} />;

  if (activity.status === "error") {
    const offline = activity.error?.code === "offline";
    return (
      <Banner
        variant={offline ? "warning" : "danger"}
        title={offline ? "You're offline" : "Couldn't load activity"}
        action={
          <Button size="sm" variant="secondary" onClick={activity.reload}>
            Retry
          </Button>
        }
      >
        {activity.error?.message}
      </Banner>
    );
  }

  const items = activity.data ?? [];
  if (items.length === 0) {
    return (
      <EmptyState
        icon={<History size={22} aria-hidden="true" />}
        title="No activity yet"
        body="Sends, sweeps, and dApp transactions show up here the moment they happen."
      />
    );
  }

  return (
    <div className="flex flex-col">
      {groupByDay(items).map((group) => (
        <div key={group.key}>
          <SectionLabel>{group.label}</SectionLabel>
          {group.items.map((item) => (
            <ListRow
              key={item.id}
              onPress={() => setDetail(item)}
              aria-label={`${titleOf(item)}, ${counterpartyText(item)}, ${item.status}`}
              leading={
                <span
                  aria-hidden="true"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-surface-overlay border border-border-subtle text-content-muted"
                >
                  {KIND_ICON[item.kind]}
                </span>
              }
              title={
                <span className="inline-flex items-center gap-1.5">
                  {titleOf(item)}
                  {item.status === "pending" && <Badge variant="info">Pending</Badge>}
                  {item.status === "failed" && <Badge variant="danger">Failed</Badge>}
                  {/* Announcement not landed: the recipient can't find the
                      money yet — the row must not read as fully delivered. */}
                  {item.status !== "failed" && item.announcePending && (
                    <Badge variant="warning">Delivering</Badge>
                  )}
                </span>
              }
              subtitle={`${counterpartyText(item)} · ${formatRelativeTime(item.timestamp)}`}
              trailing={
                item.amount != null ? (
                  <Amount
                    raw={item.amount}
                    decimals={item.decimals ?? CHAIN_NATIVE[item.chain].decimals}
                    symbol={item.assetSymbol ?? CHAIN_NATIVE[item.chain].symbol}
                    signed={ACTIVITY_SIGN[item.kind]}
                    fiatValue={showFiat ? item.fiatValue : undefined}
                    currency={currency}
                    hidden={hidden}
                  />
                ) : undefined
              }
            />
          ))}
        </div>
      ))}

      <Button
        variant="ghost"
        size="sm"
        className="self-center my-2 text-accent"
        onClick={() => navigate("/activity")}
      >
        View all activity
      </Button>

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
