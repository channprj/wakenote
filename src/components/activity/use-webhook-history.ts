import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { reconcile } from "@/lib/reconcile";
import type { LiveTranscriptionWebhookSettings } from "@/lib/types";
import {
  isRecentWebhook,
  listWebhookHistory,
  nextWebhookChange,
  retryWebhookHistory,
  type WebhookFilter,
  type WebhookHistoryPage,
  type WebhookRetryResult,
} from "@/lib/webhook-history";

const REFRESH_MS = 5_000;

interface HistoryState {
  /** The page and filter that `data` answers. */
  key: string;
  data: WebhookHistoryPage | null;
  failed: boolean;
}

/**
 * One page of delivery history. It refreshes while the window is visible,
 * keeps rows that did not change, and shows the previous page until the next
 * one arrives. Rows expire on time even when refreshing fails.
 */
export function useWebhookHistory(
  page: number,
  filter: WebhookFilter,
  settings: LiveTranscriptionWebhookSettings,
) {
  const key = `${filter}:${page}`;
  const [state, setState] = useState<HistoryState>({
    key,
    data: null,
    failed: false,
  });
  const [retrying, setRetrying] = useState<ReadonlySet<string>>(new Set());
  const [clock, setClock] = useState(0);
  /** Answers to anything but the latest request are dropped. */
  const latest = useRef(0);
  const loading = useRef(false);
  const retryBusy = useRef(false);

  const load = useCallback(async () => {
    // A slow query finishes instead of being replaced on every interval.
    if (loading.current || retryBusy.current) return;
    loading.current = true;
    const request = ++latest.current;
    try {
      const next = await listWebhookHistory(page, filter);
      if (request !== latest.current) return;
      setState((current) => {
        const data = reconcile(current.data, {
          ...next,
          // Always different, and nothing shown depends on it.
          now_ms: current.data?.now_ms ?? next.now_ms,
        });
        return data === current.data && key === current.key && !current.failed
          ? current
          : { key, data, failed: false };
      });
    } catch {
      if (request !== latest.current) return;
      setState((current) => ({
        key,
        data: current.key === key ? current.data : null,
        failed: true,
      }));
    } finally {
      if (request === latest.current) loading.current = false;
    }
  }, [filter, key, page]);
  const loadLatest = useRef(load);

  useEffect(() => {
    loadLatest.current = load;
    let interval: number | undefined;
    const follow = () => {
      window.clearInterval(interval);
      if (document.visibilityState === "hidden") return;
      void load();
      setClock((current) => current + 1);
      interval = window.setInterval(() => void load(), REFRESH_MS);
    };
    follow();
    document.addEventListener("visibilitychange", follow);
    return () => {
      document.removeEventListener("visibilitychange", follow);
      window.clearInterval(interval);
      latest.current += 1;
      loading.current = false;
    };
  }, [
    load,
    settings.enabled,
    settings.endpoint_url,
    settings.payload_format,
    settings.auto_delete_history,
  ]);

  const { data } = state;
  const { entries, counts } = useMemo(() => {
    const now = Date.now();
    const all = data?.entries ?? [];
    const recent = all.filter((entry) => isRecentWebhook(entry, now));
    const totals = data ? { ...data.counts } : null;
    if (totals) {
      for (const entry of all) {
        if (!isRecentWebhook(entry, now)) {
          totals[entry.status] = Math.max(0, totals[entry.status] - 1);
        }
      }
    }
    return { entries: recent, counts: totals };
    // `clock` moves when a row expires.
  }, [data, clock]);

  useEffect(() => {
    const at = nextWebhookChange(data?.entries ?? [], Date.now());
    if (at === null) return;
    const timer = window.setTimeout(
      () => setClock((current) => current + 1),
      Math.max(0, at - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [data, clock]);

  /** Queues failed requests again; null while another retry runs. */
  const retry = useCallback(
    async (ids: readonly string[]): Promise<WebhookRetryResult | null> => {
      if (retryBusy.current || ids.length === 0) return null;
      retryBusy.current = true;
      // A list loaded before the retry would show the old results again.
      latest.current += 1;
      loading.current = false;
      setRetrying(new Set(ids));
      try {
        return await retryWebhookHistory([...ids]);
      } finally {
        retryBusy.current = false;
        void loadLatest.current().finally(() => setRetrying(new Set()));
      }
    },
    [],
  );

  return {
    data,
    entries,
    counts,
    failed: state.failed,
    /** The rows still belong to the previous page or filter. */
    stale: state.key !== key,
    retrying,
    refresh: load,
    retry,
  };
}
