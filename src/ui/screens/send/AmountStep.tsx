/**
 * SEND-04 — amount. USD-first entry in gold with a token switch and MAX, the
 * quiet one-line fee above the footer, and the insufficient state's exact copy:
 * "You have $180.00 — add $50.00 to send this."
 */

import { useEffect, useId, useRef, useState } from "react";
import { Banner, Button, Skeleton } from "../../components";
import { cx } from "../../lib/cx";
import { formatFiat, formatUnits } from "../../lib/format";
import { useServices } from "../../state/provider";
import type { RecipientResolution, SendQuote } from "../../services/types";
import {
  chainName,
  isNativeAsset,
  loadError,
  parseEntry,
  rawToInput,
  rawToUnitsNumber,
  recipientDisplay,
  type EntryMode,
  type Load,
  type SpendableAsset,
} from "./flow";
import { FeeRow, StepBody, StepFooter } from "./parts";

export function AmountStep({
  spendables,
  onRetrySpendables,
  selected,
  resolution,
  entry,
  entryMode,
  onEntry,
  onEntryMode,
  maxSend,
  onMaxSend,
  rate,
  currency,
  onReview,
}: {
  spendables: Load<SpendableAsset[]>;
  onRetrySpendables: () => void;
  selected: SpendableAsset | null;
  resolution: RecipientResolution | null;
  entry: string;
  entryMode: EntryMode;
  onEntry: (entry: string) => void;
  onEntryMode: (mode: EntryMode) => void;
  /** The current entry came from MAX and is still untouched. */
  maxSend: boolean;
  onMaxSend: (max: boolean) => void;
  rate: number | null;
  currency: string;
  onReview: () => void;
}) {
  const service = useServices();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  // Fee quote up front so MAX and the insufficiency check are fee-aware and the
  // quiet fee line is real. Amount doesn't change the fee, so one fetch suffices.
  const [quote, setQuote] = useState<Load<SendQuote>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const accountId = selected?.account.id ?? null;
  const assetId = selected?.asset.assetId ?? null;
  const recipient = resolution?.resolved ?? null;
  const recipientKind = resolution?.kind ?? "address";
  useEffect(() => {
    let alive = true;
    if (!accountId || !assetId || !recipient) return;
    setQuote({ status: "loading" });
    service
      .getSendQuote({ accountId, assetId, amount: "0", recipient, recipientKind })
      .then(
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
  }, [service, accountId, assetId, recipient, recipientKind, attempt]);

  // Fiat-first entry is only tenable while a rate exists — fall back to token
  // entry so the user is never stranded in a denomination we can't convert.
  useEffect(() => {
    if (entryMode === "fiat" && rate == null) {
      onEntryMode("token");
      onEntry("");
    }
  }, [entryMode, rate, onEntryMode, onEntry]);

  if (spendables.status === "loading") {
    return (
      <>
        <StepBody>
          <div role="status" aria-label="Loading" className="flex flex-col items-center gap-4 pt-16">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-10 w-36" />
            <Skeleton className="h-4 w-28" />
          </div>
        </StepBody>
        <StepFooter>
          <Button full size="lg" disabled>
            Review
          </Button>
        </StepFooter>
      </>
    );
  }

  if (spendables.status === "error") {
    return (
      <StepBody>
        <Banner
          variant={spendables.offline ? "warning" : "danger"}
          title={spendables.offline ? "You appear to be offline" : "Couldn’t load your balances"}
          action={
            <Button size="sm" variant="secondary" onClick={onRetrySpendables}>
              Retry
            </Button>
          }
        >
          {spendables.message}
        </Banner>
      </StepBody>
    );
  }

  if (!selected || !resolution) {
    return (
      <StepBody>
        <Banner variant="danger" title="This send is incomplete">
          A recipient and token are required. Go back and finish the earlier steps.
        </Banner>
      </StepBody>
    );
  }

  const { asset, account } = selected;
  const chain = account.chain;
  const native = isNativeAsset(asset.assetId);
  const parsed = parseEntry(entry, entryMode, rate, asset.decimals);

  const normalFee =
    quote.status === "ready"
      ? (quote.data.fees.find((f) => f.tier === "normal") ?? quote.data.fees[0])?.fee
      : null;
  const feeReserve = native ? BigInt(normalFee ?? "0") : 0n;
  const balance = BigInt(asset.amount);
  const spendableRaw = balance > feeReserve ? balance - feeReserve : 0n;
  const insufficient = parsed.raw != null && BigInt(parsed.raw) > spendableRaw;

  const spendableUnits = rawToUnitsNumber(spendableRaw.toString(), asset.decimals);
  const insufficientCopy = (() => {
    if (!insufficient || parsed.raw == null) return null;
    if (rate != null && entryMode === "fiat") {
      const have = spendableUnits * rate;
      const need = rawToUnitsNumber(parsed.raw, asset.decimals) * rate - have;
      return `You have ${formatFiat(have, currency)}. Add ${formatFiat(need, currency)} to send this.`;
    }
    const shortRaw = (BigInt(parsed.raw) - spendableRaw).toString();
    return `You have ${formatUnits(spendableRaw.toString(), asset.decimals)} ${asset.symbol}. Add ${formatUnits(shortRaw, asset.decimals)} ${asset.symbol} to send this.`;
  })();

  const validationError = parsed.error ?? insufficientCopy;
  const canReview =
    parsed.raw != null && parsed.raw !== "0" && parsed.error == null && !insufficient;

  const onChangeEntry = (value: string) => {
    if (!/^\d*\.?\d*$/.test(value)) return;
    // Typing over a MAX amount makes it an exact amount again — the submit-time
    // clamp must never touch a number the user chose by hand.
    if (maxSend) onMaxSend(false);
    onEntry(value);
  };

  const applyMax = () => {
    if (entryMode === "fiat" && rate != null) {
      // Floor to cents so the converted token amount can never exceed the balance.
      onEntry((Math.floor(spendableUnits * rate * 100) / 100).toFixed(2));
    } else {
      onEntry(rawToInput(spendableRaw.toString(), asset.decimals));
    }
    onMaxSend(true);
    inputRef.current?.focus();
  };

  const toggleMode = () => {
    if (entryMode === "fiat") {
      onEntry(parsed.raw != null ? rawToInput(parsed.raw, asset.decimals) : "");
      onEntryMode("token");
    } else {
      onEntry(
        parsed.raw != null && rate != null
          ? (rawToUnitsNumber(parsed.raw, asset.decimals) * rate).toFixed(2)
          : "",
      );
      onEntryMode("fiat");
    }
    inputRef.current?.focus();
  };

  // A quote that already knows the send can't succeed — show the dead-end here,
  // not three steps later on Review.
  const blocker = quote.status === "ready" ? quote.data.blocker : undefined;

  const converted =
    entryMode === "fiat"
      ? `${parsed.raw != null ? formatUnits(parsed.raw, asset.decimals) : "0"} ${asset.symbol}`
      : (formatFiat(
          parsed.raw != null && rate != null
            ? rawToUnitsNumber(parsed.raw, asset.decimals) * rate
            : 0,
          currency,
        ) ?? "");

  const amountTone = validationError ? "text-danger" : "text-value";

  return (
    <>
      <StepBody>
        <p className="text-caption text-content-muted text-center m-0">
          To {recipientDisplay(resolution)} · {chainName(chain)}
        </p>

        <div className="flex flex-col items-center gap-3 pt-10">
          <div className={cx("flex items-baseline justify-center max-w-full", amountTone)}>
            {entryMode === "fiat" && (
              <span aria-hidden="true" className="text-mono-display">
                $
              </span>
            )}
            <input
              ref={inputRef}
              inputMode="decimal"
              autoComplete="off"
              autoFocus
              placeholder="0"
              value={entry}
              onChange={(e) => onChangeEntry(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && canReview) onReview();
              }}
              aria-label={entryMode === "fiat" ? `Amount in ${currency}` : `Amount in ${asset.symbol}`}
              aria-invalid={validationError ? true : undefined}
              aria-describedby={validationError ? errorId : undefined}
              style={{ width: `${Math.max(entry.length, 1)}ch` }}
              className={cx(
                "min-w-0 max-w-full bg-transparent border-0 outline-none text-mono-display placeholder:text-content-faint",
                amountTone,
              )}
            />
            {entryMode === "token" && (
              <span className="text-mono-display ml-2 shrink-0">{asset.symbol}</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {rate != null && (
              <button
                type="button"
                onClick={toggleMode}
                className="text-mono-caption text-content-muted hover:text-accent transition-colors duration-(--motion-fast) ease-standard"
              >
                ≈ {converted} · switch
              </button>
            )}
            <button
              type="button"
              onClick={applyMax}
              disabled={native && quote.status === "loading"}
              className="rounded-full border border-border-strong bg-surface-raised px-2.5 py-1 text-micro text-content hover:bg-surface-hover active:bg-surface-pressed disabled:opacity-45 transition-colors duration-(--motion-fast) ease-standard"
            >
              MAX
            </button>
          </div>

          {validationError && (
            <p id={errorId} role="alert" className="text-caption text-danger text-center m-0">
              {validationError}
            </p>
          )}
        </div>

        {blocker && (
          <Banner variant="danger" title="This send can’t go through" className="mt-4">
            {blocker}
          </Banner>
        )}
      </StepBody>

      <div className="shrink-0 px-4 py-2">
        <FeeRow
          quote={quote}
          chain={chain}
          currency={currency}
          onRetry={() => setAttempt((n) => n + 1)}
        />
      </div>

      <StepFooter>
        <Button full size="lg" disabled={!canReview} onClick={onReview}>
          Review
        </Button>
      </StepFooter>
    </>
  );
}
