/**
 * Directory-local helpers. Ownership rules keep these out of the shared component
 * kit; the same small set is intentionally duplicated in networks/ and settings/.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Banner, Button, IconButton } from "../../components";
import { errorMessage, isOffline } from "../../lib/errors";
import { truncateMiddle } from "../../lib/format";
import {
  type AddressBookEntry,
  type WalletService,
} from "../../services/types";
import { useServices } from "../../state/provider";

// The shared curated-copy helpers; re-exported so screens keep their imports.
export { isOffline };
export { errorMessage as messageOf };

/** "@jordan · GBBD…3C21" — the SET-07 contact subtitle line. */
export function contactLine(contact: AddressBookEntry): string {
  const address = truncateMiddle(contact.address, 6, 4);
  return contact.memo ? `${contact.memo} · ${address}` : address;
}

/**
 * Contacts page header: raised band, centered display-font title, back on the
 * left — matches the settings-stack headers (duplicated there on purpose).
 */
export function PageHeader({
  title,
  onBack,
  trailing,
}: {
  title: string;
  onBack?: () => void;
  trailing?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-1 px-2 py-2 shrink-0 bg-surface-raised border-b border-border-subtle">
      <span className="w-10 inline-flex">
        {onBack && (
          <IconButton label="Back" size="sm" onClick={onBack}>
            <ArrowLeft size={18} aria-hidden="true" />
          </IconButton>
        )}
      </span>
      <h1 className="flex-1 min-w-0 text-center text-heading text-content m-0 truncate">{title}</h1>
      <span className="w-10 inline-flex justify-end items-center">{trailing}</span>
    </div>
  );
}

/** Gold concentric-ring tile with the little underline dash (SET-07 empty art). */
export function RingTile() {
  return (
    <div className="flex flex-col items-center gap-2.5">
      <span
        aria-hidden="true"
        className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-surface-raised border border-border-subtle"
      >
        {/* border-value, not border-flare: the empty-state emblem family draws
            with the value token everywhere (activity, states, send). */}
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-value">
          <span className="inline-block h-6 w-6 rounded-full border-2 border-value" />
        </span>
      </span>
      <span aria-hidden="true" className="h-0.5 w-7 rounded-full bg-border-strong" />
    </div>
  );
}

export interface LoadState<T> {
  data: T | null;
  loading: boolean;
  error: Error | null;
  offline: boolean;
  retry: () => void;
}

/**
 * Screen-local loader: skeleton on first load, silent stale-while-revalidate
 * refresh whenever the service emits "changed", explicit retry after failure.
 */
export function useServiceLoad<T>(fetcher: (svc: WalletService) => Promise<T>): LoadState<T> {
  const service = useServices();
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: Error | null }>({
    data: null,
    loading: true,
    error: null,
  });
  const seq = useRef(0);

  const run = useCallback(
    (silent: boolean) => {
      const id = ++seq.current;
      if (!silent) setState((s) => ({ data: s.data, loading: true, error: null }));
      fetcher(service).then(
        (data) => {
          if (seq.current === id) setState({ data, loading: false, error: null });
        },
        (err: unknown) => {
          if (seq.current !== id) return;
          setState((s) =>
            silent && s.data
              ? s // keep last good data when a background refresh fails
              : {
                  data: s.data,
                  loading: false,
                  error: err instanceof Error ? err : new Error(errorMessage(err)),
                },
          );
        },
      );
    },
    [fetcher, service],
  );

  useEffect(() => {
    run(false);
    const off = service.on("changed", () => run(true));
    return () => {
      seq.current += 1; // invalidate in-flight results on unmount
      off();
    };
  }, [run, service]);

  const retry = useCallback(() => run(false), [run]);
  return { ...state, offline: isOffline(state.error), retry };
}

/** Blocking load failure → inline banner + retry; offline gets its own tone. */
export function LoadErrorBanner({
  title,
  error,
  onRetry,
  className,
}: {
  title: string;
  error: Error;
  onRetry: () => void;
  className?: string;
}) {
  const offline = isOffline(error);
  return (
    <Banner
      variant={offline ? "warning" : "danger"}
      title={offline ? "You're offline" : title}
      className={className}
      action={
        <Button size="sm" variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      }
    >
      {errorMessage(error)}
    </Banner>
  );
}
