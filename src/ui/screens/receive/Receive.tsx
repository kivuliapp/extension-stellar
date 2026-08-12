/**
 * Receive (RCV-01 / RCV-03) — one surface, three shareable identities:
 *
 *   @handle          → pay link QR ("Scan to pay @maya", pay.kivuli.xyz/maya)
 *   name.kivuli.xyz  → name QR (works from any wallet that understands names)
 *   One-time         → a fresh concrete address for exactly one payment.
 *
 * The one-time view is deliberately minimal: a network notice (which networks
 * this address receives on — today Stellar Testnet), the QR, the address, a
 * copy icon and a refresh icon that mints the next address. Identity views
 * have NO chain toggle and NO amount request — a Kivuli identity is
 * chain-agnostic and open-ended by design. Raw addresses only appear on the
 * one-time view.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, Globe, RefreshCw, ShieldCheck, X } from "lucide-react";
import { AddressText, Banner, Button, IconButton, Skeleton } from "../../components";
import { goBack } from "../../app/router";
import { cx } from "../../lib/cx";
import {
  ServiceError,
  type ChainKey,
  type Profile,
  type ReceiveIdentity,
  type ReceiveIdentityKind,
} from "../../services/types";
import { useServices, useSession } from "../../state/provider";
import { errorMessage } from "../../lib/errors";
import { RECEIVE_POLL_MS, shouldPollReceive } from "./poll";
import { receiveNetworkMessage, receiveNetworksFor, type ReceiveNetwork } from "./networks";

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string; offline: boolean }
  | { status: "ready"; identity: ReceiveIdentity };

export function Receive({
  initialKind = "handle",
  initialChain = "stellar",
}: {
  /** Story/deep-link hook — which identity chip starts selected. */
  initialKind?: ReceiveIdentityKind;
  initialChain?: ChainKey;
}) {
  const service = useServices();
  const pushToast = useSession((s) => s.pushToast);
  const capabilities = useSession((s) => s.capabilities);
  // Kivuli identities (@handle / name / one-time) need the Kivuli account server.
  // Builds without it (capabilities.kivuliLogin false) share the locally derived
  // meta-address instead — never a dead error banner on the primary funnel.
  const kivuliIdentity = capabilities?.kivuliLogin !== false;

  // Without an account server there are no @handle or name identities to pick
  // between, so the only thing this screen shows is the one-time address — and
  // it has to SAY so, or the copy/refresh controls (which key off `kind`) never
  // render and the address is formatted as if it were a name.
  const [kind, setKind] = useState<ReceiveIdentityKind>(
    capabilities?.kivuliLogin === false ? "one-time" : initialKind,
  );
  // One enabled chain: nothing on this screen changes it, so no state.
  const chain: ChainKey = initialChain;
  const [profile, setProfile] = useState<Profile | null>(null);
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [minting, setMinting] = useState(false);

  // Which network the shown address receives on. Read from the service so a
  // wallet switched to a test network is described honestly; until (or if) the
  // read lands, the notice claims the default network — the same fallback the
  // background itself resolves to.
  const [activeNetworkId, setActiveNetworkId] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    service
      .getActiveNetworkId()
      .then((id) => {
        if (!cancelled) setActiveNetworkId(id);
      })
      .catch(() => {
        // Fallback already in place: receiveNetworksFor resolves to the default.
      });
    return () => {
      cancelled = true;
    };
  }, [service]);
  const networks = receiveNetworksFor(chain, activeNetworkId ?? undefined);

  const profileRef = useRef<Profile | null>(null);
  const runRef = useRef(0);

  const load = useCallback(
    async (k: ReceiveIdentityKind, c: ChainKey) => {
      const run = ++runRef.current;
      setState({ status: "loading" });
      try {
        if (!kivuliIdentity) {
          // No Kivuli account surface in this build, so no @handle or name —
          // but the primary thing to show is a plain address regardless. A
          // meta-address cannot be paid by an ordinary wallet, an exchange, or
          // a friend; this one can, and the wallet still finds and can spend
          // what lands on it. The meta-address stays available below for
          // senders whose wallets speak the protocol.
          const identity = await service.getReceiveIdentity("one-time", c);
          if (run !== runRef.current) return;
          setState({ status: "ready", identity });
          return;
        }
        // Profile only powers the caption and chips — its failure must not
        // block the identity view (one-time addresses work without it).
        const [p, identity] = await Promise.allSettled([
          profileRef.current ?? service.getProfile(),
          service.getReceiveIdentity(k, k === "one-time" ? c : undefined),
        ]);
        if (run !== runRef.current) return;
        if (identity.status === "rejected") throw identity.reason;
        if (p.status === "fulfilled") {
          profileRef.current = p.value;
          setProfile(p.value);
        }
        setState({ status: "ready", identity: identity.value });
      } catch (err) {
        if (run !== runRef.current) return;
        setState({
          status: "error",
          message: errorMessage(err),
          offline: err instanceof ServiceError && err.code === "offline",
        });
      }
    },
    [service, kivuliIdentity],
  );

  useEffect(() => {
    void load(kind, chain);
  }, [load, kind, chain]);

  // --- live payment detection ------------------------------------------------------------

  // The address that was paid while this screen was open, or null. Drives the
  // success banner and stops the poll re-announcing the same payment; a fresh
  // address (after the rotation a payment triggers) polls on its own.
  const [paidAddress, setPaidAddress] = useState<string | null>(null);

  useEffect(() => {
    setPaidAddress(null); // a different view is a different conversation
  }, [kind, chain]);

  useEffect(() => {
    const address = state.status === "ready" ? state.identity.address : undefined;
    const gate = {
      ready: state.status === "ready",
      kind,
      chain,
      received: address != null && address === paidAddress,
      address,
    };
    if (!shouldPollReceive(gate) || address == null) return;
    // While the QR is on screen, watch the displayed address so the payment
    // shows up the moment it lands: one targeted balance read per tick, joined
    // in the background if the previous one is still in flight.
    let cancelled = false;
    const timer = setInterval(() => {
      void service
        .checkReceiveAddress(address)
        .then(({ funded }) => {
          if (cancelled || !funded) return;
          setPaidAddress(address);
          // The paid address retires; load() rotates to a fresh one while the
          // banner below confirms the money arrived.
          void load(kind, chain);
        })
        .catch(() => {
          // A missed tick is fine; the next one tries again.
        });
    }, RECEIVE_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [state, kind, chain, paidAddress, service, load]);

  // --- copy ------------------------------------------------------------------------------

  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  const copy = async () => {
    if (state.status !== "ready") return;
    try {
      await navigator.clipboard.writeText(state.identity.display);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      pushToast(
        "error",
        "Couldn't copy",
        "Clipboard access was blocked. Select the text and copy it manually.",
      );
    }
  };

  const mintNewAddress = async () => {
    if (minting) return;
    setMinting(true);
    const run = runRef.current; // discard the mint if the user switches views meanwhile
    try {
      const identity = await service.refreshOneTimeAddress(chain);
      if (run === runRef.current) {
        runRef.current += 1; // …and let a successful mint supersede in-flight loads
        setPaidAddress(null); // a deliberate new address dismisses the old banner
        setState({ status: "ready", identity });
      }
    } catch (err) {
      pushToast(
        "error",
        "Couldn't create a new address",
        errorMessage(err),
      );
    } finally {
      setMinting(false);
    }
  };

  // --- per-view copy ---------------------------------------------------------------------

  // Identity views only; the one-time view says what it needs to through the
  // network notice, so the address stands on its own.
  const caption =
    kivuliIdentity && kind !== "one-time" && profile
      ? `Scan to pay ${kind === "handle" ? `@${profile.handle}` : profile.kivuliName}`
      : "";

  return (
    <div className="h-full flex flex-col">
      <SheetAppBar title="Receive" onClose={() => goBack("/home")} />

      <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-5 pt-3 flex flex-col items-center gap-3">
        {/* Identity picker — fixed order, never a chain toggle on identity views.
            Hidden entirely when this build has no Kivuli identities to pick. */}
        {kivuliIdentity && (
          <div
            role="group"
            aria-label="Payment identity"
            className="w-full flex gap-2 overflow-x-auto shrink-0"
          >
            {profile ? (
              <>
                <Chip active={kind === "handle"} onClick={() => setKind("handle")}>
                  @{profile.handle}
                </Chip>
                <Chip active={kind === "kivuli-name"} onClick={() => setKind("kivuli-name")}>
                  {profile.kivuliName}
                </Chip>
                <Chip active={kind === "one-time"} onClick={() => setKind("one-time")}>
                  One-time
                </Chip>
              </>
            ) : (
              <>
                <Skeleton className="h-9 w-20 rounded-full" />
                <Skeleton className="h-9 w-32 rounded-full" />
                <Skeleton className="h-9 w-24 rounded-full" />
              </>
            )}
          </div>
        )}

        {/* One enabled chain means no chain toggle: the network notice below
            already names where this address lives. */}

        {paidAddress != null && (
          <Banner className="w-full mt-1" variant="success" title="Payment received">
            The money is in your wallet now. Here's a fresh address for your next payment.
          </Banner>
        )}

        {state.status === "loading" && <ReceiveSkeleton />}

        {state.status === "error" && (
          <Banner
            className="w-full mt-2"
            variant={state.offline ? "warning" : "danger"}
            title={state.offline ? "You appear to be offline" : "Couldn't load this"}
            action={
              <Button size="sm" variant="secondary" onClick={() => void load(kind, chain)}>
                Retry
              </Button>
            }
          >
            {state.message}
          </Banner>
        )}

        {state.status === "ready" && (
          <>
            {kind === "one-time" && <NetworkNotice networks={networks} />}

            <KivuliQRCard
              value={state.identity.qrValue}
              label={kind === "one-time" ? "Receive address QR code" : `${caption} QR code`}
              className="mt-1"
            />

            {caption && (
              <p className="text-body-sm text-content-muted text-center m-0">{caption}</p>
            )}

            <AddressText
              value={state.identity.display}
              head={kind === "one-time" ? 8 : 40}
              tail={kind === "one-time" ? 7 : 0}
            />

            <div className="flex justify-center gap-2 mt-1">
              <IconButton
                label={copied ? "Copied" : "Copy address"}
                variant="secondary"
                className="rounded-full"
                onClick={() => void copy()}
              >
                {copied ? (
                  <Check size={18} aria-hidden="true" />
                ) : (
                  <Copy size={18} aria-hidden="true" />
                )}
              </IconButton>
              {kind === "one-time" && (
                <IconButton
                  label="New address"
                  variant="secondary"
                  className="rounded-full"
                  disabled={minting}
                  onClick={() => void mintNewAddress()}
                >
                  <RefreshCw
                    size={18}
                    aria-hidden="true"
                    className={minting ? "animate-spin" : undefined}
                  />
                </IconButton>
              )}
            </div>

            <span aria-live="polite" className="sr-only">
              {copied ? "Copied to clipboard" : ""}
            </span>

            {/* Secondary on purpose. The address above is what a person or an
                exchange can actually pay; the meta-address is for senders whose
                wallet speaks the stealth protocol and mints its own address. */}
            <MetaAddressLink />
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The "works on these networks" line: network mark(s) plus one sentence. Takes
 * a list so more networks slot in without a layout change.
 */
function NetworkNotice({ networks }: { networks: ReceiveNetwork[] }) {
  return (
    <div className="w-full flex items-center justify-center gap-2 mt-1">
      <span className="inline-flex items-center shrink-0" aria-hidden="true">
        {networks.map((n) => (
          <NetworkMark key={n.id} id={n.id} />
        ))}
      </span>
      <p className="text-body-sm text-content-muted m-0">{receiveNetworkMessage(networks)}</p>
    </div>
  );
}

function NetworkMark({ id: _id }: { id: string }) {
  // One network today; a per-network brand mark slots back in here when a
  // second row lands in the built-in table.
  return <Globe size={20} className="text-content-muted" aria-hidden="true" />;
}

/**
 * "Copy your meta-address" — one line, no QR, no explanation until asked.
 * It is the reusable identity, so handing it out is a different act from
 * handing out a one-time address, and only some senders can use it at all.
 */
function MetaAddressLink() {
  const service = useServices();
  const pushToast = useSession((s) => s.pushToast);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const copyMeta = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const meta = await service.getMetaAddress();
      await navigator.clipboard.writeText(meta.metaAddress);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch (err) {
      pushToast(
        "error",
        "Couldn't copy your meta-address",
        errorMessage(err),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2 flex flex-col items-center gap-1">
      <button
        type="button"
        onClick={() => void copyMeta()}
        disabled={busy}
        className={cx(
          "text-body-sm text-accent rounded-xs px-1",
          "transition-colors duration-(--motion-fast) ease-standard hover:text-accent-hover",
          "disabled:opacity-45 disabled:pointer-events-none",
        )}
      >
        {copied ? "Meta-address copied" : "Copy your meta-address"}
      </button>
    </div>
  );
}

// --- local pieces (screen-scoped; candidates for src/ui/components) ----------------------

/** Sheet-style app bar: left title, right close — the Receive/Activity chrome. */
function SheetAppBar({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2 pl-4 pr-2 py-2.5 border-b border-border-subtle shrink-0">
      <h1 className="text-heading text-content m-0 truncate">{title}</h1>
      <IconButton label="Close" size="sm" onClick={onClose}>
        <X size={18} aria-hidden="true" />
      </IconButton>
    </div>
  );
}

/** Pill chip — identity picker + chain toggle. Plain toggle buttons (aria-pressed),
 *  not radios: every chip is a Tab stop and Space/Enter selects, so the keyboard
 *  contract matches what the semantics advertise. */
function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        "inline-flex items-center justify-center h-9 px-3.5 rounded-full text-body-sm whitespace-nowrap shrink-0",
        "transition-colors duration-(--motion-fast) ease-standard",
        active
          ? "bg-accent-soft border border-accent text-accent"
          : "bg-surface-overlay border border-transparent text-content-muted hover:text-content hover:bg-surface-hover",
      )}
    >
      {children}
    </button>
  );
}

/**
 * Branded QR presentation: white card with the dark header bar and a shield mark
 * centered on the code. Always dark-on-light regardless of theme (scanners need
 * contrast) — QRCodeSVG's default black/white keeps hex out of this file; the
 * level "M" error correction absorbs the small center overlay.
 */
function KivuliQRCard({
  value,
  label,
  className,
}: {
  value: string;
  label: string;
  className?: string;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className={cx(
        "inline-flex flex-col gap-2.5 rounded-xl bg-white p-3.5 shadow-1 border border-border-subtle",
        className,
      )}
    >
      <div aria-hidden="true" className="h-7 w-full rounded-t-lg rounded-b-sm bg-black" />
      <div className="relative inline-flex">
        <QRCodeSVG value={value} size={156} level="M" />
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="inline-flex items-center justify-center h-8 w-8 rounded-full bg-white text-accent">
            <ShieldCheck size={20} aria-hidden="true" />
          </span>
        </span>
      </div>
    </div>
  );
}

function ReceiveSkeleton() {
  return (
    <div
      className="w-full flex flex-col items-center gap-3 mt-1"
      role="status"
      aria-label="Loading"
    >
      <Skeleton className="h-56 w-52 rounded-xl" />
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-4 w-44" />
      <div className="flex gap-2 mt-2">
        <Skeleton className="h-10 w-10 rounded-full" />
        <Skeleton className="h-10 w-10 rounded-full" />
      </div>
    </div>
  );
}
