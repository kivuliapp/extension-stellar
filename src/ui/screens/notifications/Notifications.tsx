/**
 * Notifications (HOME-04, 627:9344): TODAY / EARLIER groups of payment, security,
 * and product notices from getNotifications(). Viewing the screen marks everything
 * read (once, after a successful load). Rows are informational — no navigation.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, Bell, ShieldCheck, Sparkles } from "lucide-react";
import { goBack } from "../../app/router";
import {
  Banner,
  Button,
  EmptyState,
  ListRow,
  SectionLabel,
  SkeletonList,
  StepHeader,
} from "../../components";
import { formatFiat, formatRelativeTime } from "../../lib/format";
import { useServices, useSession } from "../../state/provider";
import { ServiceError, type NotificationItem } from "../../services/types";

// The shared curated-copy helper, under this directory's local name.
import { errorMessage as messageOf } from "../../lib/errors";

/** Directory-local loader (the same small pattern each screen dir carries). */
function useNotifications(enabled: boolean) {
  const service = useServices();
  const [state, setState] = useState<{
    data: NotificationItem[] | null;
    loading: boolean;
    error: Error | null;
  }>({ data: null, loading: true, error: null });
  const seq = useRef(0);

  const run = useCallback(
    (silent: boolean) => {
      const id = ++seq.current;
      if (!silent) setState((s) => ({ data: s.data, loading: true, error: null }));
      service.getNotifications().then(
        (data) => {
          if (seq.current === id) setState({ data, loading: false, error: null });
        },
        (err: unknown) => {
          if (seq.current !== id) return;
          setState((s) =>
            silent && s.data
              ? s
              : { data: s.data, loading: false, error: err instanceof Error ? err : new Error(messageOf(err)) },
          );
        },
      );
    },
    [service],
  );

  useEffect(() => {
    // Gated-off build: never fire a call that can only reject — the screen shows
    // its quiet "not in this build" note instead of a futile error/retry loop.
    if (!enabled) {
      seq.current += 1;
      setState({ data: null, loading: false, error: null });
      return;
    }
    run(false);
    const off = service.on("changed", () => run(true));
    return () => {
      seq.current += 1;
      off();
    };
  }, [enabled, run, service]);

  const retry = useCallback(() => run(false), [run]);
  const offline = state.error instanceof ServiceError && state.error.code === "offline";
  return { ...state, offline, retry };
}

const TYPE_ICON: Record<NotificationItem["type"], ReactNode> = {
  payment: <ArrowDown size={16} aria-hidden="true" />,
  security: <ShieldCheck size={16} aria-hidden="true" />,
  product: <Sparkles size={16} aria-hidden="true" />,
};

function isToday(timestamp: number, now = new Date()): boolean {
  const d = new Date(timestamp);
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function NotificationRow({ item }: { item: NotificationItem }) {
  return (
    <ListRow
      leading={
        <span
          aria-hidden="true"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-accent-soft text-accent"
        >
          {TYPE_ICON[item.type]}
        </span>
      }
      title={item.title}
      subtitle={
        item.body
          ? `${item.body} · ${formatRelativeTime(item.timestamp)}`
          : formatRelativeTime(item.timestamp)
      }
      trailing={
        item.amountFiat != null ? (
          <span className="text-mono-body text-value">+{formatFiat(item.amountFiat)}</span>
        ) : undefined
      }
    />
  );
}

const FOOTER = "Security alerts and payments land here the moment they happen.";

export function Notifications() {
  const service = useServices();
  const capabilities = useSession((s) => s.capabilities);
  // null capabilities means the fetch failed, not "no notifications" — assume enabled.
  const enabled = capabilities?.notifications !== false;
  const { data, loading, error, offline, retry } = useNotifications(enabled);

  // Viewing the list is what "read" means — mark once per visit, after a
  // successful load, and only when something is actually unread.
  const marked = useRef(false);
  useEffect(() => {
    if (marked.current || !data?.some((n) => !n.read)) return;
    marked.current = true;
    service.markNotificationsRead().catch(() => {
      marked.current = false; // retry on the next refresh
    });
  }, [data, service]);

  const items = data ?? [];
  const today = items.filter((n) => isToday(n.timestamp));
  const earlier = items.filter((n) => !isToday(n.timestamp));

  return (
    <div className="h-full flex flex-col">
      <StepHeader title="Notifications" onBack={() => goBack()} />
      <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-4">
        {!enabled ? (
          // Entry points are capability-hidden, but the route stays reachable
          // (deep link, stale hash) — a quiet note, nothing to retry.
          <EmptyState
            icon={<Bell size={22} aria-hidden="true" />}
            title="Not in this build yet"
            body="Notifications arrive in a later update."
          />
        ) : loading ? (
          <SkeletonList rows={3} />
        ) : error || data == null ? (
          <Banner
            variant={offline ? "warning" : "danger"}
            title={offline ? "You're offline" : "Couldn't load notifications"}
            className="mt-2"
            action={
              <Button size="sm" variant="secondary" onClick={retry}>
                Try again
              </Button>
            }
          >
            {error?.message}
          </Banner>
        ) : items.length === 0 ? (
          <EmptyState icon={<Bell size={22} aria-hidden="true" />} title="Nothing yet" body={FOOTER} />
        ) : (
          <>
            {today.length > 0 && (
              <>
                <SectionLabel>Today</SectionLabel>
                {today.map((n) => (
                  <NotificationRow key={n.id} item={n} />
                ))}
              </>
            )}
            {earlier.length > 0 && (
              <>
                <SectionLabel>Earlier</SectionLabel>
                {earlier.map((n) => (
                  <NotificationRow key={n.id} item={n} />
                ))}
              </>
            )}
            <p className="text-body-sm text-content-muted px-3 pt-3 m-0">{FOOTER}</p>
          </>
        )}
      </div>
    </div>
  );
}
