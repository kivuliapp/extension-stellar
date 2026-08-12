/**
 * Home (HOME-01) — the anchor screen. Identity header, USD total-balance hero with
 * the weekly delta, circular Send/Receive actions, and the Tokens |
 * Activity tabs. The hero is identity-level: every wallet's balances summed into
 * one number — per-wallet plumbing lives in Settings, not on the anchor.
 *
 * Four presentations, in gate order: blocking boot failure → loading skeleton →
 * offline-with-cache (banner + last known balances) → empty identity ("Nothing
 * here yet") → the dashboard.
 */

import { useId, useState } from "react";
import { CircleDot, Eye, EyeOff } from "lucide-react";
import { navigate } from "../../app/router";
import { Banner, Button, IconButton, Skeleton, Tabs, type TabItem } from "../../components";
import { cx } from "../../lib/cx";
import { formatFiat } from "../../lib/format";
import { useServices, useSession } from "../../state/provider";
import type { ActivityItem, ScannerSnapshot, SessionInfo } from "../../services/types";
import { ActionRow } from "./ActionRow";
import { ActivityTab } from "./ActivityTab";
import { HomeHeader, type ConnectionState } from "./HomeHeader";
import { InboxSheet } from "./InboxSheet";
import { TokenRow, TokensTab } from "./TokensTab";
import {
  aggregateBalances,
  fetchAllBalances,
  fiatVisible,
  isWaiting,
  messageOf,
  nativeTotalText,
  totalFiat,
  useHiddenAssets,
  weeklyFiatChange,
  type AccountAssets,
} from "./lib";
import { useServiceData } from "./useServiceData";

type HomeTab = "tokens" | "activity";

