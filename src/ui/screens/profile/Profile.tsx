/**
 * Profile (PROF-01, 628:9512): the @handle identity card — pay-link QR, "Scan to
 * pay" caption, the shareable address line, Share payment link / Manage @handle
 * rows, and Sign out. Manage is an honest stub sheet until handle changes exist.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { goBack } from "../../app/router";
import { UserRound } from "lucide-react";
import {
  AddressText,
  Avatar,
  Banner,
  Button,
  Divider,
  EmptyState,
  ListRow,
  Modal,
  QRCard,
  Skeleton,
  StepHeader,
} from "../../components";
import { useServices, useSession } from "../../state/provider";
import { ServiceError, type Profile as ProfileInfo } from "../../services/types";

// The shared curated-copy helper, under this directory's local name.
import { errorMessage as messageOf } from "../../lib/errors";

/** Directory-local loader (the same small pattern each screen dir carries). */
function useProfile(enabled: boolean) {
  const service = useServices();
  const [state, setState] = useState<{
    data: ProfileInfo | null;
    loading: boolean;
    error: Error | null;
  }>({ data: null, loading: true, error: null });
  const seq = useRef(0);

  const run = useCallback(
    (silent: boolean) => {
      const id = ++seq.current;
      if (!silent) setState((s) => ({ data: s.data, loading: true, error: null }));
      service.getProfile().then(
        (data) => {
          if (seq.current === id) setState({ data, loading: false, error: null });
        },
        (err: unknown) => {
          if (seq.current !== id) return;
          setState((s) =>
            silent && s.data
              ? s // keep last good data when a background refresh fails
              : { data: s.data, loading: false, error: err instanceof Error ? err : new Error(messageOf(err)) },
          );
        },
      );
    },
    [service],
  );

  useEffect(() => {
    // Gated-off build: never fire a call that can only reject — the screen shows
    // its quiet "not in this build" note instead of a futile error/retry loop.
    if (!enabled) {
      seq.current += 1;
      setState({ data: null, loading: false, error: null });
      return;
    }
    run(false);
    const off = service.on("changed", () => run(true));
    return () => {
      seq.current += 1;
      off();
    };
  }, [enabled, run, service]);

  const retry = useCallback(() => run(false), [run]);
  const offline = state.error instanceof ServiceError && state.error.code === "offline";
  return { ...state, offline, retry };
}

export function Profile() {
  const service = useServices();
  const pushToast = useSession((s) => s.pushToast);
  const refresh = useSession((s) => s.refresh);
  const capabilities = useSession((s) => s.capabilities);
  // null capabilities means the fetch failed, not "no identity" — assume enabled.
  const enabled = capabilities?.kivuliLogin !== false;
  const { data: profile, loading, error, offline, retry } = useProfile(enabled);

  const [manageOpen, setManageOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const share = async () => {
    if (!profile) return;
    try {
      await navigator.clipboard.writeText(`https://${profile.payLink}`);
      pushToast("success", "Payment link copied", `Anyone can pay you at ${profile.payLink}.`);
    } catch {
      pushToast("error", "Couldn't copy the link", "Your browser blocked clipboard access.");
    }
  };

  const signOut = async () => {
    setSigningOut(true);
    try {
      await service.signOut();
      // The vault locks behind the session — refresh() hands the shell to Unlock.
      await refresh();
    } catch (err) {
      pushToast("error", "Couldn't sign out", messageOf(err));
      setSigningOut(false);
    }
  };

  return (
    <div className="h-full flex flex-col">
      <StepHeader title="Profile" onBack={() => goBack()} />
      <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-5">
        {!enabled ? (
          // Entry points are capability-hidden, but the route stays reachable
          // (deep link, stale hash) — a quiet note, nothing to retry.
          <EmptyState
            icon={<UserRound size={22} aria-hidden="true" />}
            title="Not in this build yet"
            body="Your Kivuli profile arrives in a later update."
          />
        ) : loading ? (
          <div role="status" aria-label="Loading profile" className="flex flex-col items-center gap-3 pt-4">
            <Skeleton className="h-52 w-52 rounded-lg" />
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-3.5 w-44" />
          </div>
        ) : error || !profile ? (
          <Banner
            variant={offline ? "warning" : "danger"}
            title={offline ? "You're offline" : "Couldn't load your profile"}
            className="mt-2"
            action={
              <Button size="sm" variant="secondary" onClick={retry}>
                Try again
              </Button>
            }
          >
            {error?.message}
          </Banner>
        ) : (
          <>
            <div className="flex flex-col items-center gap-2.5 pt-3 text-center">
              <QRCard
                value={`https://${profile.payLink}`}
                size={168}
                label={`Payment code for @${profile.handle}`}
              />
              <p className="text-caption text-content-muted m-0">Scan to pay @{profile.handle}</p>
              <AddressText value={profile.metaAddress} head={8} tail={7} />
            </div>

            <div className="mt-5">
              <ListRow onPress={() => void share()} title="Share payment link" />
              <Divider />
              <ListRow onPress={() => setManageOpen(true)} title="Manage @handle" />
            </div>

            <Button
              variant="ghost"
              full
              loading={signingOut}
              onClick={() => void signOut()}
              className="mt-3 text-danger"
            >
              Sign out
            </Button>
          </>
        )}
      </div>

      <Modal
        open={manageOpen}
        onClose={() => setManageOpen(false)}
        title="Manage @handle"
        sheet
      >
        {profile && (
          <div className="flex flex-col gap-3">
            <ListRow
              leading={<Avatar address={profile.handle} size={32} />}
              title={`@${profile.handle}`}
              subtitle={profile.kivuliName}
            />
            <p className="text-body-sm text-content-muted m-0">
              Your @handle is how people pay you. It never reveals your balance or history.
              Handle changes are coming soon.
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
