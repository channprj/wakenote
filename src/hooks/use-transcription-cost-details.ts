import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import {
  loadTranscriptionCostDetails,
  loadTranscriptionCostSnapshot,
  subscribeTranscriptionCostUpdates,
} from "@/lib/tauri-client";

const UPDATE_DELAY_MS = 500;

/**
 * Usage recorded on this Mac. It reloads after new usage, at most twice a
 * second, and waits while the window is hidden. `load` must be stable.
 */
function useRecordedUsage<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<
    | "Could not load the usage recorded on this Mac. Try again."
    | "New usage will not appear by itself. Refresh to see the latest."
    | null
  >(null);
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      const next = await load();
      if (generation.current === request) setData(next);
    } catch {
      if (generation.current === request) {
        setError("Could not load the usage recorded on this Mac. Try again.");
      }
    } finally {
      if (generation.current === request) setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stale = false;
    const update = () => {
      if (disposed || timer !== undefined) return;
      if (document.visibilityState === "hidden") {
        stale = true;
        return;
      }
      timer = setTimeout(() => {
        timer = undefined;
        void refresh();
      }, UPDATE_DELAY_MS);
    };
    const showAgain = () => {
      if (!stale || document.visibilityState === "hidden") return;
      stale = false;
      void refresh();
    };
    void refresh();
    document.addEventListener("visibilitychange", showAgain);
    subscribeTranscriptionCostUpdates(update)
      .then((unlisten) => {
        if (disposed) unlisten();
        else stop = unlisten;
      })
      .catch(() => {
        if (!disposed) {
          setError(
            "New usage will not appear by itself. Refresh to see the latest.",
          );
        }
      });
    return () => {
      disposed = true;
      generation.current++;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", showAgain);
      stop?.();
    };
  }, [refresh]);

  return { data, loading, error: error && t(error), refresh };
}

/** Every recorded request, for the usage page. */
export function useTranscriptionCostDetails() {
  return useRecordedUsage(loadTranscriptionCostDetails);
}

/** Totals for today, this week, and this month. */
export function useTranscriptionCostSummary() {
  return useRecordedUsage(loadTranscriptionCostSnapshot);
}
