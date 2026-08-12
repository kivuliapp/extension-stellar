/**
 * Send — chain-neutral flow per the Figma send frames: recipient → "Choose what
 * to send" sheet (the token sets the network) → USD-first amount → quiet review →
 * sending / sent / couldn't-send. All flow state lives here in one object so
 * stepping back never loses progress and stories can deep-link via `initial`.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { navigate } from "../../app/router";
import { errorDetail } from "../../lib/errors";
import { useServices, useSession } from "../../state/provider";
import type { AssetBalance } from "../../services/types";
import {
  buildSpendables,
  errorMessage,
  impliedRate,
  INITIAL_FLOW,
  loadError,
  parseEntry,
  type Load,
  type SendFlowState,
  type SpendableAsset,
} from "./flow";
import { fiatVisible } from "../home/lib";
import { FlowHeader } from "./parts";
import { RecipientStep } from "./RecipientStep";
import { AssetSheet } from "./AssetSheet";
import { AmountStep } from "./AmountStep";
import { ReviewStep } from "./ReviewStep";
import { FailedView, SendingView, SentView } from "./ResultStep";

export function Send({ initial }: { initial?: Partial<SendFlowState> }) {
  const service = useServices();
  const accounts = useSession((s) => s.accounts);
  const accountsLoaded = useSession((s) => s.accountsLoaded);
  const settings = useSession((s) => s.settings);
  const networks = useSession((s) => s.networks);
  const activeNetworkId = useSession((s) => s.activeNetworkId);

  const [flow, setFlow] = useState<SendFlowState>(() => ({ ...INITIAL_FLOW, ...initial }));
  const patch = useCallback(
    (p: Partial<SendFlowState>) => setFlow((f) => ({ ...f, ...p })),
    [],
  );

  // --- spendable assets across every wallet (one identity on the surface) --------------
  // Stale-while-revalidate: refreshes keep the last good data (only the very first
  // load shows the skeleton), and the reload is keyed on the stable account-id set —
  // session refreshes rebuild the accounts array every "changed" event, and swapping
  // to a loading state mid-flow would blank the amount step and flash the review
  // step's incomplete banner.
  const [spendables, setSpendables] = useState<Load<SpendableAsset[]>>({ status: "loading" });
  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;
  const accountsKey = accounts.map((a) => a.id).join(",");
  const loadSpendables = useCallback(async () => {
    const current = accountsRef.current;
    setSpendables((s) => (s.status === "ready" ? s : { status: "loading" }));
    try {
      // One bulk call: the background hydrates every source itself, so a
      // thousand-source wallet no longer pays ~3 round trips per source here.
      const balances = await service.getSpendableBalances();
      setSpendables({ status: "ready", data: buildSpendables(current, balances) });
    } catch (err) {
      // A failed revalidation keeps the stale-but-usable list.
      setSpendables((s) => (s.status === "ready" ? s : loadError(err)));
    }
  }, [service]);
  useEffect(() => {
    if (accountsLoaded) void loadSpendables();
    // accountsKey is the cache key: reload when the account SET changes, not the array reference.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountsLoaded, loadSpendables, accountsKey]);

  const selected =
    spendables.status === "ready"
      ? (spendables.data.find(
          (s) => s.account.id === flow.accountId && s.asset.assetId === flow.assetId,
        ) ?? null)
      : null;
  const asset = selected?.asset ?? null;
  const showFiat = fiatVisible(settings, networks.find((n) => n.id === activeNetworkId));
  const currency = settings?.currency ?? "USD";
  const rate = showFiat && asset ? impliedRate(asset) : null;
  const amountRaw = useMemo(
    () => (asset ? parseEntry(flow.entry, flow.entryMode, rate, asset.decimals).raw : null),
    [asset, flow.entry, flow.entryMode, rate],
  );

  // A recipient turning valid opens the asset sheet — transitions only, so stories
  // that deep-link into an already-valid state land on the recipient screen itself.
  const valid = flow.resolution?.status === "valid";
  const prevValid = useRef(valid);
  useEffect(() => {
    if (valid && !prevValid.current && flow.stage === "recipient") patch({ assetOpen: true });
    prevValid.current = valid;
  }, [valid, flow.stage, patch]);

  // Move focus on stage transitions so the new context is announced. Stages with
  // an initial field (recipient, amount) focus that field — focusing the container
  // would steal the input's autoFocus and swallow the first keystrokes; the rest
  // focus the container itself.
  const stageRef = useRef<HTMLDivElement>(null);
  const prevStage = useRef(flow.stage);
  useEffect(() => {
    if (prevStage.current === flow.stage) return;
    prevStage.current = flow.stage;
    const container = stageRef.current;
    if (!container) return;
    if (flow.stage === "recipient" || flow.stage === "amount") {
      (container.querySelector("input") ?? container).focus();
    } else {
      container.focus();
    }
  }, [flow.stage]);

  // Snapshot what we sent: a full-balance send drops its asset row on the post-send
  // refresh, and the Sent screen must still echo the amount.
  const sentSnapshot = useRef<{ asset: AssetBalance; amountRaw: string; rate: number | null } | null>(
    null,
  );

  const confirm = async () => {
    if (!selected || !amountRaw || !flow.resolution?.resolved) return;
    sentSnapshot.current = { asset: selected.asset, amountRaw, rate };
    patch({ stage: "sending", outcome: null });
    try {
      const res = await service.submitSend(
        {
          accountId: selected.account.id,
          assetId: selected.asset.assetId,
          amount: amountRaw,
          recipient: flow.resolution.resolved,
          recipientKind: flow.resolution.kind ?? "address",
          max: flow.maxSend || undefined,
        },
        "normal",
      );
      // A MAX send may broadcast slightly less than reviewed (the submit-time
      // clamp); the Sent screen echoes what actually moved.
      if (res.amount && sentSnapshot.current)
        sentSnapshot.current = { ...sentSnapshot.current, amountRaw: res.amount };
      patch({ stage: "done", outcome: { ok: true, txHash: res.txHash, chain: res.chain } });
    } catch (err) {
      patch({
        stage: "failed",
        outcome: { ok: false, message: errorMessage(err), detail: errorDetail(err) },
      });
    }
  };

  return (
    <div className="h-full flex flex-col">
      {flow.stage === "recipient" && (
        <FlowHeader title="Send" align="left" onClose={() => navigate("/home")} />
      )}
      {flow.stage === "amount" && (
        <FlowHeader
          title={asset ? `Send ${asset.symbol}` : "Send"}
          onBack={() => patch({ stage: "recipient", assetOpen: false })}
        />
      )}
      {flow.stage === "review" && (
        <FlowHeader title="Review" onBack={() => patch({ stage: "amount" })} />
      )}

      <div ref={stageRef} tabIndex={-1} className="flex-1 min-h-0 flex flex-col outline-none">
        {flow.stage === "recipient" && (
          <>
            <RecipientStep
              input={flow.recipientInput}
              resolution={flow.resolution}
              onInput={(recipientInput) => patch({ recipientInput, resolution: null })}
              onResolved={(resolution) => patch({ resolution })}
              onOpenAssets={() => patch({ assetOpen: true })}
            />
            <AssetSheet
              open={flow.assetOpen}
              onClose={() => patch({ assetOpen: false })}
              spendables={spendables}
              onRetry={() => void loadSpendables()}
              resolution={flow.resolution}
              currency={currency}
              onPick={(choice) =>
                patch({
                  stage: "amount",
                  assetOpen: false,
                  accountId: choice.account.id,
                  assetId: choice.asset.assetId,
                  entry: "",
                  entryMode: "fiat",
                  maxSend: false,
                })
              }
            />
          </>
        )}

        {flow.stage === "amount" && (
          <AmountStep
            spendables={spendables}
            onRetrySpendables={() => void loadSpendables()}
            selected={selected}
            resolution={flow.resolution}
            entry={flow.entry}
            entryMode={flow.entryMode}
            onEntry={(entry) => patch({ entry })}
            onEntryMode={(entryMode) => patch({ entryMode })}
            maxSend={flow.maxSend}
            onMaxSend={(maxSend) => patch({ maxSend })}
            rate={rate}
            currency={currency}
            onReview={() => patch({ stage: "review" })}
          />
        )}

        {flow.stage === "review" && (
          <ReviewStep
            selected={selected}
            resolution={flow.resolution}
            amountRaw={amountRaw}
            maxSend={flow.maxSend}
            rate={rate}
            currency={currency}
            onSend={() => void confirm()}
          />
        )}

        {flow.stage === "sending" && <SendingView />}

        {flow.stage === "done" && (
          <SentView
            chain={flow.outcome?.chain ?? selected?.account.chain ?? "stellar"}
            txHash={flow.outcome?.ok ? flow.outcome.txHash : undefined}
            resolution={flow.resolution}
            asset={sentSnapshot.current?.asset ?? asset}
            amountRaw={sentSnapshot.current?.amountRaw ?? amountRaw}
            rate={sentSnapshot.current ? sentSnapshot.current.rate : rate}
            currency={currency}
            onDone={() => navigate("/home")}
          />
        )}

        {flow.stage === "failed" && (
          <FailedView
            message={flow.outcome?.message ?? "The payment didn’t go through."}
            detail={flow.outcome?.detail}
            onRetry={() => patch({ stage: "review", outcome: null })}
          />
        )}
      </div>
    </div>
  );
}
