import type {
  QueueIssueCode,
  QueueJob,
  QueueJobIssue,
  QueueJobStatus,
} from "./types";

export const ACTIVITY_WARNING_WINDOW_MS = 10 * 60 * 1_000;

export interface ActivityAttention {
  tone: "warning" | "danger";
  count: number;
  message: string;
  nextExpiryAt: number | null;
}

const LEGACY_FAILURE = "Transcription failed";

function legacyIssue(
  code: QueueIssueCode,
  message: string,
  severity: "warning" | "error",
): QueueJobIssue {
  return { severity, code, message, occurred_at: null };
}

export function activityIssue(job: QueueJob): QueueJobIssue | null {
  if (job.issue) {
    return job.issue;
  }

  if (job.status === "failed") {
    const message = job.error?.trim() || LEGACY_FAILURE;
    if (message === "No speech detected") {
      return legacyIssue("no_speech", message, "warning");
    }
    if (message.endsWith("returned an empty transcript")) {
      return legacyIssue("empty_transcript", message, "warning");
    }
    return legacyIssue("unknown", message, "error");
  }

  if (job.status === "cancelled") {
    return legacyIssue(
      "cancelled",
      job.error?.trim() || "Cancelled",
      "warning",
    );
  }
  if (job.status === "skipped") {
    return legacyIssue("skipped", job.error?.trim() || "Skipped", "warning");
  }

  return null;
}

export function isActivityAttentionOutcome(job: QueueJob): boolean {
  if (["failed", "cancelled", "skipped"].includes(job.status)) {
    return true;
  }
  return (
    job.status === "completed" && activityIssue(job)?.severity === "warning"
  );
}

/**
 * An unresolved outcome the person did not choose. Cancelling and skipping are
 * their own decisions, so those only stay in the history.
 */
export function needsAttention(job: QueueJob): boolean {
  if (job.is_read === true) return false;
  return (
    job.status === "failed" ||
    (job.status === "completed" && activityIssue(job)?.severity === "warning")
  );
}

export interface ActivityReason {
  /** What happened, in plain words. */
  title: string;
  /** What to do about it. */
  fix: string | null;
}

const reasons: Record<QueueIssueCode, ActivityReason> = {
  empty_transcript: {
    title: "The model returned no text",
    fix: "Play the recording, then retry with another model.",
  },
  no_speech: {
    title: "No speech was found",
    fix: "Play the recording to check it.",
  },
  low_confidence: {
    title: "The transcript may be inaccurate",
    fix: "Check the text, or reprocess with another model.",
  },
  transcript_artifact: {
    title: "The transcript may contain invented text",
    fix: "Check the text, or reprocess with another model.",
  },
  authentication: {
    title: "The provider rejected the API key",
    fix: "Update the key in Settings, then retry.",
  },
  billing_limit: {
    title: "The provider account reached its spending limit",
    fix: "Raise the limit, or reprocess with another model.",
  },
  rate_limit: {
    title: "The provider received too many requests",
    fix: "Wait a minute, then retry.",
  },
  provider: {
    title: "The provider could not finish the request",
    fix: "Retry, or reprocess with another model.",
  },
  transport: {
    title: "The connection to the provider failed",
    fix: "Check the network, then retry.",
  },
  invalid_response: {
    title: "The provider sent an unreadable answer",
    fix: "Retry, or reprocess with another model.",
  },
  model: {
    title: "The model is not ready",
    fix: "Download it in Settings, or reprocess with another model.",
  },
  audio_decode: {
    title: "The recording could not be read",
    fix: "Show it in Finder and check that it plays.",
  },
  local_io: {
    title: "A file could not be read or saved",
    fix: "Check the save folder and free disk space, then retry.",
  },
  cancelled: { title: "Cancelled", fix: null },
  skipped: { title: "Skipped", fix: null },
  unknown: {
    title: "The transcription failed",
    fix: "Retry, or reprocess with another model.",
  },
};

export function activityReason(job: QueueJob): ActivityReason | null {
  const issue = activityIssue(job);
  if (!issue) return null;
  const reason = reasons[issue.code] ?? reasons.unknown;
  // Without a known cause, the backend's own words say the most.
  return reason === reasons.unknown && issue.message !== LEGACY_FAILURE
    ? { title: reason.title, fix: issue.message }
    : reason;
}

export function isReprocessableActivityStatus(status: QueueJobStatus): boolean {
  return ["completed", "failed", "cancelled", "skipped"].includes(status);
}

export function isReprocessableActivityJob(job: QueueJob): boolean {
  return !job.audio_discarded && isReprocessableActivityStatus(job.status);
}

export function isRecentUnreadWarning(job: QueueJob, nowMs: number): boolean {
  const issue = activityIssue(job);
  if (job.is_read === true || issue?.severity !== "warning") {
    return false;
  }

  const occurredAt = Date.parse(issue.occurred_at ?? "");
  if (!Number.isFinite(occurredAt)) {
    return false;
  }
  const age = nowMs - occurredAt;
  return age >= 0 && age < ACTIVITY_WARNING_WINDOW_MS;
}

export function activityAttentionAt(
  jobs: QueueJob[],
  nowMs: number,
): ActivityAttention | null {
  const unreadIssues = jobs
    .filter(needsAttention)
    .map((job) => ({ job, issue: activityIssue(job) }))
    .filter(
      (entry): entry is { job: QueueJob; issue: QueueJobIssue } =>
        entry.issue !== null,
    );
  const errorCount = unreadIssues.filter(
    ({ issue }) => issue.severity === "error",
  ).length;
  if (errorCount > 0) {
    return {
      tone: "danger",
      count: errorCount,
      message: `${errorCount} transcription ${errorCount === 1 ? "job needs" : "jobs need"} attention`,
      nextExpiryAt: null,
    };
  }

  const warnings = unreadIssues.filter(({ job }) =>
    isRecentUnreadWarning(job, nowMs),
  );
  if (warnings.length === 0) {
    return null;
  }

  const expiries = warnings
    .map(
      ({ issue }) =>
        Date.parse(issue.occurred_at ?? "") + ACTIVITY_WARNING_WINDOW_MS,
    )
    .filter(Number.isFinite);
  return {
    tone: "warning",
    count: warnings.length,
    message: `${warnings.length} transcription ${warnings.length === 1 ? "warning needs" : "warnings need"} review`,
    nextExpiryAt: Math.min(...expiries),
  };
}

export function countUnreadActivityOutcomes(jobs: QueueJob[]): number {
  return jobs.filter(
    (job) => job.is_read !== true && isActivityAttentionOutcome(job),
  ).length;
}

export function activityIssueCounts(jobs: QueueJob[]): {
  warning: number;
  error: number;
} {
  return jobs.reduce(
    (counts, job) => {
      if (!isActivityAttentionOutcome(job)) {
        return counts;
      }
      const issue = activityIssue(job);
      if (issue) {
        counts[issue.severity] += 1;
      }
      return counts;
    },
    { warning: 0, error: 0 },
  );
}
