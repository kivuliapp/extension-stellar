/**
 * Connect approval (DAPP-01) — the Kivuli differentiator. Connecting never
 * exposes an existing portfolio: it always provisions (or reuses) the wallet
 * that exists only for this origin, so cross-site linkage is structurally
 * impossible. No account picker, by design.
 */

import { useMemo, useState } from "react";
import { Check } from "lucide-react";
import { Avatar } from "../../components";
import { hostFromOrigin, truncateMiddle } from "../../lib/format";
import { useSession } from "../../state/provider";
import { ActionBar, RequestLayout, type RequestScreenProps } from "./shared";

const PERMISSIONS = [
  "See only this site’s wallet, never your other money",
  "Ask you to approve transactions",
  "Never move money without your approval",
];

export function ConnectRequest({ approval, pending, onResolve }: RequestScreenProps) {
  const host = hostFromOrigin(approval.origin);
  const accounts = useSession((s) => s.accounts);
  const capabilities = useSession((s) => s.capabilities);
  // The one-time option only appears when the backend can actually honor it —
  // never offer a choice that would silently degrade (consent-downgrade bug class).
  const ephemeralOk = capabilities?.ephemeralWallets === true;

  const existing = useMemo(
    () => accounts.find((a) => a.origin === approval.origin) ?? null,
    [accounts, approval.origin],
  );

  const [oneTime, setOneTime] = useState(false);
  const usingExisting = !oneTime && existing !== null;

  // The background derives the per-origin wallet before raising this prompt and
  // sends it along, so what is shown here IS what the site gets. (A one-time
  // wallet would be a different address, but ephemeralWallets is off in every
  // build that can reach this screen — the toggle is capability-gated above.)
  const address = usingExisting
    ? existing.address
    : approval.request.type === "connect"
      ? approval.request.address
      : "";
  // The ACTIVE network's name, sent by the background with the prompt: what
  // this site will see when it connects. Older fixtures without it fall back
  // to the chain word.
  const networkName =
    approval.request.type === "connect" ? approval.request.networkName : undefined;
  const chainLabel = networkName ?? "Stellar";

  const explainer = oneTime
    ? `A one-time wallet for this visit to ${host}, set aside when the session ends.`
    : usingExisting
      ? `The wallet Kivuli made for ${host}, reused each time you connect.`
      : `A fresh wallet, created just for ${host} when you connect.`;

  return (
    <RequestLayout
      origin={approval.origin}
      heading="Connect to this site?"
      bar={
        <ActionBar
          primaryLabel="Connect"
          pending={pending}
          onReject={() => onResolve(false)}
          onApprove={() =>
            onResolve(
              true,
              usingExisting
                ? { accountId: existing.id }
                : { mode: oneTime ? "ephemeral" : "persistent" },
            )
          }
        />
      }
    >
      <div>
        <p className="text-body-sm text-content-muted m-0 mb-2.5">It will be able to:</p>
        <ul className="list-none m-0 p-0 flex flex-col gap-2.5">
          {PERMISSIONS.map((line) => (
            <li key={line} className="flex items-start gap-2.5">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent mt-1.5 shrink-0" />
              <span className="text-body text-content">{line}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded-lg border border-accent-border bg-surface-raised p-3 flex items-center gap-3">
        <Avatar address={address} size={40} />
        <div className="flex-1 min-w-0">
          <p className="text-body-strong text-content m-0 truncate">
            {oneTime ? "One-time wallet" : "This site’s wallet"}
          </p>
          <p translate="no" className="text-mono-body text-content-muted m-0">
            {truncateMiddle(address, 6, 4)}
          </p>
        </div>
        <div className="flex flex-col items-end gap-0.5 shrink-0">
          <span className="text-caption text-content">{chainLabel}</span>
          <Check size={16} aria-hidden="true" className="text-accent" />
        </div>
      </div>

      <p className="text-body-sm text-content-muted m-0">{explainer}</p>

      {ephemeralOk && (
        <button
          type="button"
          onClick={() => setOneTime((v) => !v)}
          className="self-start text-body-sm text-content-faint hover:text-content underline-offset-2 hover:underline transition-colors duration-(--motion-fast) ease-standard"
        >
          {oneTime ? "Use this site’s wallet instead" : "Use a one-time wallet instead"}
        </button>
      )}
    </RequestLayout>
  );
}
