import { locale } from "@/i18n";
import { dayLabel } from "./day-label";
import { localDateKey } from "./transcription-costs";
import type { MeetingSummary } from "./types";

export interface MeetingDay {
  day: string;
  heading: ReturnType<typeof dayLabel>;
  meetings: MeetingSummary[];
}

/** Meetings by local calendar day, newest first. */
export function groupMeetingsByDay(
  meetings: readonly MeetingSummary[],
  today: string,
): MeetingDay[] {
  const days = new Map<string, MeetingSummary[]>();
  const newestFirst = [...meetings].sort(
    (left, right) => Date.parse(right.created_at) - Date.parse(left.created_at),
  );
  for (const meeting of newestFirst) {
    const day = localDateKey(new Date(meeting.created_at));
    const group = days.get(day);
    if (group) group.push(meeting);
    else days.set(day, [meeting]);
  }
  return [...days].map(([day, group]) => ({
    day,
    heading: dayLabel(day, today),
    meetings: group,
  }));
}

/** Meetings whose title, file name, or day contains `query`. */
export function searchMeetings(
  meetings: readonly MeetingSummary[],
  query: string,
  today: string,
): readonly MeetingSummary[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return meetings;
  return meetings.filter((meeting) => {
    const { title, detail } = dayLabel(
      localDateKey(new Date(meeting.created_at)),
      today,
    );
    return [meeting.title, meeting.source_filename, title, detail ?? ""].some(
      (text) => text.toLowerCase().includes(needle),
    );
  });
}

export function meetingTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(locale(), {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}
