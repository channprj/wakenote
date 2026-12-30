/** Turns a meeting into what the report writer takes: dated transcripts. */

import { formatClock } from "@/lib/meeting-progress";
import { meetingTranscriptBlocks } from "@/lib/meeting-transcript";
import type { MeetingDetail, RecentTranscript } from "@/lib/types";

/** One entry per passage, at the time it was said. */
export function meetingReportEntries(
  detail: MeetingDetail,
): RecentTranscript[] {
  const { title, created_at } = detail.record;
  const timeAt = localTimes(new Date(created_at));
  const entry = (text: string, startMs: number): RecentTranscript => ({
    // The prompt repeats the path with every entry, and the title says enough.
    transcript_path: "",
    audio_path: null,
    recorded_at: timeAt(startMs),
    text,
    // Only system audio is named by its label in the prompt.
    source: "system",
    source_label: null,
  });
  const named = ([first, ...rest]: RecentTranscript[]) => [
    // The prompt repeats the label with every entry that has it.
    { ...first, source_label: title },
    ...rest,
  ];

  const blocks = meetingTranscriptBlocks(detail);
  if (blocks.length === 0) return [];
  if (blocks[0].lines[0].startMs === null) {
    return named([entry(detail.transcript.trim(), 0)]);
  }
  const lettersRestart = blocks.some((block) => block.lettersRestart);
  return named(
    blocks.map(({ name, part, lines }) => {
      const text = lines.map((line) => line.text).join(" ");
      const speaker = lettersRestart ? `Part ${part} · ${name}` : name;
      const start = lines[0].startMs ?? 0;
      return entry(
        // The time that the page shows, which the report can lead back to.
        `[${formatClock(start)}] ${name ? `${speaker}: ${text}` : text}`,
        start,
      );
    }),
  );
}

/**
 * Local times such as `2026-08-12T10:00:00+09:00`. All have the offset of the
 * start, because the report writer sorts them as text.
 */
function localTimes(start: Date): (offsetMs: number) => string {
  const minutes = -start.getTimezoneOffset();
  const pad = (value: number) => String(value).padStart(2, "0");
  const size = Math.abs(minutes);
  const zone = `${minutes < 0 ? "-" : "+"}${pad(Math.floor(size / 60))}:${pad(size % 60)}`;
  return (offsetMs) =>
    new Date(start.getTime() + minutes * 60_000 + offsetMs)
      .toISOString()
      .slice(0, 19) + zone;
}
