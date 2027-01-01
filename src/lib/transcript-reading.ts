import type { HistorySortOrder } from "@/components/DatePagePicker";
import { type Text, t, translate } from "@/i18n";
import {
  formatLocalTimestamp,
  isDictationTranscript,
  transcriptSourceLabel,
} from "./transcript-history";
import type { MicrophoneSlot, RecentTranscript } from "./types";

type Entries = readonly RecentTranscript[];
type SourceLabels = Readonly<Record<string, string>>;

export const ALL_SOURCES = "all";
export const TRANSCRIPT_PAGE_SIZE = 50;
export const TRANSCRIPT_PAGE_SIZES = [30, 50, 100, 200] as const;

/** A silence this long starts a new passage of the day. */
const PASSAGE_GAP_MS = 10 * 60_000;

export function orderTranscripts(
  entries: Entries,
  order: HistorySortOrder,
): RecentTranscript[] {
  const chronological = [...entries].sort(
    (left, right) =>
      recordedTime(left) - recordedTime(right) ||
      left.transcript_path.localeCompare(right.transcript_path),
  );
  return order === "newest" ? chronological.reverse() : chronological;
}

export interface TranscriptSourceOption {
  id: string;
  label: string;
  count: number;
}

/** How the settings screen calls the ways to combine two microphones. */
export const COMBINED_MICROPHONES: Readonly<Record<string, Text>> = {
  "mic-merged": "Blend both",
  "mic-priority": "Use the clearest",
};

/** Recordings that are closer together than this are of the same words. */
const SAME_WORDS_MS = 5_000;

/**
 * Adds a label with the slot for each name that both slots recorded at once:
 * two microphones of one kind, or one chosen twice. A microphone that only
 * moved to the other slot keeps its name.
 */
export function withMicrophoneSlots(
  entries: Entries,
  sourceLabels: SourceLabels = {},
): SourceLabels {
  const labels: Record<string, string> = {};
  const before = new Map<string, { slot: MicrophoneSlot; time: number }>();
  for (const entry of orderTranscripts(entries, "oldest")) {
    const { microphone_slot: slot, device_name: name } = entry;
    if (!slot || !name) continue;
    const time = Date.parse(entry.recorded_at);
    const last = before.get(name);
    if (last && last.slot !== slot && time - last.time < SAME_WORDS_MS) {
      labels[`mic-primary-${name}`] = `${t("Primary microphone")} · ${name}`;
      labels[`mic-secondary-${name}`] =
        `${t("Secondary microphone")} · ${name}`;
    }
    before.set(name, { slot, time });
  }
  return Object.keys(labels).length > 0
    ? { ...sourceLabels, ...labels }
    : sourceLabels;
}

/** A source label as shown. Device names and the user's own labels stay. */
export function shownSourceLabel(
  entry: RecentTranscript,
  label: string,
  sourceLabels: SourceLabels = {},
): string {
  const own =
    (entry.source_label && sourceLabels[entry.source_label]) ||
    entry.device_name?.trim();
  return label === own ? label : translate(label);
}

/** Dictations are always offered, so the filter survives a day without any. */
export function transcriptSourceOptions(
  entries: Entries,
  sourceLabels: SourceLabels = {},
): TranscriptSourceOption[] {
  const byId = new Map<string, TranscriptSourceOption>();
  for (const entry of entries) {
    const id = transcriptSourceId(entry, sourceLabels);
    const existing = byId.get(id);
    if (existing) {
      existing.count += 1;
    } else {
      const { label } = transcriptSource(entry, sourceLabels);
      const shown = shownSourceLabel(entry, label, sourceLabels);
      byId.set(id, { id, label: shown, count: 1 });
    }
  }
  const dictations = byId.get("dictation")?.count ?? 0;
  byId.delete("dictation");
  const isMicrophone = ({ id }: TranscriptSourceOption) =>
    id.startsWith("microphone");
  const options = [...byId.values()];
  return [
    { id: ALL_SOURCES, label: t("All sources"), count: entries.length },
    { id: "dictation", label: t("Dictations"), count: dictations },
    ...options.filter(isMicrophone),
    ...options.filter((option) => !isMicrophone(option)),
  ];
}

