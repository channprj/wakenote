import { useEffect, useState } from "react";
import { reportError } from "@/hooks/use-app-snapshot";

const TYPING_PAUSE_MS = 160;
/** Longer than between two keys of someone who types a syllable. */
const SYLLABLE_PAUSE_MS = 600;
const NOT_LATIN = /[^\x00-\x7f]/;

type Ask<Found> = (words: string) => Promise<Found>;

export interface TextAnswer<Found> {
  words: string;
  ask: Ask<Found>;
  /** Null when the search failed. */
  found: Found | null;
}

/** Letters that belong together, joined. Names copied from the Finder are not. */
export const searchWords = (query: string) => query.trim().normalize("NFC");

/**
 * Asks for `query` once the typing pauses. The last answer stays until the one
 * for the new text is there: 회의록 passes through 회읠, which nobody said, so
 * that nothing was found counts only after a longer pause. `ask` keeps its
 * identity. A new `revision` asks for the same text again. A page that comes
 * back starts with the answer it had, given as `initial`.
 */
export function useTextSearch<Found extends { total: number }>(
  query: string,
  ask: Ask<Found>,
  revision?: unknown,
  initial: TextAnswer<Found> | null = null,
) {
  const words = searchWords(query);
  // One Latin letter is in nearly every text; one Hangul letter is a word.
  const active = words.length > 1 || NOT_LATIN.test(words);
  const [answer, setAnswer] = useState(initial);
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
        () => setAnswer({ words, ask, found }),
        Math.max(0, typedAt + pause - performance.now()),
      );
    }, TYPING_PAUSE_MS);
    return () => {
      wanted = false;
      window.clearTimeout(timer);
    };
  }, [active, ask, words, revision]);

  return {
    answer,
    found: answer?.found ?? null,
    /** The text that `found` answers. */
    answered: answer?.words ?? "",
    searching: active && (answer?.words !== words || answer.ask !== ask),
    failed: answer !== null && !answer.found,
  };
}
