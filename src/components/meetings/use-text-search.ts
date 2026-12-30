import { useEffect, useState } from "react";
import { reportError } from "@/hooks/use-app-snapshot";

const TYPING_PAUSE_MS = 160;
/** Longer than between two keys of someone who types a syllable. */
const SYLLABLE_PAUSE_MS = 600;
const NOT_LATIN = /[^\x00-\x7f]/;

/**
 * Asks for `query` once the typing pauses. The last answer stays until the one
 * for the new text is there: 회의록 passes through 회읠, which nobody said, so
 * that nothing was found counts only after a longer pause. `ask` keeps its
 * identity. A new `revision` asks for the same text again.
 */
export function useTextSearch<Found extends { total: number }>(
  query: string,
  ask: (words: string) => Promise<Found>,
  revision?: unknown,
) {
  const words = query.trim();
  // One Latin letter is in nearly every text; one Hangul letter is a word.
  const active = words.length > 1 || NOT_LATIN.test(words);
  const [answer, setAnswer] = useState<{
    words: string;
    found: Found | null;
  } | null>(null);
  if (!active && answer) setAnswer(null);

  useEffect(() => {
    if (!active) return;
    let wanted = true;
    const typedAt = performance.now();
    let timer = window.setTimeout(async () => {
      let found: Found | null = null;
      try {
        found = await ask(words);
      } catch (caught) {
        if (wanted) reportError(caught);
      }
      if (!wanted) return;
      const pause =
        found?.total === 0 && NOT_LATIN.test(words) ? SYLLABLE_PAUSE_MS : 0;
      timer = window.setTimeout(
        () => setAnswer({ words, found }),
        Math.max(0, typedAt + pause - performance.now()),
      );
    }, TYPING_PAUSE_MS);
    return () => {
      wanted = false;
      window.clearTimeout(timer);
    };
  }, [active, ask, words, revision]);

  return {
    found: answer?.found ?? null,
    /** The text that `found` answers. */
    answered: answer?.words ?? "",
    searching: active && answer?.words !== words,
    failed: answer !== null && !answer.found,
  };
}