export function filterTranscriptsBySource(
  entries: Entries,
  source: string,
  sourceLabels: SourceLabels = {},
): RecentTranscript[] {
  return source === ALL_SOURCES
    ? [...entries]
    : entries.filter(
        (entry) => transcriptSourceId(entry, sourceLabels) === source,
      );
}

/** Without `device_id`, which changes when macOS lists the devices again. */
function transcriptSourceId(
  entry: RecentTranscript,
  sourceLabels: SourceLabels,
): string {
  if (isDictationTranscript(entry)) return "dictation";
  if ((entry.source ?? "microphone") !== "system") {
    const label = entry.source_label ?? "";
    const name =
      COMBINED_MICROPHONES[label] || sourceLabels[label]
        ? label
        : entry.device_name?.trim();
    return name ? `microphone:${name}` : "microphone";
  }
  return `system:${entry.source_label ?? ""}`;
}

export type TranscriptSourceKind =
  "dictation" | "microphone" | "meet" | "youtube" | "system";

export interface TranscriptSource {
  kind: TranscriptSourceKind;
  /** English; `shownSourceLabel` gives the one to show. */
  label: string;
  /** Names the input behind a source that combines microphones. */
  title: string;
}

export function transcriptSource(
  entry: RecentTranscript,
  sourceLabels: SourceLabels = {},
): TranscriptSource {
  if (isDictationTranscript(entry)) {
    return { kind: "dictation", label: "Dictation", title: t("Dictation") };
  }
  const sourceLabel = entry.source_label ?? "";
  const microphone = (entry.source ?? "microphone") !== "system";
  const label =
    (microphone &&
      (COMBINED_MICROPHONES[sourceLabel] || sourceLabels[sourceLabel])) ||
    transcriptSourceLabel(entry, sourceLabels);
  const shown = shownSourceLabel(entry, label, sourceLabels);
  if (microphone) {
    const device = entry.device_name?.trim();
    return {
      kind: "microphone",
      label,
      title: device && !label.endsWith(device) ? `${shown} · ${device}` : shown,
    };
  }
  const kind =
    entry.source_label === "meet" || entry.source_label === "youtube"
      ? entry.source_label
      : "system";
  const title = t("{source} · system audio", { source: shown });
  return { kind, label, title };
}

export interface TranscriptLine {
  entry: RecentTranscript;
  /** False when the line above has the same minute. */
  showsTime: boolean;
  startsPassage: boolean;
  /** True only where the lines above do not already tell the source. */
  namesSource: boolean;
}

/**
 * Sets a page of transcripts as prose: long silences separate passages, and a
 * source is named once where it starts. One ordinary microphone is never named.
 */
export function layoutTranscripts(
  entries: Entries,
  sourceLabels: SourceLabels = {},
): TranscriptLine[] {
  const sources = entries.map((entry) => transcriptSource(entry, sourceLabels));
  const microphones = new Set(
    sources
      .filter(({ kind }) => kind === "microphone")
      .map(({ label }) => label),
  );
  return entries.map((entry, index) => {
    const previous = entries[index - 1];
    const source = sources[index];
    const gap = previous
      ? Math.abs(recordedTime(entry) - recordedTime(previous))
      : Number.POSITIVE_INFINITY;
    const startsPassage = !(gap < PASSAGE_GAP_MS);
    const named = startsPassage
      ? source.kind !== "microphone" || microphones.size > 1
      : source.label !== sources[index - 1].label;
    return {
      entry,
      startsPassage,
      showsTime:
        startsPassage ||
        formatLocalClock(entry.recorded_at) !==
          formatLocalClock(previous.recorded_at),
      namesSource: named,
    };
  });
}

