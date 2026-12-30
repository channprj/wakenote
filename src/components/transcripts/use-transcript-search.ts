import { useEffect, useMemo, useState } from "react";
import { reportError } from "@/hooks/use-app-snapshot";
import { searchTranscripts } from "@/lib/tauri-client";
import { findInText } from "@/lib/transcript-reading";
import type { RecentTranscript } from "@/lib/types";

const TYPING_PAUSE_MS = 160;

/**
 * Transcripts of every day that contain `query`, newest first. While a longer
 * query is looked up, what still fits of the last answer stays.
 */
export function useTranscriptSearch(query: string, limit: number) {
  const needle = query.trim();
  // One Latin letter is in nearly every transcript; one Hangul letter is a word.
  const active = needle.length > 1 || /[^\x00-\x7f]/.test(needle);
  const [answer, setAnswer] = useState<{
    needle: string;
    entries: RecentTranscript[];
  } | null>(null);

  useEffect(() => {
    if (!active) return;
    let wanted = true;
    const timer = window.setTimeout(async () => {
      let entries: RecentTranscript[] = [];
      try {
        entries = await searchTranscripts(needle, limit);
      } catch (caught) {
        if (wanted) reportError(caught);
      }
      if (wanted) setAnswer({ needle, entries });
    }, TYPING_PAUSE_MS);
    return () => {
      wanted = false;
      window.clearTimeout(timer);
    };
  }, [active, needle, limit]);

  const found = useMemo(
    () =>
      active && answer
        ? answer.entries.filter(
            (entry) => findInText(entry.text, needle).length > 0,
          )
        : [],
    [active, answer, needle],
  );
  return { active, found, searching: active && answer?.needle !== needle };
}
