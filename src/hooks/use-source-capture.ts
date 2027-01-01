import { useCallback, useEffect, useRef, useState } from "react";
import { translate } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { loadSourceCaptureStatus } from "@/lib/tauri-client";
import type { SourceCaptureStatus, SourcePayload } from "@/lib/types";

/** The backend records these with the microphone and saves them as a meeting. */
export const isCallSource = (sourceId: string) =>
  sourceId === "meet" || sourceId === "zoom";

/** The detected source and its capture, kept current by backend events. */
export function useSourceCapture() {
  const [status, setStatus] = useState<SourceCaptureStatus>({
    detected: null,
    capturing: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{
    summary: string;
    caught: unknown;
  } | null>(null);
  // Counts loads and events, so an older answer never replaces a newer one.
  const revision = useRef(0);

  const load = useCallback(async () => {
    const current = ++revision.current;
    try {
      const next = await loadSourceCaptureStatus();
      if (revision.current === current) setStatus(next);
    } catch (caught) {
      if (revision.current === current) {
        setError({
          summary: "Could not check which apps are playing sound.",
          caught,
        });
      }
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      revision.current += 1;
    };
  }, [load]);

  useEffect(() => {
    if (!window.__TAURI_INTERNALS__) return;
    let cancelled = false;
    const unlisteners: Array<() => void> = [];
    const change = (patch: Partial<SourceCaptureStatus>) => {
      revision.current += 1;
      setStatus((current) => ({ ...current, ...patch }));
    };
    const handlers: Record<string, (payload: unknown) => void> = {
      "source-detected": (payload) =>
        change({ detected: payload as SourcePayload }),
      "source-ended": () => change({ detected: null }),
      "source-capture-started": () => {
        setError(null);
        change({ capturing: true });
      },
      "source-capture-stopped": () => change({ capturing: false }),
      "source-capture-error": (payload) => {
        // A failed request can name an app other than the one being recorded.
        void load();
        setError({
          summary: "The capture stopped.",
          caught: (payload as { error?: string } | null)?.error,
        });
      },
    };
    void (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      for (const [name, handler] of Object.entries(handlers)) {
        if (cancelled) return;
        const unlisten = await listen(name, (event) => handler(event.payload));
        if (cancelled) unlisten();
        else unlisteners.push(unlisten);
      }
      // Covers what changed before the listeners were ready.
      await load();
    })().catch((caught: unknown) => {
      if (!cancelled) {
        setError({
          summary: "Could not watch for apps that play sound.",
          caught,
        });
      }
    });
    return () => {
      cancelled = true;
      for (const unlisten of unlisteners) unlisten();
    };
  }, [load]);

  const act = async (failed: string, action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (caught) {
      setError({ summary: failed, caught });
    } finally {
      setBusy(false);
    }
  };

  const retry = () => {
    setError(null);
    void load();
  };

  return {
    ...status,
    busy,
    error: error && failure(error.summary, error.caught),
    retry,
    act,
  };
}

function failure(summary: string, caught: unknown): string {
  const detail = caught instanceof Error ? caught.message : (caught ?? "");
  return `${translate(summary)} ${backendText(String(detail))}`.trim();
}
