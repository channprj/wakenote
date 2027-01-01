/** Turns a saved meeting into text a person reads, searches, and plays. */

import { t } from "@/i18n";
import { formatClock, isMeetingActive } from "./meeting-progress";
import type { MeetingDetail, MeetingSegment } from "./types";

/** The smallest piece that can be played: one speaker turn or one part. */
export interface TranscriptLine {
  /** Position in the whole transcript. */
  index: number;
  /** Null when only plain text was saved. */
  startMs: number | null;
  endMs?: number;
  text: string;
}

export interface TranscriptBlock {
  key: string;
  speaker: string | null;
  /** What the speaker is called: the given name, or one made of the id. */
  name: string | null;
  /** Number of the part it belongs to. Null when only plain text was saved. */
  part: number | null;
  /** From here on, the same speaker letter can be someone else. */
  lettersRestart: boolean;
  lines: TranscriptLine[];
}

/**
 * Speakers are told apart inside one part only, so turns of one speaker join
 * into a paragraph within a part and never across parts.
 */
export function meetingTranscriptBlocks({
  record,
  transcript,
}: Pick<MeetingDetail, "record" | "transcript">): TranscriptBlock[] {
  const blocks: TranscriptBlock[] = [];
  let index = 0;
  const line = (
    text: string,
    span?: Pick<MeetingSegment, "start_ms" | "end_ms">,
  ): TranscriptLine => ({
    index: index++,
    startMs: span?.start_ms ?? null,
    endMs: span?.end_ms,
    text,
  });

  const spoken: string[] = [];
  /** Without the parts that have no speakers, as some transcripts were saved. */
  const turnsOnly: string[] = [];
  for (const part of record.segments) {
    if (part.status !== "completed") continue;
    const turns = record.speaker_turns
      .filter((turn) => turn.part_index === part.index && turn.text.trim())
      .sort((left, right) => left.start_ms - right.start_ms);
    if (turns.length === 0) {
      const text = part.text.trim();
      if (!text) continue;
      spoken.push(text);
      blocks.push({
        key: `${part.index}`,
        speaker: null,
        name: null,
        part: part.index + 1,
        lettersRestart: false,
        lines: [line(text, part)],
      });
      continue;
    }
    let block: TranscriptBlock | null = null;
    turns.forEach((turn, position) => {
      const text = turn.text.trim();
      spoken.push(text);
      turnsOnly.push(text);
      if (
        block?.speaker !== turn.speaker_id ||
        // Someone who talks for long still gets paragraphs and times.
        turn.start_ms - (block.lines[0].startMs ?? 0) >= 90_000
      ) {
        block = {
          key: `${part.index}-${position}`,
          speaker: turn.speaker_id,
          name:
            record.speaker_names?.[turn.speaker_id] ??
            speakerName(turn.speaker_id),
          part: part.index + 1,
          lettersRestart: false,
          lines: [],
        };
        blocks.push(block);
      }
      block.lines.push(line(text, turn));
    });
  }

  const parts = blocks.flatMap(({ speaker, part }) => (speaker ? part : []));
  if (new Set(parts).size > 1) {
    blocks.forEach((block, position) => {
      const before = blocks[position - 1];
      block.lettersRestart = position > 0 && block.part !== before.part;
    });
  }

  const saved = transcript.replace(SPEAKER_PREFIX, "").trim();
  // The transcript is also a file people can edit, and their version wins. It
  // grows while the meeting runs, so it is compared only afterwards.
  const edited =
    saved !== "" &&
    !isMeetingActive(record.status) &&
    saved !== spoken.join("\n") &&
    saved !== turnsOnly.join("\n");
  if (blocks.length > 0 && !edited) return blocks;

  index = 0;
  return saved
    ? transcript
        .trim()
        .split(/\n+/)
        .map((text, position) => ({
          key: `plain-${position}`,
          speaker: null,
          name: null,
          part: null,
          lettersRestart: false,
          lines: [line(text)],
        }))
    : [];
}

const SPEAKER_PREFIX = /^\[\d{2,}:\d{2}:\d{2}\] Part \d+(?: · [^:\n]+)?: /gm;

const speakerLetter = (id: string) => id.replace(/^speaker[\s_-]*/i, "") || id;

/** `A` and `speaker_1` both read as a name. */
export function speakerName(id: string): string {
  return `Speaker ${speakerLetter(id)}`;
}

/**
 * The name to show. A made-up one is in the language of the app; the one that
 * is stored or sent stays as `speakerName` makes it.
 */
export function shownSpeakerName(id: string, name: string): string {
  return name === speakerName(id)
    ? t("Speaker {id}", { id: speakerLetter(id) })
    : name;
}

/** The transcript as the page shows it, for other apps. */
export function transcriptText(
  blocks: readonly TranscriptBlock[],
  { times = false } = {},
): string {
  return blocks
    .map(({ speaker, name, lettersRestart, lines }) => {
      const [{ startMs }] = lines;
      return [
        lettersRestart ? "---\n\n" : "",
        times && startMs !== null ? `[${formatClock(startMs)}] ` : "",
        speaker && name ? `${shownSpeakerName(speaker, name)}: ` : "",
        lines.map((line) => line.text).join(" "),
      ].join("");
    })
    .join("\n\n");
}

/** When each passage starts, by the time that the page shows beside it. */
export function passageTimes(
  blocks: readonly TranscriptBlock[],
): Map<string, number> {
  const times = new Map<string, number>();
  for (const { lines } of blocks) {
    const [{ startMs }] = lines;
    if (startMs === null) continue;
    const time = formatClock(startMs);
    if (!times.has(time)) times.set(time, startMs);
  }
  return times;
}

/** Speech is uneven, so a guess that is a little early still has the words. */
const LEAD_IN_MS = 3_000;

/** About when the character at `offset` was said, from the length of the line. */
export function playbackStart(line: TranscriptLine, offset: number): number {
  const start = line.startMs ?? 0;
  const length = Math.max(0, (line.endMs ?? start) - start);
  const share = offset / Math.max(1, line.text.length);
  return Math.max(start, Math.round(start + share * length - LEAD_IN_MS));
}

/** Line being spoken at `ms`, or -1 before the first one. */
export function lineIndexAt(
  lines: readonly TranscriptLine[],
  ms: number,
): number {
  let current = -1;
  for (const line of lines) {
    if (line.startMs === null) continue;
    if (line.startMs > ms) break;
    current = line.index;
  }
  return current;
}

export interface TranscriptMatch {
  line: number;
  start: number;
  end: number;
}

/** Every place `query` occurs, in reading order. Case does not matter. */
export function findInTranscript(
  lines: readonly TranscriptLine[],
  query: string,
): TranscriptMatch[] {
  const needle = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!needle) return [];
  const pattern = new RegExp(needle, "gi");
  return lines.flatMap(({ index, text }) =>
    [...text.matchAll(pattern)].map((match) => ({
      line: index,
      start: match.index,
      end: match.index + match[0].length,
    })),
  );
}
