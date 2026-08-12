/**
 * Async-data hook for the home screens (balances, activity, inbox, session).
 * Stale-while-revalidate with error retention: refreshes keep the last good data,
 * and a failed refresh RECORDS its error alongside that stale data — that pair is
 * what lets the offline state show cached balances under the "You're offline"
 * banner instead of wiping the dashboard. Race-safe via a run counter.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useServices } from "../../state/provider";
import type { ServiceError } from "../../services/types";
import { toServiceError } from "./lib";

export interface ServiceData<T> {
  /** "error" only when there is no data at all; stale data + failure stays "ready". */
  status: "loading" | "ready" | "error";
  data: T | null;
  /** Last failure, kept even when stale data is still shown (drives offline UI). */
  error: ServiceError | null;
  /** Explicit retry — shows the loading state and refetches. */
  reload: () => void;
}

export function useServiceData<T>(
  fetcher: () => Promise<T>,
  deps: readonly unknown[],
): ServiceData<T> {
  const service = useServices();
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const runId = useRef(0);
  const [epoch, setEpoch] = useState(0);
  const [state, setState] = useState<{
    status: "loading" | "ready" | "error";
    data: T | null;
    error: ServiceError | null;
  }>({ status: "loading", data: null, error: null });

  useEffect(() => {
    const id = ++runId.current;
    setState((s) => ({ status: "loading", data: s.data, error: null }));
    fetcherRef.current().then(
      (data) => {
        if (id === runId.current) setState({ status: "ready", data, error: null });
      },
      (err: unknown) => {
        if (id === runId.current)
          setState((s) => ({
            status: s.data != null ? "ready" : "error",
            data: s.data,
            error: toServiceError(err),
          }));
      },
    );
    // deps are the caller's cache key (e.g. the account set); epoch drives reload().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, epoch]);

  useEffect(() => {
    const off = service.on("changed", () => {
      const id = ++runId.current;
      // Silent refresh: no loading flash; failures keep the stale data but record
      // the error so the screen can tell "cached" apart from "fresh".
      fetcherRef.current().then(
        (data) => {
          if (id === runId.current) setState({ status: "ready", data, error: null });
        },
        (err: unknown) => {
          if (id === runId.current)
            setState((s) => ({
              status: s.data != null ? "ready" : "error",
              data: s.data,
              error: toServiceError(err),
            }));
        },
      );
    });
    return off;
  }, [service]);

  const reload = useCallback(() => setEpoch((e) => e + 1), []);

  return { ...state, reload };
}
