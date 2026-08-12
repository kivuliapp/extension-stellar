/**
 * Asset detail (HOME-03): one token across the whole identity — gold fiat hero,
 * a lightweight token-colored sparkline (deterministic per token+range, no chart
 * lib and no live price feed — illustrative until quotes are wired), the asset-id
 * row, explorer link, Send/Receive/Swap, and the quiet "Hide this token" action.
 *
 * Routed as "#/asset/:chain/:assetId"; props override the route for Storybook.
 */

import { useMemo, useState } from "react";
import { ArrowUpRight, Coins } from "lucide-react";
import { goBack, navigate, useRoute } from "../../app/router";
import { AddressText, Banner, Button, EmptyState, Skeleton, StepHeader } from "../../components";
import { cx } from "../../lib/cx";
import { formatFiat, formatUnits } from "../../lib/format";
import { useServices, useSession } from "../../state/provider";
import { openExternal } from "../../lib/external";
import { explorerName } from "../activity/lib";
import type { ChainKey } from "../../services/types";
import {
  aggregateBalances,
  CHAIN_DISPLAY,
  fetchAllBalances,
  hideAsset,
  type AccountAssets,
} from "./lib";
import { useServiceData } from "./useServiceData";

const RANGES = ["1D", "1W", "1M", "1Y"] as const;
type Range = (typeof RANGES)[number];

/** Curated assets we can vouch for in the mock phase. */
const VERIFIED = new Set(["xlm"]);

/** Token-colored sparkline: gold for the native, accent for everything else. */
const SPARK_CLASS: Record<string, string> = { xlm: "text-value" };

/** Deterministic gently-rising walk — same token + range, same line. */
function sparkPath(seed: string, width = 320, height = 64): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 2654435761);
  let state = (h >>> 0) || 1;
  const rand = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const n = 32;
  const pad = 4;
  let v = 0.3 + rand() * 0.2;
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    v = Math.min(0.95, Math.max(0.05, v + (rand() - 0.42) * 0.14));
    const x = pad + (i * (width - pad * 2)) / (n - 1);
    const y = height - pad - v * (height - pad * 2);
    parts.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return parts.join(" ");
}

