/**
 * ACT-03 — transaction detail sheet: hero amount, From/Network/Fee/Block/Status
 * key-values, and a full-hash explorer link. Fee and block aren't part of the
 * ActivityItem contract yet — they render as "—" until the background supplies
 * them, never as fabricated numbers.
 */

import { useState, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { AddressText, Banner, Button, KeyValueList, Modal } from "../../components";
import { cx } from "../../lib/cx";
import { errorMessage } from "../../lib/errors";
import { formatFiat, formatUnits, hostFromOrigin } from "../../lib/format";
import { useServices, useSession } from "../../state/provider";
import type { Account, ActivityItem, Network } from "../../services/types";
import {
  ACTIVITY_SIGN,
  CHAIN_NAME,
  CHAIN_NATIVE,
  explorerName,
  looksLikeAddress,
  STATUS_LABEL,
  titleOf,
  txExplorerUrl,
} from "./lib";

export function DetailSheet({
  item,
  accounts,
  networks,
  hidden,
  showFiat,
  currency,
  onClose,
}: {
  item: ActivityItem | null;
  accounts: Account[];
  networks: Network[];
  hidden: boolean;
  showFiat: boolean;
  currency: string;
  onClose: () => void;
}) {
  return (
    <Modal open={item != null} onClose={onClose} title={item ? titleOf(item) : undefined} sheet>
      {item && (
        <DetailBody
          item={item}
          accounts={accounts}
          networks={networks}
          hidden={hidden}
          showFiat={showFiat}
          currency={currency}
        />
      )}
    </Modal>
  );
}

function DetailBody({
  item,
  accounts,
  networks,
  hidden,
  showFiat,
  currency,
}: {
  item: ActivityItem;
  accounts: Account[];
  networks: Network[];
  hidden: boolean;
  showFiat: boolean;
  currency: string;
}) {
  const sign = ACTIVITY_SIGN[item.kind];
  const decimals = item.decimals ?? CHAIN_NATIVE[item.chain].decimals;
  const symbol = item.assetSymbol ?? CHAIN_NATIVE[item.chain].symbol;
  const fiat = showFiat ? formatFiat(item.fiatValue, currency) : null;

  const network = networks.find((n) => n.chain === item.chain);
  const counterparty = counterpartyValue(item, accounts);

  return (
    <div className="flex flex-col gap-1">
      {item.announcePending && <AnnouncePendingNotice />}
      {item.amount != null && (
        <div className="mb-2">
          <p
            className={cx(
              "text-mono-display m-0",
              sign === "+" ? "text-value" : "text-content",
              hidden && "blur-sm select-none",
            )}
            role="img"
            aria-label={
              hidden ? "Amount hidden" : `${sign ?? ""}${formatUnits(item.amount, decimals)} ${symbol}`
            }
          >
            {hidden ? "••••••" : `${sign ?? ""} ${fiat ?? `${formatUnits(item.amount, decimals)} ${symbol}`}`}
          </p>
          {fiat && !hidden && (
            <p className="text-mono-caption text-content-muted m-0 mt-0.5">
              {formatUnits(item.amount, decimals)} {symbol}
            </p>
          )}
        </div>
      )}

      <KeyValueList
        items={[
          ...(counterparty ? [counterparty] : []),
          { label: "Network", value: network?.name ?? CHAIN_NAME[item.chain] },
          { label: "Fee", value: <Mono>-</Mono> },
          { label: "Block", value: <Mono>-</Mono> },
          { label: "Status", value: STATUS_LABEL[item.status] },
        ]}
      />

      <a
        href={txExplorerUrl(network?.explorerUrl, item.chain, item.txHash)}
        target="_blank"
        rel="noreferrer"
        className={cx(
          "inline-flex items-center gap-1 self-start mt-2 rounded-xs text-body-strong text-accent",
          "transition-colors duration-(--motion-fast) ease-standard hover:text-accent-hover",
        )}
      >
        View on {explorerName(item.chain, network?.explorerUrl)}
        <ArrowUpRight size={14} aria-hidden="true" />
      </a>
    </div>
  );
}

/**
 * The honest state of a stealth send whose announcement hasn't landed: the
 * money HAS left and is sitting at the one-time address, but the private
 * notice that lets the recipient's wallet find it isn't published yet. The
 * background retries on every check; this offers the same retry on demand.
 * Deliberately not a "failed payment" face — a Retry that re-sent the money
 * would be far worse than the wait.
 */
function AnnouncePendingNotice() {
  const services = useServices();
  const pushToast = useSession((s) => s.pushToast);
  const refresh = useSession((s) => s.refresh);
  const [retrying, setRetrying] = useState(false);

  const retry = async () => {
    setRetrying(true);
    try {
      await services.retryAnnouncements();
      await refresh();
      pushToast("success", "Retried", "If it went through, this notice disappears from the payment.");
    } catch (err) {
      pushToast(
        "error",
        "Still couldn't publish it",
        errorMessage(err, "The network endpoint didn't answer."),
      );
    } finally {
      setRetrying(false);
    }
  };

  return (
    <Banner
      variant="warning"
      title="The recipient can't see this payment yet"
      className="mb-2"
      action={
        <Button size="sm" variant="secondary" loading={retrying} onClick={() => void retry()}>
          Retry now
        </Button>
      }
    >
      The money left your wallet, but the private notice that lets the recipient's
      wallet find it hasn't been published. Kivuli keeps retrying automatically:
      nothing is lost, and nothing needs to be sent again.
    </Banner>
  );
}

/** From / To / Spender row — friendly identity first, truncated address last. */
function counterpartyValue(
  item: ActivityItem,
  accounts: Account[],
): { label: string; value: ReactNode } | null {
  const label =
    item.kind === "send"
      ? "To"
      : item.kind === "approve"
        ? "Spender"
        : item.kind === "receive" || item.kind === "sweep" || item.kind === "shield"
          ? "From"
          : "With";

  if (item.kind === "approve") {
    const originLabel = item.origin
      ? (accounts.find((a) => a.origin === item.origin)?.label ?? hostFromOrigin(item.origin))
      : null;
    if (originLabel) return { label, value: originLabel };
    if (item.counterparty) return { label, value: <AddressText value={item.counterparty} /> };
    return null;
  }

  if (item.counterparty) {
    return {
      label,
      value: looksLikeAddress(item.counterparty) ? (
        <AddressText value={item.counterparty} />
      ) : (
        item.counterparty
      ),
    };
  }
  if (item.origin) {
    return {
      label: "With",
      value: accounts.find((a) => a.origin === item.origin)?.label ?? hostFromOrigin(item.origin),
    };
  }
  return null;
}

function Mono({ children }: { children: ReactNode }) {
  return <span className="text-mono-body text-content">{children}</span>;
}
