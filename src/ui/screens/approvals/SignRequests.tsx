/**
 * Signature approvals (DAPP-03): sign_message renders the decoded text behind a
 * domain / action / wallet / nonce panel; sign_auth_entry summarizes the Soroban
 * authorization (contract, function, how many invocations one signature covers)
 * and warns hard when the entry could not be decoded.
 */

import { useMemo } from "react";
import { Banner, Card } from "../../components";
import { hostFromOrigin, truncateMiddle } from "../../lib/format";
import { useSession } from "../../state/provider";
import { ActionBar, MonoBlock, RequestLayout, Reveal, type RequestScreenProps } from "./shared";

function DecodeRows({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <Card className="px-3 py-1">
      <dl className="m-0 flex flex-col">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-3 py-2">
            <dt className="m-0 shrink-0 text-body-sm text-content-muted">{row.label}</dt>
            <dd translate="no" className="m-0 min-w-0 text-right text-mono-body text-content break-all">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** Best-effort intent read of a plain-text message (login prompts, SEP-10-ish). */
function actionFromMessage(message: string): string {
  return /sign in|log ?in|welcome/i.test(message) ? "Log in" : "Sign message";
}

function nonceFromMessage(message: string): string | null {
  const match = /nonce[:\s]+([A-Za-z0-9]+)/i.exec(message);
  return match ? match[1] : null;
}

/** The per-origin wallet is the signer; the sign payload carries no address yet. */
function useSiteWalletAddress(origin: string): string | null {
  const accounts = useSession((s) => s.accounts);
  return useMemo(
    () => accounts.find((a) => a.origin === origin)?.address ?? null,
    [accounts, origin],
  );
}

const SIGN_REASSURANCE = "Signing proves you own this wallet. It can’t move money.";

export function SignMessageRequest({ approval, pending, onResolve }: RequestScreenProps) {
  const walletAddress = useSiteWalletAddress(approval.origin);
  if (approval.request.type !== "sign_message") return null;
  const { message, decoded } = approval.request;

  const nonce = nonceFromMessage(decoded);
  const rows = [
    { label: "domain", value: hostFromOrigin(approval.origin) },
    { label: "action", value: actionFromMessage(decoded) },
    {
      label: "wallet",
      value: walletAddress ? truncateMiddle(walletAddress, 6, 4) : "This site’s wallet",
    },
    ...(nonce ? [{ label: "nonce", value: nonce }] : []),
  ];

  return (
    <RequestLayout
      origin={approval.origin}
      barLayout="row"
      heading="Sign this message?"
      bar={
        <ActionBar
          primaryLabel="Sign"
          pending={pending}
          onReject={() => onResolve(false)}
          onApprove={() => onResolve(true)}
        />
      }
    >
      <DecodeRows rows={rows} />
      <p className="text-body-sm text-content-muted m-0">{SIGN_REASSURANCE}</p>
      <Reveal label="View full message">
        <MonoBlock>{decoded}</MonoBlock>
      </Reveal>
      <Reveal label="View raw data">
        <MonoBlock>{message}</MonoBlock>
      </Reveal>
    </RequestLayout>
  );
}

/**
 * Soroban authorization entry (sign_auth_entry). Unlike a plain message this
 * signature AUTHORIZES contract actions — the copy must say so, and an entry
 * the background could not summarize gets a hard warning instead of a calm
 * decode panel.
 */
export function AuthEntryRequest({ approval, pending, onResolve }: RequestScreenProps) {
  const walletAddress = useSiteWalletAddress(approval.origin);
  if (approval.request.type !== "sign_auth_entry") return null;
  const { entryXdr, summary } = approval.request;
  const undecodable = summary.undecodable === true;

  const rows = [
    { label: "domain", value: hostFromOrigin(approval.origin) },
    ...(summary.contractId
      ? [{ label: "contract", value: truncateMiddle(summary.contractId, 6, 4) }]
      : []),
    ...(summary.functionName ? [{ label: "function", value: summary.functionName }] : []),
    {
      label: "wallet",
      value: walletAddress ? truncateMiddle(walletAddress, 6, 4) : "This site’s wallet",
    },
    ...(summary.invocationCount > 0
      ? [
          {
            label: "authorizes",
            value:
              summary.invocationCount === 1
                ? "1 contract call"
                : `${summary.invocationCount} contract calls`,
          },
        ]
      : []),
  ];

  return (
    <RequestLayout
      origin={approval.origin}
      barLayout="row"
      heading="Authorize this contract call?"
      bar={
        <ActionBar
          primaryLabel={undecodable ? "Sign anyway" : "Sign"}
          primaryVariant={undecodable ? "danger-solid" : "primary"}
          pending={pending}
          onReject={() => onResolve(false)}
          onApprove={() => onResolve(true)}
        />
      }
    >
      {undecodable ? (
        <Banner variant="danger" title="Kivuli can't read this authorization">
          The entry couldn't be decoded, so there is no preview of what this signature lets the
          contract do. Sign only if you trust this site completely.
        </Banner>
      ) : (
        <>
          <DecodeRows rows={rows} />
          <Banner variant="info" title="This signature authorizes actions">
            Unlike a plain message, an authorization lets this contract act for your wallet: it
            can move money the call touches. Sign only what you understand.
          </Banner>
        </>
      )}
      <Reveal label="View raw data">
        <MonoBlock>{entryXdr}</MonoBlock>
      </Reveal>
    </RequestLayout>
  );
}
