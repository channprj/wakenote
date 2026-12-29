import { useEffect, useMemo, useState } from "react";
import { loadTranscriptsForDay } from "@/lib/tauri-client";
import type { RecentTranscript } from "@/lib/types";

const NONE: RecentTranscript[] = [];

/**
 * Saved transcripts of one day by transcript file, to name history rows. Loads
 * again when `revision` changes. Rows work without them, so a failure is quiet.
 */
export function useDayTranscripts(
  day: string | null,
  revision: number,
): ReadonlyMap<string, RecentTranscript> {
  const [loaded, setLoaded] = useState<{
    day: string;
    entries: RecentTranscript[];
  } | null>(null);
  useEffect(() => {
    if (day === null) return;
    let cancelled = false;
    loadTranscriptsForDay(day).then(
      (entries) => {
        if (!cancelled) setLoaded({ day, entries });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [day, revision]);
  const entries = loaded && loaded.day === day ? loaded.entries : NONE;
  return useMemo(
    () => new Map(entries.map((entry) => [entry.transcript_path, entry])),
    [entries],
  );
}
