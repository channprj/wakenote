import { useEffect, useState } from "react";
import { reportError } from "@/hooks/use-app-snapshot";
import { searchTranscripts, type TranscriptSearch } from "@/lib/tauri-client";

const TYPING_PAUSE_MS = 160;
/** Longer than between two keys of someone who types a syllable. */
const SYLLABLE_PAUSE_MS = 600;
const NOT_LATIN = /[^\x00-\x7f]/;

/**
 * Searches the transcripts of every day for `query`. The last answer stays
 * until the one for the new text is there: 회의록 passes through 회읠, which
 * nobody said, so that nothing was found counts only once the typing pauses.
 * A new `revision` searches for the same text again.
 */
export function useTranscriptSearch(
  query: string,
  limit: number,
  revision?: unknown,
) {
  const needle = query.trim();
  // One Latin letter is in nearly every transcript; one Hangul letter is a word.
  const active = needle.length > 1 || NOT_LATIN.test(needle);
  const [answer, setAnswer] = useState<{
    needle: string;
    found: TranscriptSearch | null;
  } | null>(null);
  if (!active && answer) setAnswer(null);

  useEffect(() => {
    if (!active) return;
    let wanted = true;
    const typedAt = performance.now();
    let timer = window.setTimeout(async () => {
      let found: TranscriptSearch | null = null;
      try {
        found = await searchTranscripts(needle, limit);
      } catch (caught) {
        if (wanted) reportError(caught);
      }
      if (!wanted) return;
      const pause =
        found?.total === 0 && NOT_LATIN.test(needle) ? SYLLABLE_PAUSE_MS : 0;
      timer = window.setTimeout(
        () => setAnswer({ needle, found }),
        Math.max(0, typedAt + pause - performance.now()),
      );
    }, TYPING_PAUSE_MS);
    return () => {
      wanted = false;
      window.clearTimeout(timer);
    };
  }, [active, needle, limit, revision]);

  return {
    active,
    needle,
    found: answer?.found ?? null,
    /** The text that `found` answers. */
    answered: answer?.needle ?? "",
    searching: active && answer?.needle !== needle,
    failed: answer !== null && !answer.found,
  };
}