export function AssetDetail(props: { chain?: ChainKey; assetId?: string }) {
  const route = useRoute();
  const routeChain = route.segments[1];
  const chain: ChainKey | null = props.chain ?? (routeChain === "stellar" ? routeChain : null);
  const assetId = props.assetId ?? route.segments[2] ?? null;

  const service = useServices();
  const accounts = useSession((s) => s.accounts);
  const accountsLoaded = useSession((s) => s.accountsLoaded);
  const capabilities = useSession((s) => s.capabilities);
  const settings = useSession((s) => s.settings);
  const pushToast = useSession((s) => s.pushToast);
  const networks = useSession((s) => s.networks);

  const accountsKey = accounts.map((a) => a.id).join(",");
  const balances = useServiceData<AccountAssets[]>(
    () => fetchAllBalances(service, accounts),
    [accountsKey],
  );

  const [range, setRange] = useState<Range>("1W");

  const asset =
    chain && assetId
      ? (aggregateBalances(balances.data ?? []).find(
          (a) => a.chain === chain && a.assetId === assetId,
        ) ?? null)
      : null;

  const hidden = settings?.hideBalances ?? false;
  const currency = settings?.currency ?? "USD";
  const loading = !accountsLoaded || (balances.status === "loading" && balances.data == null);
  const blockingError = balances.data == null && balances.error != null ? balances.error : null;

  const sendEnabled = capabilities?.walletSend !== false;
  const sparkClass = asset ? (SPARK_CLASS[asset.assetId] ?? "text-accent") : "text-accent";
  const path = useMemo(
    () => (asset ? sparkPath(`${asset.key}:${range}`) : ""),
    [asset?.key, range],
  );

  const onSend = () => {
    if (!sendEnabled) {
      pushToast(
        "info",
        "Sends happen inside dApps for now",
        "Spend from a dApp using its connected wallet. Incoming money still lands here.",
      );
      return;
    }
    navigate(`/send?asset=${assetId ?? ""}`);
  };

  const onHide = () => {
    if (!asset) return;
    hideAsset(asset.key);
    pushToast(
      "success",
      `${asset.symbol} hidden`,
      "It disappears from your list only. Your balance is untouched.",
    );
    goBack();
  };

  const amountText = asset ? formatUnits(asset.amount, asset.decimals) : "";
  const fiatText = asset ? formatFiat(asset.fiatValue, currency) : null;
  const heroText = fiatText ?? (asset ? `${amountText} ${asset.symbol}` : "");

  return (
    <div className="h-full flex flex-col">
      <StepHeader title={asset?.symbol ?? assetId?.toUpperCase() ?? "Token"} onBack={() => goBack()} />
      <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-5">
        {loading ? (
          <div role="status" aria-label="Loading token" className="flex flex-col gap-4 pt-2">
            <Skeleton className="h-9 w-40" />
            <Skeleton className="h-4 w-56" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-7 w-44" />
          </div>
        ) : blockingError ? (
          <Banner
            variant={blockingError.code === "offline" ? "warning" : "danger"}
            title={blockingError.code === "offline" ? "You're offline" : "Couldn't load this token"}
            className="mt-2"
            action={
              <Button size="sm" variant="secondary" onClick={balances.reload}>
                Retry
              </Button>
            }
          >
            {blockingError.message}
          </Banner>
        ) : !asset ? (
          <EmptyState
            icon={<Coins size={22} aria-hidden="true" />}
            title="Nothing to show"
            body="This token isn't in your wallet anymore."
            action={
              <Button size="sm" variant="secondary" onClick={() => goBack()}>
                Go back
              </Button>
            }
          />
        ) : (
          <>
            <p
              role="img"
              aria-label={hidden ? "Balance hidden" : `${asset.symbol} balance ${heroText}`}
              className={cx("text-hero text-value m-0 pt-1", hidden && "blur-sm select-none")}
            >
              {hidden ? "••••••" : heroText}
            </p>
            <p
              className={cx(
                "text-body-sm text-content-muted m-0 mt-2.5",
                hidden && "blur-sm select-none",
              )}
              aria-hidden={hidden || undefined}
            >
              {hidden ? "•••" : `${amountText} ${asset.symbol} on ${CHAIN_DISPLAY[asset.chain]}`}
              {!hidden && VERIFIED.has(asset.assetId) && " · verified"}
            </p>

            <svg
              viewBox="0 0 320 64"
              preserveAspectRatio="none"
              role="img"
              aria-label={`${asset.symbol} trend, illustrative`}
              className={cx("w-full h-16 mt-5", sparkClass)}
            >
              <path
                d={path}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            <div role="radiogroup" aria-label="Chart range" className="flex gap-1.5 mt-3">
              {RANGES.map((r) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={r === range}
                  onClick={() => setRange(r)}
                  className={cx(
                    "h-7 px-3 rounded-full text-caption",
                    "transition-colors duration-(--motion-fast) ease-standard",
                    r === range
                      ? "bg-surface-overlay text-content border border-border-subtle"
                      : "text-content-faint hover:text-content-muted",
                  )}
                >
                  {r}
                </button>
              ))}
            </div>

            {asset.address && (
              <div className="flex items-center justify-between gap-3 mt-6">
                <span className="text-body text-content-muted">Asset</span>
                <AddressText value={asset.address} head={8} tail={7} />
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                // An issued asset links to its asset page (stellar.expert keys
                // it as CODE-ISSUER); the native coin has none, so that falls
                // back to the explorer's front page rather than fabricating a
                // URL that 404s.
                const base =
                  networks?.find((n) => n.chain === asset.chain)?.explorerUrl ??
                  "https://stellar.expert/explorer/testnet";
                const url = asset.address
                  ? `${base.replace(/\/$/, "")}/asset/${asset.address.replace(":", "-")}`
                  : base;
                if (!openExternal(url)) {
                  pushToast("error", "Couldn't open the explorer", "That link didn't look safe.");
                }
              }}
              className={cx(
                "mt-4 inline-flex items-center gap-1 text-body text-accent rounded-xs",
                "hover:text-accent-hover transition-colors duration-(--motion-fast) ease-standard",
              )}
            >
              View on {explorerName(asset.chain, networks?.find((n) => n.chain === asset.chain)?.explorerUrl)}
              <ArrowUpRight size={14} aria-hidden="true" />
            </button>

            <div className="flex gap-2.5 mt-6">
              <Button className="rounded-full flex-1" onClick={onSend}>
                Send
              </Button>
              <Button
                variant="secondary"
                className="rounded-full flex-1"
                onClick={() => navigate("/receive")}
              >
                Receive
              </Button>
            </div>

            <Button variant="ghost" full className="mt-3 text-content-muted" onClick={onHide}>
              Hide this token
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
