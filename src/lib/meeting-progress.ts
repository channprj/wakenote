/**
 * Pure formatting/derivation helpers for the meeting transcription UI.
 *
 * Kept separate from the React panel so the progress math (percent, ETA,
 * clock formatting, status presentation) is unit-testable in isolation.
 */

import { t } from "@/i18n";
import type {
  MeetingPhase,
  MeetingProgressPayload,
  MeetingStatus,
  MeetingSummary,
} from "./types";

/** Overall progress as an integer 0..100, by audio time processed. */
export function progressPercent(
  processedMs: number,
  durationMs: number,
): number {
  if (durationMs <= 0) {
    return 0;
  }
  const pct = (processedMs / durationMs) * 100;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

/** `h:mm:ss` for >= 1h, otherwise `m:ss`. Negative/NaN clamps to `0:00`. */
export function formatClock(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return "0:00";
  }
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => value.toString().padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${minutes}:${pad(seconds)}`;
}

/** Length in words, such as `1 hr 8 min`, `58 min`, or `42 sec`. */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 60_000) {
    const count = Math.max(0, Math.round((ms || 0) / 1000));
    return t("{count} sec", { count });
  }
  const minutes = Math.round(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  if (hours === 0) {
    return t("{count} min", { count: minutes });
  }
  return minutes % 60 === 0
    ? t("{count} hr", { count: hours })
    : t("{hours} hr {minutes} min", { hours, minutes: minutes % 60 });
}

/** Remaining time such as `about 11 min left`, or null when unknown. */
export function formatEta(etaMs: number): string | null {
  if (!Number.isFinite(etaMs) || etaMs <= 0) {
    return null;
  }
  return etaMs < 60_000
    ? t("less than a minute left")
    : t("about {duration} left", { duration: formatDuration(etaMs) });
}

const PHASE_LABELS = {
  preparing_audio: "Preparing audio",
  splitting_audio: "Splitting audio",
  transcribing: "Transcribing",
  finalizing: "Finalizing transcript",
} as const satisfies Record<MeetingPhase, string>;

export function meetingPhaseLabel(phase: MeetingPhase | null | undefined) {
  return t(phase ? PHASE_LABELS[phase] : "Waiting to start");
}

const STATUS_LABELS = {
  recorded: "Not transcribed",
  pending: "Waiting",
  processing: "Transcribing",
  completed: "Completed",
  failed: "Failed",
  canceled: "Canceled",
} as const satisfies Record<MeetingStatus, string>;

export function meetingStatusLabel(status: MeetingStatus): string {
  const label = STATUS_LABELS[status];
  return label ? t(label) : status;
}

export function isMeetingActive(status: MeetingStatus): boolean {
  return status === "pending" || status === "processing";
}

/** A saved meeting can start a new transcription, which replaces its saved text. */
export function canStartMeetingTranscription(status: MeetingStatus): boolean {
  return status === "recorded" || status === "failed" || status === "canceled";
}

/** A meeting can be resumed when it stopped before finishing all segments. */
export function canResumeMeeting(status: MeetingStatus): boolean {
  return status === "failed" || status === "canceled";
}

/** Newest progress of a running meeting and when it arrived. */
export interface LiveMeetingProgress {
  payload: MeetingProgressPayload;
  receivedAtMs: number;
}

export interface MeetingRunState {
  queued: boolean;
  stage: string;
  percent: number;
  /** Such as `part 5 of 12`; null when there is nothing to count. */
  part: string | null;
  /** Remaining time when known, otherwise how long the work has run. */
  time: string | null;
}

/** What a queued or running transcription shows at `nowMs`. */
export function meetingRunState(
  meeting: MeetingSummary,
  live: LiveMeetingProgress | undefined,
  nowMs: number,
): MeetingRunState {
  const progress = live?.payload ?? meeting.progress;
  if (!live && meeting.status === "pending") {
    return {
      queued: true,
      stage: t("Waiting"),
      percent: 0,
      part: null,
      time: null,
    };
  }
  const reportedAtMs = live?.receivedAtMs ?? Date.parse(meeting.updated_at);
  const sinceReport = Math.max(0, nowMs - reportedAtMs) || 0;
  const total = progress.segments_total;
  const eta = (live?.payload.eta_ms ?? 0) - sinceReport;
  return {
    queued: false,
    stage: meetingPhaseLabel(progress.phase),
    percent: progressPercent(
      progress.processed_ms,
      live?.payload.duration_ms ?? meeting.duration_ms,
    ),
    part:
      total > 1
        ? t("part {part} of {total}", {
            part: Math.min(total, progress.segments_done + 1),
            total,
          })
        : null,
    time:
      formatEta(eta) ??
      t("{time} elapsed", {
        time: formatClock(progress.elapsed_ms + sinceReport),
      }),
  };
}