/** `09:12`, or an empty string for an unreadable timestamp. */
export function formatLocalClock(value: string): string {
  return formatLocalTimestamp(value).slice(11, 16);
}

export interface TextRange {
  start: number;
  end: number;
}

export function findInText(text: string, query: string): TextRange[] {
  const needle = query.trim();
  if (!needle) return [];
  const pattern = needle.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  return [...text.matchAll(new RegExp(pattern, "giu"))].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }));
}

/** The first match of `query` with a little text before it, or null. */
export function matchPreview(
  text: string,
  query: string,
): { before: string; match: string; after: string } | null {
  const [found] = findInText(text, query);
  if (!found) return null;
  const line = (part: string) => part.replace(/\s+/g, " ");
  const before = line(text.slice(0, found.start)).trimStart();
  return {
    before: before.length > 24 ? `…${before.slice(-20)}` : before,
    match: line(text.slice(found.start, found.end)),
    after: line(text.slice(found.end, found.end + 160)),
  };
}

export interface TranscriptMatch extends TextRange {
  path: string;
}

export function findInTranscripts(
  entries: Entries,
  query: string,
): TranscriptMatch[] {
  return entries.flatMap((entry) =>
    findInText(entry.text, query).map((range) => ({
      path: entry.transcript_path,
      ...range,
    })),
  );
}

/** Adds everything from `anchor` to `target`, or only `target` without one. */
export function extendPathSelection(
  paths: readonly string[],
  selected: ReadonlySet<string>,
  anchor: string | null,
  target: string,
): Set<string> {
  const next = new Set(selected);
  const end = paths.indexOf(target);
  if (end < 0) return next;
  const start = anchor === null ? -1 : paths.indexOf(anchor);
  const from = start < 0 ? end : start;
  for (const path of paths.slice(Math.min(from, end), Math.max(from, end) + 1))
    next.add(path);
  return next;
}

/** Names the microphone of an entry that was saved apart from the other one. */
export function separateMicrophone(
  entry: RecentTranscript,
  sourceLabels: SourceLabels = {},
): string | null {
  return entry.microphone_slot ? transcriptSourceId(entry, sourceLabels) : null;
}

/**
 * The next entry with audio after `currentPath` in list order. Two microphones
 * kept separate hear the same words, so the one that was `heard` goes on
 * without the other.
 */
export function nextPlayableTranscript(
  entries: Entries,
  currentPath: string,
  heard: string | null = null,
  sourceLabels: SourceLabels = {},
): RecentTranscript | null {
  const index = entries.findIndex(
    (entry) => entry.transcript_path === currentPath,
  );
  if (index < 0) return null;
  return (
    entries.slice(index + 1).find((entry) => {
      const microphone = separateMicrophone(entry, sourceLabels);
      return entry.audio_path && (!heard || !microphone || microphone === heard);
    }) ?? null
  );
}

/**
 * Reuses the previous objects for entries that did not change, so a day read
 * again renders only the lines that are different.
 */
export function mergeTranscripts(
  previous: Entries | undefined,
  next: RecentTranscript[],
): RecentTranscript[] {
  if (!previous) return next;
  const known = new Map(
    previous.map((entry) => [entry.transcript_path, entry]),
  );
  const merged = next.map((entry) => {
    const before = known.get(entry.transcript_path);
    return before && sameEntry(before, entry) ? before : entry;
  });
  return merged.length === previous.length &&
    merged.every((entry, index) => entry === previous[index])
    ? (previous as RecentTranscript[])
    : merged;
}

function sameEntry(left: RecentTranscript, right: RecentTranscript) {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every(
    (key) =>
      left[key as keyof RecentTranscript] ===
      right[key as keyof RecentTranscript],
  );
}

function recordedTime(entry: RecentTranscript): number {
  const time = new Date(entry.recorded_at).getTime();
  return Number.isNaN(time) ? Number.MAX_SAFE_INTEGER : time;
}
