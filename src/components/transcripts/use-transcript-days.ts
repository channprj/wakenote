import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "@/hooks/use-app-snapshot";
import { coalescedRunner } from "@/lib/app-state";
import {
  loadTranscriptDays,
  loadTranscriptsForDay,
  rebuildTranscriptDayIndex,
} from "@/lib/tauri-client";
import { mergeTranscripts } from "@/lib/transcript-reading";
import type { RecentTranscript, TranscriptDay } from "@/lib/types";

/**
 * How a day is read, from cheapest to most thorough. `read` skips files that
 * iCloud has removed from this Mac, `download` fetches them, and `rebuild` also
 * writes the day's index again.
 */
const READS = ["read", "download", "rebuild"] as const;
type Read = (typeof READS)[number];

interface DayReads {
  next: Read | null;
  running: Promise<void> | null;
  failed: boolean;
}

/**
 * Transcripts by day. A day has one read at a time and at most one waiting, so
 * a burst of new transcripts cannot pile up reads or apply an older answer last.
 */
export function useTranscriptDays() {
  const [days, setDays] = useState<TranscriptDay[]>([]);
  const [daysError, setDaysError] = useState<string | null>(null);
  const [entriesByDay, setEntriesByDay] = useState<
    ReadonlyMap<string, RecentTranscript[]>
  >(() => new Map());
  const [errorByDay, setErrorByDay] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const [reloadingDay, setReloadingDay] = useState<string | null>(null);
  const reads = useRef(new Map<string, DayReads>());
  const disposed = useRef(false);
  const latestEntries = useRef(entriesByDay);
  latestEntries.current = entriesByDay;

  useEffect(() => {
    disposed.current = false;
    return () => {
      disposed.current = true;
    };
  }, []);

  const [refreshDays] = useState(() =>
    coalescedRunner(async () => {
      if (disposed.current) return;
      try {
        const next = await loadTranscriptDays();
        if (disposed.current) return;
        setDays(next);
        setDaysError(null);
      } catch (caught) {
        if (!disposed.current) setDaysError(errorMessage(caught));
      }
    }),
  );

  const refreshDay = useCallback(
    async (day: string, read: Read = "read"): Promise<void> => {
      if (disposed.current) return;
      const queue = reads.current.get(day) ?? {
        next: null,
        running: null,
        failed: false,
      };
      reads.current.set(day, queue);
      if (!queue.next || READS.indexOf(read) > READS.indexOf(queue.next)) {
        queue.next = read;
      }
      const runOnce = async (current: Read) => {
        if (current === "rebuild") setReloadingDay(day);
        try {
          const entries =
            current === "rebuild"
              ? await rebuildTranscriptDayIndex(day, true)
              : await loadTranscriptsForDay(day, current === "download");
          if (disposed.current) return;
          queue.failed = false;
          setEntriesByDay((previous) =>
            withValue(
              previous,
              day,
              mergeTranscripts(previous.get(day), entries),
            ),
          );
          setErrorByDay((previous) => withValue(previous, day, undefined));
        } catch (caught) {
          if (disposed.current) return;
          queue.failed = true;
          setErrorByDay((previous) =>
            withValue(previous, day, errorMessage(caught)),
          );
        }
        if (current === "rebuild") {
          setReloadingDay((other) => (other === day ? null : other));
        }
      };
      const drain = async () => {
        while (queue.next && !disposed.current) {
          const current = queue.next;
          queue.next = null;
          await runOnce(current);
        }
        queue.running = null;
      };
      queue.running ??= drain();
      await queue.running;
    },
    [],
  );

  /** Reads a day the first time it is opened, or again after a failure. */
  const openDay = useCallback(
    (day: string) => {
      const known = reads.current.get(day);
      if (!known || known.failed) void refreshDay(day);
    },
    [refreshDay],
  );

  const reloadDay = useCallback(
    (day: string) => {
      void refreshDay(day, "rebuild").then(refreshDays);
    },
    [refreshDay, refreshDays],
  );

  const removeEntries = useCallback((paths: ReadonlySet<string>) => {
    const isRemoved = (entry: RecentTranscript) =>
      paths.has(entry.transcript_path);
    const known = latestEntries.current;
    // A count above what is listed reads as files that are still in iCloud.
    setDays((previous) =>
      previous.map((item) => ({
        ...item,
        count:
          item.count - (known.get(item.day)?.filter(isRemoved).length ?? 0),
      })),
    );
    setEntriesByDay(
      (previous) =>
        new Map(
          [...previous].map(([day, entries]) => [
            day,
            entries.filter((entry) => !isRemoved(entry)),
          ]),
        ),
    );
  }, []);

  useEffect(() => {
    void refreshDays();
  }, [refreshDays]);

  return {
    days,
    daysError,
    entriesByDay,
    errorByDay,
    reloadingDay,
    openDay,
    refreshDay,
    refreshDays,
    reloadDay,
    removeEntries,
  };
}

export type TranscriptDays = ReturnType<typeof useTranscriptDays>;

/** Copies `map` only when the value for `key` differs; undefined removes it. */
function withValue<Value>(
  map: ReadonlyMap<string, Value>,
  key: string,
  value: Value | undefined,
): ReadonlyMap<string, Value> {
  if (map.get(key) === value) return map;
  const next = new Map(map);
  if (value === undefined) next.delete(key);
  else next.set(key, value);
  return next;
}