export function Home() {
  const service = useServices();
  const accounts = useSession((s) => s.accounts);
  const accountsLoaded = useSession((s) => s.accountsLoaded);
  const capabilities = useSession((s) => s.capabilities);
  const settings = useSession((s) => s.settings);
  const networks = useSession((s) => s.networks);
  const activeNetworkId = useSession((s) => s.activeNetworkId);
  const saveSettings = useSession((s) => s.saveSettings);
  const pushToast = useSession((s) => s.pushToast);
  const refresh = useSession((s) => s.refresh);

  // capabilities === null means the fetch failed, not "nothing works" — assume enabled.
  // On loginless builds getSession() always rejects; skip the call entirely so its
  // failure never masquerades as a degraded connection or a blocking boot error.
  const loginOk = capabilities?.kivuliLogin !== false;

  const accountsKey = accounts.map((a) => a.id).join(",");
  const session = useServiceData<SessionInfo | null>(
    () => (loginOk ? service.getSession() : Promise.resolve(null)),
    [loginOk],
  );
  const balances = useServiceData<AccountAssets[]>(
    () => fetchAllBalances(service, accounts),
    [accountsKey],
  );
  const activity = useServiceData<ActivityItem[]>(() => service.getActivity(), []);
  const inbox = useServiceData<ScannerSnapshot>(() => service.getInbox(), []);

  const [tab, setTab] = useState<HomeTab>("tokens");
  const [inboxOpen, setInboxOpen] = useState(false);
  const [togglingHide, setTogglingHide] = useState(false);
  const hiddenAssets = useHiddenAssets();

  const hidden = settings?.hideBalances ?? false;
  const showFiat = fiatVisible(settings, networks.find((n) => n.id === activeNetworkId));
  const currency = settings?.currency ?? "USD";

  const errors = [balances.error, activity.error, inbox.error, ...(loginOk ? [session.error] : [])];
  const anyError = errors.find((e) => e != null) ?? null;
  const offline = errors.some((e) => e?.code === "offline");
  // A scan that keeps failing is reported inside the snapshot, not as a fetch
  // error — reading getInbox() succeeds while the scan behind it has been broken
  // for hours. Without this the header says "Connected" over a dead inbox.
  const scanError = inbox.data?.error ?? null;
  const connection: ConnectionState = offline
    ? "offline"
    : anyError || scanError
      ? "degraded"
      : "ok";

  const handle = session.data?.handle ?? null;

  const assets = aggregateBalances(balances.data ?? []).filter(
    (a) => a.amount !== "0" && !hiddenAssets.has(a.key),
  );
  const total = totalFiat(assets);
  const delta = weeklyFiatChange(activity.data ?? []);
  const quarantined =
    inbox.data?.outputs.filter((o) => isWaiting(o, inbox.data?.dustFloor)).length ?? 0;

  const sendEnabled = capabilities?.walletSend !== false;

  const retryAll = () => {
    void refresh();
    session.reload();
    balances.reload();
    activity.reload();
    inbox.reload();
  };

  const toggleHidden = async () => {
    setTogglingHide(true);
    try {
      await saveSettings({ hideBalances: !hidden });
    } catch (err) {
      pushToast("error", "Couldn't update setting", messageOf(err));
    } finally {
      setTogglingHide(false);
    }
  };

  // Tab labels carry ids so the panel can name itself after the active tab.
  const uid = useId();
  const tabLabelId = (id: HomeTab) => `${uid}-tab-${id}`;
  const tabItems: TabItem[] = [
    { id: "tokens", label: <span id={tabLabelId("tokens")}>Tokens</span> },
    { id: "activity", label: <span id={tabLabelId("activity")}>Activity</span> },
  ];

  // --- which presentation ---------------------------------------------------------------
  const blocking = !accountsLoaded && anyError != null;
  const booting = !accountsLoaded && anyError == null;
  const loadingBalances =
    accountsLoaded && accounts.length > 0 && balances.status === "loading" && balances.data == null;
  const offlineCached = offline && assets.length > 0;
  // A wallet with money waiting in the inbox is not empty, whatever the balances
  // say: on a fresh install there are no dApp accounts yet, so this branch is
  // exactly the state a first stealth payment arrives into. Falling through to
  // EmptyHome there would hide the note behind a screen with no way to reach it.
  const emptyIdentity =
    accountsLoaded &&
    quarantined === 0 &&
    (accounts.length === 0 ||
      (balances.data != null &&
        assets.length === 0 &&
        activity.status === "ready" &&
        (activity.data?.length ?? 0) === 0));

  // Fiat when we have prices, the actual holding when we do not — never a
  // "$0.00" that reads as an empty wallet.
  const totalText =
    total != null ? (formatFiat(total, currency) ?? "-") : nativeTotalText(assets);

  return (
    <div className="h-full flex flex-col">
      <HomeHeader handle={handle} connection={connection} loginEnabled={loginOk} />

      {blocking ? (
        <div className="p-4">
          <Banner
            variant={offline ? "warning" : "danger"}
            title={offline ? "You're offline" : "Couldn't load your wallet"}
            action={
              <Button size="sm" variant="secondary" onClick={retryAll}>
                Retry
              </Button>
            }
          >
            {offline
              ? "Your money is safe. We'll catch up the moment you reconnect."
              : anyError?.message}
          </Banner>
        </div>
      ) : booting || loadingBalances ? (
        <HomeSkeleton />
      ) : offlineCached ? (
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="px-4 pt-3">
            <Banner variant="info" title="You're offline">
              Your money is safe. Showing your last balances. We'll catch up when you reconnect.
            </Banner>
          </div>
          <p
            role="img"
            aria-label={hidden ? "Balance hidden" : `Total balance ${totalText}, cached`}
            className={cx(
              "text-hero text-content-muted px-5 pt-4 m-0",
              hidden && "blur-sm select-none",
            )}
          >
            {hidden ? "••••••" : totalText}
          </p>
          <div className="px-2 pt-3 pb-4">
            {assets.map((a) => (
              <TokenRow key={a.key} asset={a} hidden={hidden} currency={currency} cached />
            ))}
          </div>
        </div>
      ) : emptyIdentity ? (
        <EmptyHome currency={currency} />
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto">
          <section aria-label="Balance" className="px-5 pt-3 pb-1">
            <div className="flex items-center justify-between">
              <span className="text-caption text-value">Total balance</span>
              <IconButton
                size="sm"
                label={hidden ? "Show balances" : "Hide balances"}
                onClick={() => void toggleHidden()}
                disabled={togglingHide}
                className="text-content-faint -mr-1.5"
              >
                {hidden ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
              </IconButton>
            </div>
            <p
              role="img"
              aria-label={hidden ? "Balance hidden" : `Total balance ${totalText}`}
              className={cx("text-hero text-value m-0", hidden && "blur-sm select-none")}
            >
              {hidden ? "••••••" : totalText}
            </p>
            {!hidden && activity.data != null && delta !== 0 && (
              <p
                className={cx(
                  "text-caption m-0 mt-1.5",
                  delta > 0 ? "text-accent" : "text-content-muted",
                )}
              >
                {delta > 0 ? "+" : "-"} {formatFiat(Math.abs(delta), currency)} this week
              </p>
            )}
          </section>

          <ActionRow sendEnabled={sendEnabled} />

          <div className="sticky top-0 z-10 bg-surface px-2">
            <Tabs items={tabItems} active={tab} onChange={(id) => setTab(id as HomeTab)} />
          </div>

          <div role="tabpanel" aria-labelledby={tabLabelId(tab)} className="px-2 pt-2 pb-4">
            {tab === "tokens" &&
              (balances.error && balances.data == null ? (
                <Banner
                  variant="danger"
                  title="Couldn't load your tokens"
                  action={
                    <Button size="sm" variant="secondary" onClick={balances.reload}>
                      Retry
                    </Button>
                  }
                >
                  {balances.error.message}
                </Banner>
              ) : (
                <TokensTab
                  assets={assets}
                  hidden={hidden}
                  currency={currency}
                  quarantined={quarantined}
                  onQuarantinePress={() => setInboxOpen(true)}
                />
              ))}
            {tab === "activity" && (
              <ActivityTab
                activity={activity}
                booting={false}
                hidden={hidden}
                showFiat={showFiat}
                currency={currency}
              />
            )}
          </div>
        </div>
      )}

      <InboxSheet open={inboxOpen} onClose={() => setInboxOpen(false)} inbox={inbox} />
    </div>
  );
}

/** Loading frame (627:597): hero card + three row cards, all shimmering. */
function HomeSkeleton() {
  return (
    <div role="status" aria-label="Loading your balance" className="flex flex-col gap-3 px-4 pt-4">
      <div className="rounded-lg bg-surface-raised p-4 flex flex-col gap-3.5">
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="h-9 w-44" />
      </div>
      {[0, 1, 2].map((i) => (
        <div key={i} className="rounded-lg bg-surface-raised px-4 py-4 flex items-center gap-3">
          <Skeleton circle className="h-9 w-9" />
          <div className="flex-1 flex flex-col gap-2">
            <Skeleton className="h-3.5 w-3/5" />
            <Skeleton className="h-3 w-2/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Empty frame (627:570): $0.00 hero, quiet coin mark, "Nothing here yet", Add money. */
function EmptyHome({ currency }: { currency: string }) {
  return (
    <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
      <p className="text-hero text-content-muted px-5 pt-4 m-0">{formatFiat(0, currency)}</p>
      <div className="flex-1 flex flex-col items-center justify-center px-6 pb-10 text-center">
        <span
          aria-hidden="true"
          className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-surface-raised text-value"
        >
          <CircleDot size={30} strokeWidth={1.5} />
        </span>
        <span aria-hidden="true" className="mt-3 h-px w-8 bg-border-strong" />
        <h2 className="text-heading text-content m-0 mt-5">Nothing here yet</h2>
        <p className="text-body text-content-muted m-0 mt-2 max-w-56">
          When money arrives, it shows up right here.
        </p>
        <Button className="rounded-full px-6 mt-5" onClick={() => navigate("/receive")}>
          Add money
        </Button>
      </div>
    </div>
  );
}
