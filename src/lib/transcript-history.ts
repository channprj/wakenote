import type { QueueJob, QueueJobStatus, RecentTranscript } from "./types";
import { countUnreadActivityOutcomes as countSemanticUnreadActivityOutcomes } from "./activity-attention";

export interface TranscriptDayGroup<T> {
  day: string;
  entries: T[];
}

export function formatLocalTimestamp(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return (
    [date.getFullYear(), pad2(date.getMonth() + 1), pad2(date.getDate())].join(
      "-",
    ) +
    ` ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
  );
}

export function formatTranscriptForCopy(
  entry: RecentTranscript,
  sourceLabels: Readonly<Record<string, string>> = {},
): string {
  const timestamp =
    formatLocalTimestamp(entry.recorded_at) || entry.recorded_at;
  return `${timestamp} [${transcriptSourceLabel(entry, sourceLabels)}] - ${entry.text.trim()}`;
}

export function formatTranscriptsForCopy(
  entries: readonly RecentTranscript[],
  sourceLabels: Readonly<Record<string, string>> = {},
): string {
  return entries
    .map((entry) => formatTranscriptForCopy(entry, sourceLabels))
    .join("\n");
}

export function formatTranscriptsForTextExport(
  entries: readonly RecentTranscript[],
  sourceLabels: Readonly<Record<string, string>> = {},
): string {
  if (entries.length === 0) return "";
  return `${formatTranscriptsForCopy(entries, sourceLabels)}\n`;
}

export function transcriptSourceLabel(
  entry: Pick<RecentTranscript, "source" | "source_label" | "device_name">,
  sourceLabels: Readonly<Record<string, string>> = {},
): string {
  if ((entry.source ?? "microphone") !== "system") {
    if (isDictationTranscript(entry)) {
      return "Dict";
    }
    if (entry.source_label === "mic-merged") {
      return "Merged Mic";
    }
    if (entry.source_label === "mic-priority") {
      return "Priority Mic";
    }
    return entry.device_name?.trim() || "Mic";
  }
  if (entry.source_label && sourceLabels[entry.source_label]) {
    return sourceLabels[entry.source_label];
  }
  return humanSourceLabel(entry.source_label);
}

export function isDictationTranscript(
  entry: Pick<RecentTranscript, "source" | "source_label">,
): boolean {
  return (
    (entry.source ?? "microphone") === "microphone" &&
    entry.source_label?.toLowerCase() === "dictation"
  );
}

function humanSourceLabel(sourceLabel?: string | null): string {
  if (!sourceLabel) return "System";
  if (sourceLabel === "meet") return "Meet";
  if (sourceLabel === "youtube") return "YouTube";
  return sourceLabel
    .split(/[-_ ]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function countUnreadActivityOutcomes(jobs: QueueJob[]): number {
  return countSemanticUnreadActivityOutcomes(jobs);
}

export function transcriptDayFromAudioPath(audioPath: string): string {
  const match = audioPath.match(/(?:^|\/)(\d{4})(\d{2})(\d{2})(?:\/|$)/);
  if (!match) {
    return "Imported";
  }

  return `${match[1]}-${match[2]}-${match[3]}`;
}

export function transcriptDayFromRecordingReference(
  recordedAt?: string | null,
  audioPath?: string | null,
  fallbackDate: Date = new Date(),
): string {
  const recordedDay = transcriptDayFromTimestamp(recordedAt ?? "");
  if (isYearMonthDayLabel(recordedDay)) {
    return recordedDay;
  }

  const audioDay = transcriptDayFromAudioPath(audioPath ?? "");
  if (isYearMonthDayLabel(audioDay)) {
    return audioDay;
  }

  return transcriptDayFromTimestamp(fallbackDate.toISOString());
}

/** The day a transcript is filed under; its local date can differ after travel. */
export function transcriptDay(
  entry: Pick<RecentTranscript, "recorded_at" | "transcript_path">,
): string {
  const filed = transcriptDayFromAudioPath(entry.transcript_path);
  return isYearMonthDayLabel(filed)
    ? filed
    : transcriptDayFromRecordingReference(entry.recorded_at);
}

export function audioPathBasename(audioPath: string): string {
  const segments = audioPath.replaceAll("\\", "/").split("/");
  return segments.filter(Boolean).at(-1) ?? audioPath;
}

export function queueJobSidecarPath(
  audioPath: string,
  status: QueueJobStatus,
): string | null {
  // Completed jobs write `.txt`; failed jobs write `.error.txt` (PRD §3.2).
  // Other statuses (pending/running/cancelled/skipped) have no sidecar yet.
  if (status === "completed") {
    return swapAudioExtension(audioPath, ".txt");
  }
  if (status === "failed") {
    return swapAudioExtension(audioPath, ".error.txt");
  }
  return null;
}

function swapAudioExtension(
  audioPath: string,
  replacement: string,
): string | null {
  if (!/\.(m4a|mp3|wav)$/i.test(audioPath)) {
    return null;
  }
  return audioPath.replace(/\.(m4a|mp3|wav)$/i, replacement);
}

export function fileUrlFromPath(path: string): string {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) {
    return path;
  }

  return `file://${path.split("/").map(encodeURIComponent).join("/")}`;
}

function transcriptDayFromTimestamp(recordedAt: string): string {
  const timestamp = formatLocalTimestamp(recordedAt);
  return timestamp ? timestamp.slice(0, 10) : "Unknown";
}

function groupByDay<T>(
  entries: T[],
  dayForEntry: (entry: T) => string,
): Array<TranscriptDayGroup<T>> {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const day = dayForEntry(entry);
    groups.set(day, [...(groups.get(day) ?? []), entry]);
  }

  return [...groups.entries()].map(([day, groupedEntries]) => ({
    day,
    entries: groupedEntries,
  }));
}

function isYearMonthDayLabel(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}
