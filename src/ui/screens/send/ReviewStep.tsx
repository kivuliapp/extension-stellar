/**
 * SEND-06 — review. Recipient identity up top (avatar card for visible addresses,
 * a quiet "To" row for Kivuli-private recipients), then Amount / Network / Privacy /
 * Fee / Total. The fee is quiet: no editor, no Edit affordance — normal speed, done.
 */

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Avatar, Banner, Button, Divider } from "../../components";
import { formatFiat, formatUnits, truncateMiddle } from "../../lib/format";
import { useServices } from "../../state/provider";
import type { RecipientResolution, SendQuote, SendRequest } from "../../services/types";
import {
  chainName,
  isNativeAsset,
  loadError,
  nativeDecimalsOf,
  nativeSymbolOf,
  rawToUnitsNumber,
  recipientDisplay,
  type Load,
  type SpendableAsset,
} from "./flow";
import { FeeRow, StepBody, StepFooter } from "./parts";

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <span className="text-body text-content-muted shrink-0">{label}</span>
      <span className="text-body text-content text-right min-w-0 truncate">{value}</span>
    </div>
  );
}

export function ReviewStep({
  selected,
  resolution,
  amountRaw,
  maxSend = false,
  rate,
  currency,
  onSend,
}: {
  selected: SpendableAsset | null;
  resolution: RecipientResolution | null;
  amountRaw: string | null;
  /** The amount came from MAX; broadcast fixes the final figure, downward only. */
  maxSend?: boolean;
  rate: number | null;
  currency: string;
  onSend: () => void;
}) {
  const service = useServices();

  const request: SendRequest | null = useMemo(() => {
    if (!selected || !amountRaw || !resolution?.resolved) return null;
    return {
      accountId: selected.account.id,
      assetId: selected.asset.assetId,
      amount: amountRaw,
      recipient: resolution.resolved,
      recipientKind: resolution.kind ?? "address",
      max: maxSend || undefined,
    };
  }, [selected, amountRaw, resolution, maxSend]);

  const [quote, setQuote] = useState<Load<SendQuote>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    if (!request) return;
    setQuote({ status: "loading" });
    service.getSendQuote(request).then(
      (q) => {
        if (alive) setQuote({ status: "ready", data: q });
      },
      (err: unknown) => {
        if (alive) setQuote(loadError(err));
      },
    );
    return () => {
      alive = false;
    };
  }, [service, request, attempt]);

  if (!request || !selected || !resolution) {
    return (
      <StepBody>
        <Banner variant="danger" title="This send is incomplete">
          A recipient and amount are required. Go back and finish the earlier steps.
        </Banner>
      </StepBody>
    );
  }

  const { asset, account } = selected;
  const chain = account.chain;
  const native = isNativeAsset(asset.assetId);
  const isPrivate = resolution.privacy === "private";
  // Card with the concrete address for address-shaped recipients (raw address);
  // Kivuli-side identities (@handle, meta-address) keep the quiet "To" row.
  const showAddressCard = resolution.resolved != null && resolution.kind === "address";
  const display = recipientDisplay(resolution);

  const amountFiat = rate != null ? rawToUnitsNumber(request.amount, asset.decimals) * rate : null;
  const amountUnits = formatUnits(request.amount, asset.decimals);
  const fee =
    quote.status === "ready"
      ? (quote.data.fees.find((f) => f.tier === "normal") ?? quote.data.fees[0])
      : null;
  const blocker = quote.status === "ready" ? quote.data.blocker : undefined;

  const total = (() => {
    if (amountFiat != null)
      return formatFiat(amountFiat + (fee?.fiatValue ?? 0), currency) ?? "";
    if (native && fee)
      return `${formatUnits((BigInt(request.amount) + BigInt(fee.fee)).toString(), asset.decimals)} ${asset.symbol}`;
    return `${amountUnits} ${asset.symbol}`;
  })();

  return (
    <>
      <StepBody className="px-0 gap-0">
        {showAddressCard ? (
          <div className="flex items-center gap-3 px-4 pt-2 pb-4">
            <Avatar address={resolution.resolved!} size={40} />
            <div className="min-w-0">
              <p className="text-body-strong text-content m-0 truncate">{display}</p>
              {resolution.displayName && (
                <p className="text-mono-caption text-content-muted m-0 truncate" translate="no">
                  {truncateMiddle(resolution.resolved!, 8, 7)}
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="pt-1" />
        )}
        <Divider />

        <div className="px-4 py-1">
          {!showAddressCard && <Row label="To" value={display} />}
          <Row
            label="Amount"
            value={
              <span className="text-mono-body text-value" translate="no">
                {amountFiat != null
                  ? `${formatFiat(amountFiat, currency)} · ${amountUnits} ${asset.symbol}`
                  : `${amountUnits} ${asset.symbol}`}
              </span>
            }
          />
          {maxSend && (
            <p className="text-caption text-content-faint m-0 -mt-1 pb-1 text-right">
              Max send: the final amount is set at broadcast and never exceeds this.
            </p>
          )}
          <Row label="Network" value={chainName(chain)} />
          <Row label="Privacy" value={isPrivate ? "Private end-to-end" : "Visible on their side"} />
          <FeeRow
            className="py-2.5"
            quote={quote}
            chain={chain}
            currency={currency}
            onRetry={() => setAttempt((n) => n + 1)}
          />
        </div>
        <Divider />

        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <span className="text-body text-content-muted">Total</span>
          <span className="text-heading text-content" translate="no">
            {total}
          </span>
        </div>
        {native && fee && amountFiat != null && (
          <p className="sr-only">
            Total includes the network fee of {formatUnits(fee.fee, nativeDecimalsOf(chain))}{" "}
            {nativeSymbolOf(chain)}.
          </p>
        )}

        {blocker && (
          <div className="px-4 pt-2">
            <Banner variant="danger" title="This send can’t go through">
              {blocker}
            </Banner>
          </div>
        )}
      </StepBody>

      <StepFooter>
        <Button full size="lg" disabled={quote.status !== "ready" || blocker != null} onClick={onSend}>
          Send
        </Button>
      </StepFooter>
    </>
  );
}
