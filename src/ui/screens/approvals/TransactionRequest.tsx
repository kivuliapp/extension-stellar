/**
 * sign_transaction approval (DAPP-02) — outcome-first. The background decodes
 * the XDR into per-operation summaries (decode.ts) and this screen renders them
 * as rows: the user approves what the transaction DOES, never bytes. Faces:
 *  - decoded ops      → operation rows + fee/memo/source, dangerous ops in red
 *  - undecodable XDR  → "cannot decode" warning + raw XDR, approve is an "anyway"
 * Escalating friction (banners + explicit override) for wrong-source /
 * can't-afford requests survives from the security review of the EVM screen.
 */

import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Badge, Banner, Card, Checkbox } from "../../components";
import { cx } from "../../lib/cx";
import { formatFeeXlm, hostFromOrigin, truncateMiddle } from "../../lib/format";
import type { OperationSummary } from "../../services/types";
import {
  ActionBar,
  MonoBlock,
  RequestLayout,
  Reveal,
  siteNameFromOrigin,
  type RequestScreenProps,
} from "./shared";

/**
 * The transaction fee in XLM, from the decoded envelope. No fiat: no price
 * source exists in this build, and a synthetic rate dressed up as a price is
 * exactly the kind of lie a transaction prompt cannot afford. Junk reads as no
 * quote, and the value never touches Number: bigint fixed-point only.
 */
function FeeRow({ feeStroops }: { feeStroops?: string }) {
  const xlm = formatFeeXlm(feeStroops);
  if (!xlm) return null;
  return (
    <div className="flex items-center gap-2">
      <span className="text-body text-content">Fee</span>
      <Badge variant="warning">Network · ~5s</Badge>
      <span translate="no" className="ml-auto text-mono-body text-warning">
        {xlm.startsWith("<") ? `${xlm} XLM` : `~${xlm} XLM`}
      </span>
    </div>
  );
}

/** One decoded operation. Dangerous ones render as a warning, not a neutral row. */
function OperationRow({ op }: { op: OperationSummary }) {
  return (
    <div className="flex items-start gap-2.5 py-1.5">
      {op.dangerous ? (
        <TriangleAlert size={15} aria-hidden="true" className="text-danger mt-0.5 shrink-0" />
      ) : (
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent mt-1.5 shrink-0" />
      )}
      <span className={cx("text-body", op.dangerous ? "text-danger" : "text-content")}>
        {op.label}
      </span>
    </div>
  );
}

export function TransactionRequest({ approval, pending, onResolve }: RequestScreenProps) {
  const [override, setOverride] = useState(false);

  const request = approval.request;
  if (request.type !== "sign_transaction") return null;
  const { insight } = request;
  const host = hostFromOrigin(approval.origin);
  const site = siteNameFromOrigin(approval.origin);

  const mismatch = insight.sourceMismatch === true;
  const insufficient = insight.insufficientFunds === true;
  const dangerousOps = insight.operations.filter((op) => op.dangerous === true);
  const overrideNeeded = mismatch || insufficient;

  const safety = (
    <>
      {mismatch && (
        <Banner variant="danger" title="This is not the wallet this site connected as">
          {host} wants a signature for{" "}
          <span translate="no">{truncateMiddle(insight.sourceAccount, 6, 4)}</span>, an account it
          was never granted. A legitimate site only asks the wallet it is connected to.
        </Banner>
      )}
      {insufficient && (
        <Banner variant="danger" title="This account can't pay for it">
          It holds <span translate="no">{formatFeeXlm(insight.balance) ?? "0"} XLM</span> and this
          transaction needs about{" "}
          <span translate="no">{formatFeeXlm(insight.required) ?? "0"} XLM</span> including the
          fee. Add XLM to this account first.
        </Banner>
      )}
      {dangerousOps.length > 0 && (
        <Banner variant="danger" title="This can take over or drain the account">
          {dangerousOps.length === 1
            ? "One of its operations"
            : `${dangerousOps.length} of its operations`}{" "}
          can change who controls this account or move everything it holds. Approve only if this
          is exactly what you meant to do.
        </Banner>
      )}
      {overrideNeeded && (
        <Checkbox
          checked={override}
          onChange={setOverride}
          label={
            mismatch
              ? "Approve anyway: I understand this signs for an account this site was never granted"
              : "Approve anyway: I understand this account likely can't pay for it"
          }
        />
      )}
    </>
  );

  // --- undecodable-XDR face --------------------------------------------------------------
  // The envelope did not parse, so there are no rows to show. This must never
  // present as an empty, harmless-looking transaction: the warning is the face.
  if (insight.undecodable) {
    return (
      <RequestLayout
        origin={approval.origin}
        heading="Approve this transaction?"
        bar={
          <ActionBar
            primaryLabel="Approve anyway"
            primaryVariant="danger-solid"
            pending={pending}
            primaryDisabled={overrideNeeded && !override}
            onReject={() => onResolve(false)}
            onApprove={() => onResolve(true)}
          />
        }
      >
        {safety}
        <Banner variant="warning" title="Kivuli can't read this one">
          The transaction couldn't be decoded, so there is no preview of what it does. Approve
          only if you trust this site completely.
        </Banner>
        <div
          translate="no"
          className="text-mono-body text-content-muted bg-surface-raised border border-border-subtle rounded-md px-3 py-2.5 whitespace-nowrap overflow-hidden"
        >
          {truncateMiddle(request.xdr, 27, 8)}
        </div>
        <Reveal label="View raw XDR">
          <MonoBlock>{request.xdr}</MonoBlock>
        </Reveal>
      </RequestLayout>
    );
  }

  // --- decoded face ------------------------------------------------------------------------
  const heading =
    dangerousOps.length > 0 ? `Review this request from ${site}` : `Approve this transaction?`;

  return (
    <RequestLayout
      origin={approval.origin}
      heading={heading}
      bar={
        <ActionBar
          primaryLabel="Approve"
          primaryVariant={mismatch || dangerousOps.length > 0 ? "danger-solid" : "primary"}
          primaryDisabled={overrideNeeded && !override}
          pending={pending}
          onReject={() => onResolve(false)}
          onApprove={() => onResolve(true)}
        />
      }
    >
      {safety}

      <Card className="p-3">
        <p className="text-micro uppercase text-content-muted m-0 mb-1">
          What this transaction does
        </p>
        {insight.operations.map((op, i) => (
          <OperationRow key={`${op.kind}-${i}`} op={op} />
        ))}
      </Card>

      <Card className="px-3 py-1">
        <dl className="m-0 flex flex-col">
          <div className="flex items-center justify-between gap-3 py-2">
            <dt className="m-0 shrink-0 text-body-sm text-content-muted">From account</dt>
            <dd translate="no" className="m-0 min-w-0 text-right text-mono-body text-content break-all">
              {truncateMiddle(insight.sourceAccount, 6, 4)}
            </dd>
          </div>
          {insight.memo && (
            <div className="flex items-center justify-between gap-3 py-2">
              <dt className="m-0 shrink-0 text-body-sm text-content-muted">Memo</dt>
              {/* Verbatim: memos ride the chain in public and the user should
                  see exactly what this one will say. */}
              <dd translate="no" className="m-0 min-w-0 text-right text-mono-body text-content break-all">
                {insight.memo}
              </dd>
            </div>
          )}
        </dl>
      </Card>

      <FeeRow feeStroops={insight.fee} />

      <Reveal label="View raw XDR">
        <MonoBlock>{request.xdr}</MonoBlock>
      </Reveal>
    </RequestLayout>
  );
}
