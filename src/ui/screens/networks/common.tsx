/**
 * Directory-local helpers. Ownership rules keep these out of the shared component
 * kit; the same small set is intentionally duplicated in contacts/.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Banner, Button } from "../../components";
import { errorMessage, isOffline } from "../../lib/errors";
import { type WalletService } from "../../services/types";
import { useServices } from "../../state/provider";

// The shared curated-copy helpers; re-exported so screens keep their imports.
export { isOffline };
export { errorMessage as messageOf };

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
