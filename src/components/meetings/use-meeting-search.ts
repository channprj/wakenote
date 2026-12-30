import { useEffect, useMemo, useState } from "react";
import { searchMeetings } from "@/lib/meeting-days";
import { searchSavedMeetings } from "@/lib/tauri-client";
import { findInText } from "@/lib/transcript-reading";
import { localDateKey } from "@/lib/transcription-costs";
import type { MeetingSearch, MeetingSummary } from "@/lib/types";
import { searchWords, type TextAnswer, useTextSearch } from "./use-text-search";

const searchListed = (words: string) => searchSavedMeetings(words, {});
const searchHidden = (words: string) =>
  searchSavedMeetings(words, { hidden: true });

/** The last answer, so that a list that comes back is as long as it was. */
let lastAnswer: TextAnswer<MeetingSearch> | null = null;

/**
 * The meetings with `query` in the title, file name, day, or in what was said,
 * and for the last of these the passage. A list that would be empty while the
 * words are still searched for stays as it was.
 */
export function useMeetingSearch(
  meetings: readonly MeetingSummary[],
  query: string,
  hidden: boolean,
) {
  const today = localDateKey(new Date());
  const wanted = searchWords(query);
  const { answer, found, answered, searching, failed } = useTextSearch(
    query,
    hidden ? searchHidden : searchListed,
    // A transcription that ends changes what can be found.
    meetings.map(({ id, status }) => id + status).join(),
    lastAnswer?.words === wanted ? lastAnswer : null,
  );
  useEffect(() => {
    lastAnswer = answer?.found ? answer : null;
  }, [answer]);
  const matching = (words: string) => {
    const passages = new Map<string, string>();
    for (const { id, passage } of words ? (found?.meetings ?? []) : []) {
      // An answer for the text before still counts where it has the new text.
      const has = answered === words || findInText(passage ?? "", words).length;
      if (passage && has) passages.set(id, passage);
    }
    const named = new Set(searchMeetings(meetings, words, today));
    const shown = meetings.filter(
      (meeting) => named.has(meeting) || passages.has(meeting.id),
    );
    return { words, shown, passages };
  };
  /** Null until there was a list. */
  const [listed, setListed] = useState<string | null>(null);
  const next = useMemo(
    () => matching(wanted),
    [answered, found, meetings, today, wanted],
  );
  const current = !searching || next.shown.length > 0;
  if (current && listed !== wanted) setListed(wanted);
  const kept = useMemo(
    () => (current || listed === null ? next : matching(listed)),
    [current, listed, next],
  );
  return { ...kept, searching, failed };
}
