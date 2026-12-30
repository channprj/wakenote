import {
  isActivityAttentionOutcome,
  isReprocessableActivityJob,
  needsAttention,
} from "./activity-attention";
import { modelSupportsReprocessing } from "./models";
import { audioPathBasename, queueJobSidecarPath } from "./transcript-history";
import type {
  ModelDescriptor,
  QueueActivityKind,
  QueueJob,
  QueueJobStatus,
  QueueSnapshot,
  RecentTranscript,
} from "./types";

export const ACTIVITY_PAGE_SIZE = 50;

export type ActivityView = "all" | "attention";
export type ActivityOrder = "newest" | "oldest";
export type ActivityStatusFilter =
  "all" | "hide_successful" | "issues" | "resolved" | QueueJobStatus;

export interface ActivityFilters {
  modelId: string;
  kind: "all" | QueueActivityKind;
  status: ActivityStatusFilter;
}

export const DEFAULT_ACTIVITY_FILTERS: ActivityFilters = {
  modelId: "all",
  kind: "all",
  status: "all",
};

export const ACTIVITY_KIND_LABELS: Record<QueueActivityKind, string> = {
  dictation: "Dictation",
  live_transcription: "Live transcription",
  imported_audio: "Imported audio",
  other: "Other",
};

export const ACTIVITY_STATUS_LABELS: Record<ActivityStatusFilter, string> = {
  all: "All statuses",
  hide_successful: "Hide successful",
  pending: "Waiting",
  running: "Running",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Canceled",
  skipped: "Skipped",
  issues: "Warnings and errors",
  resolved: "Resolved",
};

export function activityKindForJob(job: QueueJob): QueueActivityKind {
  if (job.activity_kind) {
    return job.activity_kind;
  }
  if (/(?:^|[\\/])uploaded(?:[\\/]|$)/i.test(job.audio_path)) {
    return "imported_audio";
  }
  if (/(?:^|[-_])dictation(?:[-_.]|$)/i.test(job.audio_path)) {
    return "dictation";
  }
  return "other";
}

