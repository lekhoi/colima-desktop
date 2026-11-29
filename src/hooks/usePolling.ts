import { useCallback, useEffect, useRef, useState } from "react";
import { AppError, toAppError } from "../api";

export interface Polled<T> {
  data: T | undefined; // last successful result (kept while refreshing)
  error: AppError | undefined; // last error, cleared on success
  loading: boolean; // true until the first result or error arrives
  refresh: () => void; // fetch again now
}

/**
 * Call `fetcher` now and then every `intervalMs`, keeping the latest result.
 *
 * The next call is scheduled only after the previous one finishes, so slow
 * calls (container stats take ~1-2 s) never pile up. Changing `deps`
 * (e.g. the Colima profile) restarts polling from scratch.
 */
export function usePolling<T>(
  fetcher: () => Promise<T>,
  intervalMs: number,
  deps: unknown[] = [],
): Polled<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<AppError>();
  const [loading, setLoading] = useState(true);
  const timer = useRef<number | undefined>(undefined);
  const run = useRef<() => void>(() => {});

  useEffect(() => {
    let cancelled = false;
    setData(undefined);
    setError(undefined);
    setLoading(true);

    run.current = async () => {
      window.clearTimeout(timer.current);
      try {
        const result = await fetcher();
        if (cancelled) return;
        setData(result);
        setError(undefined);
      } catch (e) {
        if (cancelled) return;
        setError(toAppError(e));
      }
      setLoading(false);
      timer.current = window.setTimeout(() => run.current(), intervalMs);
    };
    run.current();

    return () => {
      cancelled = true;
      window.clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const refresh = useCallback(() => run.current(), []);
  return { data, error, loading, refresh };
}
