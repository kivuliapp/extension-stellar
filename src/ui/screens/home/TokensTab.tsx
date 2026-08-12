/**
 * Tokens tab (HOME-01): identity-level token rows — each token summed across every
 * wallet, subtitled with its chain. Rows open the asset detail. The quarantine
 * line at the end is a quiet hook — money that arrived but hasn't cleared review
 * yet is acknowledged, never alarming — and it opens the inbox sheet where that
 * money can be checked and moved.
 */

import { useState } from "react";
import { CircleDot } from "lucide-react";
import { navigate } from "../../app/router";
import { Button, Input, TokenIcon } from "../../components";
import { useServices, useSession } from "../../state/provider";
import { cx } from "../../lib/cx";
import { errorMessage } from "../../lib/errors";
import { formatFiat, formatUnits } from "../../lib/format";
import { CHAIN_DISPLAY, type AggregatedAsset } from "./lib";

/**
 * Token row without the ListRow chevron (the frame shows none) — composed locally
 * with the same metrics and hover states.
 */
export function TokenRow({
  asset,
  hidden,
  currency,
  cached = false,
  onPress,
}: {
  asset: AggregatedAsset;
  hidden: boolean;
  currency: string;
  /** Offline presentation: "Stellar · cached" subtitle. */
  cached?: boolean;
  onPress?: () => void;
}) {
  const amountText = formatUnits(asset.amount, asset.decimals);
  const fiatText = formatFiat(asset.fiatValue, currency);
  const subtitle = cached ? `${CHAIN_DISPLAY[asset.chain]} · cached` : CHAIN_DISPLAY[asset.chain];

  const content = (
    <>
      <TokenIcon symbol={asset.symbol} size={36} />
      <span className="flex-1 min-w-0 text-left">
        <span className="text-body-strong text-content block truncate">{asset.symbol}</span>
        <span className="text-caption text-content-muted block truncate mt-0.5">{subtitle}</span>
      </span>
      <span className="shrink-0 flex flex-col items-end gap-0.5">
        <span
          role="img"
          aria-label={hidden ? "Balance hidden" : `${amountText} ${asset.symbol}`}
          className={cx("text-mono-body text-content", hidden && "blur-sm select-none")}
        >
          {hidden ? "••••" : amountText}
        </span>
        {fiatText && (
          <span
            aria-hidden={hidden || undefined}
            className={cx("text-mono-caption text-content-muted", hidden && "blur-sm select-none")}
          >
            {hidden ? "•••" : fiatText}
          </span>
        )}
      </span>
    </>
  );

  if (!onPress) return <div className="flex items-center gap-3 px-3 py-3 rounded-md">{content}</div>;
  return (
    <button
      type="button"
      onClick={onPress}
      aria-label={`${asset.symbol} on ${CHAIN_DISPLAY[asset.chain]}`}
      className={cx(
        "w-full flex items-center gap-3 px-3 py-3 rounded-md",
        "transition-colors duration-(--motion-fast) ease-standard",
        "hover:bg-surface-hover active:bg-surface-pressed",
      )}
    >
      {content}
    </button>
  );
}

export function TokensTab({
  assets,
  hidden,
  currency,
  quarantined,
  onQuarantinePress,
}: {
  assets: AggregatedAsset[];
  hidden: boolean;
  currency: string;
  /** Payments that arrived but haven't cleared review yet — quiet line. */
  quarantined: number;
  /** Opens the inbox sheet; without it the line stays informational. */
  onQuarantinePress?: () => void;
}) {
  // Money that has arrived but not been swept is the ONLY thing on screen for a
  // freshly funded wallet, so the empty branch has to carry the quarantine hook
  // too — returning early here once hid a first stealth payment behind a
  // "Nothing here yet" with no way to reach it.
  if (assets.length === 0) {
    const waiting = quarantined > 0;
    return (
      <div className="flex flex-col items-center text-center gap-2 px-6 py-8">
        <span
          aria-hidden="true"
          className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-surface-raised text-value"
        >
          <CircleDot size={22} strokeWidth={1.5} />
        </span>
        <h3 className="text-body-strong text-content m-0 mt-1">
          {waiting ? "Money is waiting" : "Nothing here yet"}
        </h3>
        <p className="text-body-sm text-content-muted m-0 max-w-56">
          {waiting
            ? "A payment arrived privately. Check it and move it into a wallet to spend it."
            : "When money arrives, it shows up right here."}
        </p>
        {waiting && onQuarantinePress ? (
          <Button size="sm" className="rounded-full px-5 mt-2" onClick={onQuarantinePress}>
            Review payment{quarantined === 1 ? "" : "s"}
          </Button>
        ) : (
          <Button size="sm" className="rounded-full px-5 mt-2" onClick={() => navigate("/receive")}>
            Add money
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {assets.map((asset) => (
        <TokenRow
          key={asset.key}
          asset={asset}
          hidden={hidden}
          currency={currency}
          onPress={() => navigate(`/asset/${asset.chain}/${asset.assetId}`)}
        />
      ))}
      {quarantined > 0 &&
        (onQuarantinePress ? (
          <button
            type="button"
            onClick={onQuarantinePress}
            className={cx(
              "self-center mt-4 mb-1 rounded-xs text-caption text-accent",
              "transition-colors duration-(--motion-fast) ease-standard hover:text-accent-hover",
            )}
          >
            {quarantined === 1 ? "1 token in quarantine" : `${quarantined} tokens in quarantine`}
          </button>
        ) : (
          <p className="text-caption text-accent text-center pt-4 pb-1 m-0">
            {quarantined === 1 ? "1 token in quarantine" : `${quarantined} tokens in quarantine`}
          </p>
        ))}

      {/* The background validates the asset against Horizon's index, but
          nothing ever called it — so an asset the wallet holds stayed
          invisible with no way to add it. */}
      <ImportTokenRow />
    </div>
  );
}

/** Paste an asset id (CODE:ISSUER); the background verifies it against Horizon. */
function ImportTokenRow() {
  const service = useServices();
  const pushToast = useSession((s) => s.pushToast);
  const refresh = useSession((s) => s.refresh);
  const [open, setOpen] = useState(false);
  const [assetId, setAssetId] = useState("");
  const [busy, setBusy] = useState(false);

  const valid = /^[A-Za-z0-9]{1,12}:G[A-Z2-7]{55}$/.test(assetId.trim());

  const add = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const token = await service.importToken(assetId.trim());
      setOpen(false);
      setAssetId("");
      pushToast("success", `${token.symbol} added`, token.name);
      void refresh();
    } catch (err) {
      pushToast(
        "error",
        "Couldn't add that asset",
        errorMessage(err),
      );
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cx(
          "self-center mt-3 mb-1 rounded-xs text-caption text-content-muted",
          "transition-colors duration-(--motion-fast) ease-standard hover:text-content",
        )}
      >
        Add an asset
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-2 px-2 pt-3">
      <Input
        label="Asset id (CODE:ISSUER)"
        value={assetId}
        onChange={(e) => setAssetId(e.target.value)}
        placeholder="USDC:G…"
        mono
        autoFocus
        disabled={busy}
        hint="The asset's code and its issuer's G address, joined by a colon. Kivuli verifies it exists on this network."
      />
      <div className="flex gap-2">
        <Button size="sm" loading={busy} disabled={!valid} onClick={() => void add()}>
          Add asset
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setOpen(false);
            setAssetId("");
          }}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
