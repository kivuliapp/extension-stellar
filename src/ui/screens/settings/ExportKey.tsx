/**
 * Export secret key (Settings → Security & privacy): reveal the key behind any
 * FUNDED address — received payments and per-site wallets both. Runs the same
 * ceremony as the recovery-phrase reveal: the passcode is required again even
 * while unlocked, the throttle is the unlock throttle (mirrored in the UI),
 * and the key lives only in this component's state — derived on demand by the
 * background, shown on tap, never persisted anywhere.
 */

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Banner, Button, PasswordInput, Skeleton } from "../../components";
import { truncateMiddle } from "../../lib/format";
import { useServices, useSession } from "../../state/provider";
import { errorMessage, PageHeader } from "./shared";
import { fundedAddressRows, type FundedAddressRow } from "./export-key-lib";

/** Matches the keyring's escalated cooldown hint, e.g. "try again in 30s". */
const THROTTLE_RE = /try again in (\d+)\s*s/i;

type ListState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; rows: FundedAddressRow[] };

export function ExportKeyPage({ onBack }: { onBack: () => void }) {
  const services = useServices();
  const [list, setList] = useState<ListState>({ status: "loading" });
  const [selected, setSelected] = useState<FundedAddressRow | null>(null);

  const load = useCallback(async () => {
    setList({ status: "loading" });
    try {
      const [accounts, balances] = await Promise.all([
        services.listAccounts(),
        services.getSpendableBalances(),
      ]);
      setList({ status: "ready", rows: fundedAddressRows(accounts, balances) });
    } catch (err) {
      setList({ status: "error", message: errorMessage(err) });
    }
  }, [services]);

  useEffect(() => {
    void load();
  }, [load]);

  if (selected) return <RevealFlow row={selected} onBack={() => setSelected(null)} />;

  return (
    <div className="h-full flex flex-col">
      <PageHeader title="Export secret key" onBack={onBack} />
      <div className="flex-1 overflow-y-auto px-4 py-4 flex flex-col gap-3">
        <p className="text-body text-content-muted m-0">
          Reveal the secret key (S…) behind any address that holds money. A key works in
          any Stellar wallet, but spending with it outside Kivuli can publicly link your
          addresses.
        </p>

        {list.status === "loading" && (
          <div className="flex flex-col gap-2" role="status" aria-label="Loading">
            <Skeleton className="h-16 w-full rounded-md" />
            <Skeleton className="h-16 w-full rounded-md" />
            <Skeleton className="h-16 w-full rounded-md" />
          </div>
        )}

        {list.status === "error" && (
          <Banner
            variant="danger"
            title="Couldn't load your addresses"
            className="w-full"
            action={
              <Button size="sm" variant="secondary" onClick={() => void load()}>
                Retry
              </Button>
            }
          >
            {list.message}
          </Banner>
        )}

        {list.status === "ready" && list.rows.length === 0 && (
          <p className="text-body-sm text-content-faint m-0">
            No funded addresses yet. An address appears here once money lands on it.
          </p>
        )}

        {list.status === "ready" &&
          list.rows.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => setSelected(row)}
              className="flex flex-col items-start gap-0.5 w-full rounded-md border border-border bg-surface-raised px-3 py-2.5 text-left transition-colors duration-(--motion-fast) ease-standard hover:bg-surface-hover"
            >
              <span className="text-body text-content">{row.label}</span>
              <span className="text-caption text-content-faint font-mono">
                {truncateMiddle(row.address, 10, 8)}
              </span>
              <span className="text-body-sm text-content-muted">{row.balanceLabel}</span>
            </button>
          ))}
      </div>
    </div>
  );
}

function RevealFlow({ row, onBack }: { row: FundedAddressRow; onBack: () => void }) {
  const services = useServices();
  const pushToast = useSession((s) => s.pushToast);
  const [passcode, setPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waitSeconds, setWaitSeconds] = useState(0);
  /** The revealed key. Component state only; gone the moment this unmounts. */
  const [key, setKey] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Same counter as unlock: guessing here wins a spendable key, so the keyring
  // throttles reveals on the unlock backoff — mirror its cooldown in the UI.
  useEffect(() => {
    if (waitSeconds <= 0) return;
    const t = setTimeout(() => setWaitSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [waitSeconds]);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  const reveal = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (passcode.length === 0 || busy || waitSeconds > 0) return;
    setBusy(true);
    setError(null);
    try {
      setKey(await services.revealAddressKey(passcode, row.id));
      setPasscode("");
    } catch (err) {
      const message = errorMessage(err);
      const throttled = THROTTLE_RE.exec(message);
      if (throttled) {
        setWaitSeconds(Number(throttled[1]));
        setPasscode("");
        setError(null);
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
    }
  };

  const copyKey = async () => {
    if (!key) return;
    try {
      await navigator.clipboard.writeText(key);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      pushToast(
        "error",
        "Couldn't copy",
        "Clipboard access was blocked. Select the key and copy it manually.",
      );
    }
  };

  return (
    <div className="h-full flex flex-col">
      <PageHeader title="Export secret key" onBack={onBack} />
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {key ? (
          <div className="flex flex-col gap-4">
            <Banner variant="warning" title="For your eyes only" className="w-full">
              Anyone with this key can take everything at this address. Kivuli will never
              ask for it.
            </Banner>

            <div className="flex flex-col gap-0.5">
              <span className="text-body text-content">{row.label}</span>
              <span className="text-caption text-content-faint font-mono">
                {truncateMiddle(row.address, 10, 8)}
              </span>
              <span className="text-body-sm text-content-muted">{row.balanceLabel}</span>
            </div>

            <p className="text-body-sm text-warning m-0">
              {row.kind === "site-wallet"
                ? "This key keeps working even if you disconnect the site later. Treat it as spent the moment it leaves this screen."
                : "Spending with this key outside Kivuli can publicly link this address to your other addresses."}
            </p>

            {shown ? (
              <div className="flex flex-col gap-2">
                <code className="block w-full rounded-md border border-border bg-surface-raised px-3 py-2.5 text-body-sm text-content font-mono break-all select-all">
                  {key}
                </code>
                <Button variant="secondary" onClick={() => void copyKey()}>
                  {copied ? "Copied" : "Copy key"}
                </Button>
                <span aria-live="polite" className="sr-only">
                  {copied ? "Copied to clipboard" : ""}
                </span>
              </div>
            ) : (
              <Button variant="secondary" onClick={() => setShown(true)}>
                Tap to reveal
              </Button>
            )}

            <Button variant="secondary" onClick={onBack}>
              Done
            </Button>
          </div>
        ) : (
          <form onSubmit={reveal} className="flex flex-col gap-4" noValidate>
            <p className="text-body text-content-muted m-0">
              Confirm your passcode to reveal the secret key for{" "}
              <span className="font-mono">{truncateMiddle(row.address, 8, 6)}</span>. Keep it
              off screenshots, chats, and cloud notes.
            </p>
            {waitSeconds > 0 && (
              <Banner variant="warning" title="Too many tries" className="w-full">
                Wait {waitSeconds} {waitSeconds === 1 ? "second" : "seconds"}, then try again.
              </Banner>
            )}
            <PasswordInput
              label="Passcode"
              placeholder="Your Kivuli passcode"
              autoFocus
              value={passcode}
              onChange={(e) => {
                setPasscode(e.target.value);
                setError(null);
              }}
              error={error ?? undefined}
              disabled={busy}
            />
            <Button
              type="submit"
              loading={busy}
              disabled={passcode.length === 0 || waitSeconds > 0}
            >
              Reveal key
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
