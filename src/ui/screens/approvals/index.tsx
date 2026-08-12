/**
 * ApprovalScreen — the dApp-facing trust surface rendered in a dedicated window.
 * Loads the pending approval by id, dispatches to the request-type component,
 * and owns the resolve lifecycle (loading → prompt → resolved / closed).
 * Flagged origins hit the phishing interstitial (DAPP-07) before any prompt.
 */

import { useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { Banner, Button, EmptyState, Skeleton } from "../../components";
import { navigate } from "../../app/router";
import { hostFromOrigin, isSuspiciousOrigin } from "../../lib/format";
import { ServiceError, type PendingApproval } from "../../services/types";
import { useServices, useSession } from "../../state/provider";
import { errorMessage } from "../../lib/errors";
import { ConnectRequest } from "./ConnectRequest";
import { PhishingWarning } from "./PhishingWarning";
import { AuthEntryRequest, SignMessageRequest } from "./SignRequests";
import { TransactionRequest } from "./TransactionRequest";
import type { Pending, ResolveOpts } from "./shared";

export { ConnectRequest } from "./ConnectRequest";
export { PhishingWarning } from "./PhishingWarning";
export { AuthEntryRequest, SignMessageRequest } from "./SignRequests";
export { TransactionRequest } from "./TransactionRequest";

/** In the real build the window closes itself; dev/tab contexts fall back home. */
function closeWindow() {
  window.close();
  navigate("/", { replace: true });
}

function ApprovalSkeleton() {
  return (
    <div className="flex-1 min-h-0 flex flex-col" role="status" aria-label="Loading request">
      <div className="shrink-0 flex items-center gap-3 px-4 py-3 bg-surface-sunken border-b border-border-subtle">
        <Skeleton circle className="h-7 w-7" />
        <div className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-3 w-20" />
        </div>
      </div>
      <div className="flex-1 px-4 pt-4 flex flex-col gap-4">
        <Skeleton className="h-7 w-52" />
        <Skeleton className="h-20 w-full rounded-lg" />
        <Skeleton className="h-24 w-full rounded-lg" />
      </div>
      <div className="shrink-0 border-t border-border-subtle px-4 py-3 flex gap-3">
        <Skeleton className="h-12 flex-1 rounded-full!" />
        <Skeleton className="h-12 flex-1 rounded-full!" />
      </div>
    </div>
  );
}

/** DAPP-08 — the request is gone (expired, or the site withdrew it). */
function RequestClosedPanel() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 px-8">
      <h1 className="text-heading-lg text-content m-0">This request expired</h1>
      <p className="text-body-sm text-content-muted m-0">
        Nothing was signed and nothing left your wallet. Head back to the site and try again.
      </p>
      <Button variant="secondary" className="rounded-full! px-6 mt-2" onClick={closeWindow}>
        Close
      </Button>
    </div>
  );
}

function ResolvedPanel({
  outcome,
  approval,
}: {
  outcome: "approved" | "rejected";
  approval: PendingApproval;
}) {
  const host = hostFromOrigin(approval.origin);
  const approved = outcome === "approved";
  const isConnect = approval.request.type === "connect";
  return (
    <div className="flex-1 flex items-center justify-center" role="status">
      <EmptyState
        icon={
          approved ? (
            <CheckCircle2 size={22} aria-hidden="true" />
          ) : (
            <XCircle size={22} aria-hidden="true" />
          )
        }
        title={approved ? (isConnect ? "Wallet connected" : "Request approved") : "Request rejected"}
        body={
          approved
            ? isConnect
              ? `${host} now sees this wallet, and nothing else. You can close this window.`
              : `${host} has been notified. You can close this window.`
            : `Nothing was signed or shared with ${host}. You can close this window.`
        }
        action={
          <Button variant="secondary" className="rounded-full! px-6" onClick={closeWindow}>
            Close
          </Button>
        }
      />
    </div>
  );
}