/** Local day and clock written in the recording's path, when it has them. */
export function recordingTime(job: QueueJob): {
  day: string | null;
  time: string | null;
} {
  const day = job.audio_path.match(/(?:^|\/)(\d{4})(\d{2})(\d{2})\//);
  const time = audioPathBasename(job.audio_path).match(
    /^(?:\d{6}-)?(\d{2})(\d{2})(\d{2})(?=[.-])/,
  );
  return {
    day: day ? `${day[1]}-${day[2]}-${day[3]}` : null,
    time: time ? `${time[1]}:${time[2]}:${time[3]}` : null,
  };
}

export function activityDayForJob(job: QueueJob, today: string): string {
  return recordingTime(job).day ?? today;
}

function matchesStatus(job: QueueJob, status: ActivityStatusFilter): boolean {
  switch (status) {
    case "all":
      return true;
    case "hide_successful":
      return job.status !== "completed" || isActivityAttentionOutcome(job);
    case "issues":
      return isActivityAttentionOutcome(job);
    case "resolved":
      return job.is_read === true && isActivityAttentionOutcome(job);
    default:
      return job.status === status;
  }
}

export function filterActivityJobs(
  jobs: QueueJob[],
  filters: ActivityFilters,
): QueueJob[] {
  return jobs.filter(
    (job) =>
      (filters.modelId === "all" || job.model_id === filters.modelId) &&
      (filters.kind === "all" || activityKindForJob(job) === filters.kind) &&
      matchesStatus(job, filters.status),
  );
}

/** Recordings without a clock in their name come after the day's timed ones. */
export function sortActivityJobs(
  jobs: QueueJob[],
  order: ActivityOrder,
  today: string,
): QueueJob[] {
  const keyed = jobs.map((job) => ({
    job,
    key: `${activityDayForJob(job, today)} ${recordingTime(job).time ?? "~"}`,
  }));
  keyed.sort((left, right) => {
    if (left.key === right.key) return left.job.id - right.job.id;
    return left.key < right.key ? -1 : 1;
  });
  if (order === "newest") keyed.reverse();
  return keyed.map((entry) => entry.job);
}

export interface ActivitySections {
  /** Unresolved failures and warnings from every day. */
  attention: QueueJob[];
  /** The running job, then the ones waiting in processing order. */
  active: QueueJob[];
  /** Everything else that matches, from every day. */
  history: QueueJob[];
}

/** Puts every matching job in exactly one section. */
export function activitySections(
  jobs: QueueJob[],
  filters: ActivityFilters,
  order: ActivityOrder,
  today: string,
): ActivitySections {
  const attention: QueueJob[] = [];
  const running: QueueJob[] = [];
  const pending: QueueJob[] = [];
  const history: QueueJob[] = [];
  for (const job of filterActivityJobs(jobs, filters)) {
    if (job.status === "running") running.push(job);
    else if (job.status === "pending") pending.push(job);
    else if (needsAttention(job)) attention.push(job);
    else history.push(job);
  }
  return {
    attention: sortActivityJobs(attention, order, today),
    active: [...running, ...pending],
    history: sortActivityJobs(history, order, today),
  };
}

/** Outcome reviews gather every day; other history shows one day at a time. */
export function historySpansDays(status: ActivityStatusFilter): boolean {
  return status === "issues" || status === "resolved";
}

export function pageOf<T>(
  items: T[],
  requestedPage: number,
  pageSize = ACTIVITY_PAGE_SIZE,
) {
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const page = Math.min(Math.max(1, Math.floor(requestedPage)), pageCount);
  const offset = (page - 1) * pageSize;
  const pageItems = items.slice(offset, offset + pageSize);
  return {
    items: pageItems,
    page,
    pageCount,
    start: items.length === 0 ? 0 : offset + 1,
    end: offset + pageItems.length,
    total: items.length,
  };
}

/** Splits an ordered list at day changes without reordering it. */
export function groupActivityByDay(
  jobs: QueueJob[],
  today: string,
): Array<{ day: string; jobs: QueueJob[] }> {
  const groups: Array<{ day: string; jobs: QueueJob[] }> = [];
  for (const job of jobs) {
    const day = activityDayForJob(job, today);
    const last = groups.at(-1);
    if (last?.day === day) last.jobs.push(job);
    else groups.push({ day, jobs: [job] });
  }
  return groups;
}

/** The day to offer when `day` is empty: the one before it, else the latest. */
export function nearestDay(
  days: ReadonlySet<string>,
  day: string,
): string | null {
  const others = [...days].filter((candidate) => candidate !== day).sort();
  return (
    others.filter((candidate) => candidate < day).at(-1) ??
    others.at(-1) ??
    null
  );
}

export function reprocessingModels(
  models: ModelDescriptor[],
): ModelDescriptor[] {
  return models.filter(
    (model) =>
      ["ready", "installed", "unloaded"].includes(model.status) &&
      modelSupportsReprocessing(model),
  );
}

export function preferredReprocessingModelId(
  models: ModelDescriptor[],
  selectedModelId: string,
): string {
  const available = reprocessingModels(models);
  const sonioxAsync = available.find((model) => model.id === "soniox-async-v5");
  if (sonioxAsync) return sonioxAsync.id;
  return available.some((model) => model.id === selectedModelId)
    ? selectedModelId
    : (available[0]?.id ?? "");
}

export function canSkip(job: QueueJob): boolean {
  return ["pending", "failed", "cancelled"].includes(job.status);
}

export const canRetry = isReprocessableActivityJob;

/** Why the next waiting job cannot start by hand, or null when it can. */
export function processNextBlocker(
  queue: Pick<QueueSnapshot, "pending_count" | "running_count">,
  canProcessTranscription: boolean,
): string | null {
  if (queue.running_count > 0) return "A transcription is already running";
  if (queue.pending_count === 0) return "Nothing is waiting";
  if (!canProcessTranscription) return "Transcription is off or has no model";
  return null;
}

/** One short line for the page header. */
export function activitySummary(
  queue: Pick<QueueSnapshot, "jobs" | "pending_count" | "running_count">,
): string {
  const attention = queue.jobs.filter(needsAttention).length;
  return [
    queue.pending_count > 0
      ? `${queue.pending_count} waiting`
      : queue.running_count > 0
        ? `${queue.running_count} running`
        : "",
    attention > 0
      ? `${attention} ${attention === 1 ? "needs" : "need"} attention`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The transcript file a job writes, which also identifies its saved text. */
export function transcriptPathForJob(job: QueueJob): string | null {
  return queueJobSidecarPath(job.audio_path, "completed");
}

export function transcriptForJob(
  job: QueueJob,
  transcripts: readonly RecentTranscript[],
): RecentTranscript | undefined {
  const path = transcriptPathForJob(job);
  return transcripts.find(
    (entry) =>
      entry.transcript_path === path || entry.audio_path === job.audio_path,
  );
}
