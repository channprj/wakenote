import { useCallback, useRef, useState } from "react";
import {
  loadTranscriptDays,
  loadTranscriptsForDay,
  startLlmReport,
} from "@/lib/tauri-client";
import type { LlmReportKind, TranscriptDay } from "@/lib/types";

/** State of the "New report" dialog, from its day list to the started run. */
export function useReportComposer(onStarted: (runId: string) => void) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState<TranscriptDay[]>([]);
  const [daysLoading, setDaysLoading] = useState(false);
  const [daysError, setDaysError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  const reloadDays = useCallback(async () => {
    const current = ++request.current;
    setDaysLoading(true);
    setDaysError(null);
    try {
      const next = await loadTranscriptDays();
      if (current === request.current) setDays(next);
    } catch (caught) {
      if (current === request.current) setDaysError(errorMessage(caught));
    } finally {
      if (current === request.current) setDaysLoading(false);
    }
  }, []);

  const show = useCallback(() => {
    setError(null);
    setOpen(true);
    void reloadDays();
  }, [reloadDays]);

  // The backend takes the transcripts themselves, not a range of days.
  const generate = useCallback(
    async (kind: LlmReportKind, selectedDays: readonly string[]) => {
      setSubmitting(true);
      setError(null);
      try {
        const perDay = await Promise.all(
          selectedDays.map((day) => loadTranscriptsForDay(day)),
        );
        const transcripts = perDay.flat();
        if (transcripts.length === 0) {
          setError(
            "Those days no longer have any transcripts. The list is up to date again, so choose another day.",
          );
          void reloadDays();
          return;
        }
        const started = await startLlmReport({ kind, transcripts });
        setOpen(false);
        onStarted(started.run_id);
      } catch (caught) {
        setError(errorMessage(caught));
      } finally {
        setSubmitting(false);
      }
    },
    [onStarted, reloadDays],
  );

  return {
    open,
    setOpen,
    show,
    days,
    daysLoading,
    daysError,
    reloadDays,
    submitting,
    error,
    generate,
  };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