export function ApprovalScreen({ id }: { id: string }) {
  const service = useServices();
  const pushToast = useSession((s) => s.pushToast);
  const sessionApprovals = useSession((s) => s.approvals);

  const [fetched, setFetched] = useState<PendingApproval[] | null>(null);
  const [fetchError, setFetchError] = useState<{ message: string; offline: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<Pending>(null);
  const [outcome, setOutcome] = useState<"approved" | "rejected" | null>(null);
  const [snapshot, setSnapshot] = useState<PendingApproval | null>(null);
  const [expired, setExpired] = useState(false);
  /** Flagged origin: the user clicked through the interstitial anyway. */
  const [riskAccepted, setRiskAccepted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = (silent: boolean) => {
      if (!silent) {
        setFetched(null);
        setFetchError(null);
      }
      service
        .listApprovals()
        .then((list) => {
          if (!cancelled) setFetched(list);
        })
        .catch((err: unknown) => {
          // A failed silent refresh keeps the last good snapshot on screen.
          if (cancelled || silent) return;
          setFetchError({
            message: errorMessage(err),
            offline: err instanceof ServiceError && err.code === "offline",
          });
        });
    };
    load(false);
    // A request the site withdrew — or that was resolved in another window —
    // must not linger as an approvable prompt: refetch on every service change
    // so a vanished id falls through to the expired panel (DAPP-08). An
    // in-flight resolve is safe: `snapshot` keeps that approval rendered.
    const off = service.on("changed", () => load(true));
    return () => {
      cancelled = true;
      off();
    };
  }, [service, attempt]);

  // Fixture-queued approvals arrive through the session store too — honor both sources.
  const approval =
    snapshot ??
    fetched?.find((a) => a.id === id) ??
    sessionApprovals.find((a) => a.id === id) ??
    null;

  const resolve = async (approve: boolean, opts?: ResolveOpts) => {
    if (!approval || pending || outcome) return;
    setSnapshot(approval);
    setPending(approve ? "approve" : "reject");
    try {
      await service.resolveApproval(id, approve, opts);
      setOutcome(approve ? "approved" : "rejected");
    } catch (err) {
      if (err instanceof ServiceError && err.code === "not-found") {
        setExpired(true);
      } else {
        pushToast(
          "error",
          approve ? "Couldn’t approve the request" : "Couldn’t reject the request",
          errorMessage(err),
        );
      }
    } finally {
      setPending(null);
    }
  };

  let body: ReactNode;
  if (outcome && approval) {
    body = <ResolvedPanel outcome={outcome} approval={approval} />;
  } else if (expired) {
    body = <RequestClosedPanel />;
  } else if (approval) {
    // A flagged origin never reaches a prompt until the user opts through.
    if (isSuspiciousOrigin(approval.origin) && !riskAccepted) {
      body = (
        <PhishingWarning
          origin={approval.origin}
          busy={pending === "reject"}
          onGoBack={() => void resolve(false)}
          onContinue={() => setRiskAccepted(true)}
        />
      );
    } else {
      const props = { approval, pending, onResolve: resolve };
      switch (approval.request.type) {
        case "connect":
          body = <ConnectRequest {...props} />;
          break;
        case "sign_message":
          body = <SignMessageRequest {...props} />;
          break;
        case "sign_auth_entry":
          body = <AuthEntryRequest {...props} />;
          break;
        case "sign_transaction":
          body = <TransactionRequest {...props} />;
          break;
        default:
          body = (
            <div className="flex-1 flex flex-col justify-center gap-3 p-5">
              <Banner variant="warning" title="Kivuli can’t read this request">
                The site sent a request Kivuli doesn’t recognize. Nothing happens unless you
                approve, and this one can’t be approved.
              </Banner>
              <Button
                variant="secondary"
                className="self-center rounded-full! px-6"
                loading={pending === "reject"}
                onClick={() => void resolve(false)}
              >
                Reject request
              </Button>
            </div>
          );
      }
    }
  } else if (fetchError) {
    body = (
      <div className="flex-1 flex flex-col justify-center gap-3 p-5">
        <Banner
          variant="danger"
          title={fetchError.offline ? "You’re offline" : "Couldn’t load this request"}
        >
          {fetchError.message}
        </Banner>
        <Button
          variant="secondary"
          className="self-center rounded-full! px-6"
          onClick={() => setAttempt((a) => a + 1)}
        >
          Try again
        </Button>
      </div>
    );
  } else if (fetched === null) {
    body = <ApprovalSkeleton />;
  } else {
    body = <RequestClosedPanel />;
  }

  return <div className="flex-1 min-h-0 flex flex-col">{body}</div>;
}
