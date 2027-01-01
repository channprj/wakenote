import {
  FolderOpenIcon,
  PauseIcon,
  PlayIcon,
  RotateCwIcon,
  Trash2Icon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { t } from "@/i18n";
import { showInFileManagerLabel } from "@/lib/primary-modifier";
import { backendText } from "@/i18n/backend";
import { activityIssue, activityReason } from "@/lib/activity-attention";
import {
  ACTIVITY_KIND_LABELS,
  activityKindForJob,
  canRetry,
  recordingTime,
  transcriptForJob,
} from "@/lib/activity-queue";
import { formatClock } from "@/lib/meeting-progress";
import { loadTranscriptsForDay } from "@/lib/tauri-client";
import {
  formatLocalTimestamp,
  queueJobSidecarPath,
} from "@/lib/transcript-history";
import type { QueueJob } from "@/lib/types";
import type { ActivityRowProps } from "./ActivityRow";
import { useAudioLength } from "./use-audio-length";

/** Everything known about one recording, under its row. */
export function ActivityDetails({
  job,
  dayText,
  text,
  modelLabel,
  playing,
  actions,
}: ActivityRowProps) {
  const attention = dayText !== undefined;
  const reason = activityReason(job);
  const issue = activityIssue(job);
  const { day, time } = recordingTime(job);
  const length = useAudioLength(job.audio_discarded ? null : job.audio_path);
  const sidecar = queueJobSidecarPath(job.audio_path, job.status);
  const happenedAt = issue?.occurred_at
    ? formatLocalTimestamp(issue.occurred_at)
    : "";
  const raw = issue?.message ?? job.error?.trim();
  const message = raw && backendText(raw);
  return (
    <div className="space-y-4 pt-1 pr-3 pb-4 pl-10">
      {job.status === "completed" ? (
        <JobTranscript job={job} known={text} />
      ) : null}
      {reason && !attention && reason.fix ? (
        <p className="max-w-[68ch] text-sm prose-text">
          {reason.title}. {reason.fix}
        </p>
      ) : null}
      {message && message !== reason?.fix && message !== reason?.title ? (
        <p className="max-w-[68ch] rounded-md bg-muted px-3 py-2 font-mono text-xs wrap-anywhere select-text">
          {message}
        </p>
      ) : null}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1.5 text-xs">
        <Field label={t("Recorded")}>
          {[day, time].filter(Boolean).join(" ") || t("Unknown")}
        </Field>
        {length !== null ? (
          <Field label={t("Length")}>{formatClock(length * 1_000)}</Field>
        ) : null}
        {happenedAt ? (
          <Field
            label={t(job.status === "completed" ? "Finished|at" : "Stopped|at")}
          >
            {happenedAt}
          </Field>
        ) : null}
        <Field label={t("Type")}>
          {t(ACTIVITY_KIND_LABELS[activityKindForJob(job)])}
        </Field>
        <Field label={t("Model")}>{modelLabel}</Field>
        <Field label={t("Audio")}>
          {job.audio_discarded ? (
            t("Not kept, so it cannot be played or transcribed again")
          ) : (
            <FilePath path={job.audio_path} />
          )}
        </Field>
        {sidecar ? (
          <Field
            label={t(job.status === "failed" ? "Error file" : "Transcript")}
          >
            <FilePath path={sidecar} />
          </Field>
        ) : null}
      </dl>
      <div className="flex flex-wrap gap-2">
        {job.audio_discarded ? null : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => actions.play(job.id)}
          >
            {playing ? (
              <PauseIcon data-icon="inline-start" />
            ) : (
              <PlayIcon data-icon="inline-start" />
            )}
            {t(playing ? "Pause" : "Play")}
          </Button>
        )}
        {canRetry(job) && !attention ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => actions.retry(job.id)}
          >
            <RotateCwIcon data-icon="inline-start" />
            {t("Retry")}
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => actions.reveal(job.audio_path)}
        >
          <FolderOpenIcon data-icon="inline-start" />
          {t(showInFileManagerLabel())}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => actions.trash(job.id)}
        >
          <Trash2Icon data-icon="inline-start" />
          {t("Move to Trash")}
        </Button>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 tabular-nums select-text">{children}</dd>
    </>
  );
}

function FilePath({ path }: { path: string }) {
  return (
    <span className="flex items-start gap-1">
      <span className="wrap-anywhere">{path}</span>
      <CopyButton
        iconOnly
        text={path}
        label={t("Copy path")}
        size="icon-xs"
        className="-my-1.5"
      />
    </span>
  );
}

function JobTranscript({
  job,
  known,
}: {
  job: QueueJob;
  known: string | null;
}) {
  const [loaded, setLoaded] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "done" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const { day } = recordingTime(job);
  useEffect(() => {
    if (known !== null) return;
    if (day === null) {
      setState("done");
      return;
    }
    let cancelled = false;
    setState("loading");
    loadTranscriptsForDay(day).then(
      (entries) => {
        if (cancelled) return;
        setLoaded(transcriptForJob(job, entries)?.text ?? null);
        setState("done");
      },
      () => {
        if (!cancelled) setState("failed");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt, day, job, known]);

  const text = (known ?? loaded)?.trim();
  if (text) {
    return (
      <div className="flex items-start gap-2">
        <p
          aria-label={t("Transcript")}
          className="max-w-[68ch] min-w-0 text-base/6 whitespace-pre-wrap select-text prose-text"
        >
          {text}
        </p>
        <CopyButton
          iconOnly
          text={text}
          label={t("Copy transcript")}
          className="-mt-0.5"
        />
      </div>
    );
  }
  if (state === "failed") {
    return (
      <p role="alert" className="flex items-center gap-2 text-sm">
        {t("The transcript could not be loaded.")}
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => setAttempt((current) => current + 1)}
        >
          {t("Try again")}
        </Button>
      </p>
    );
  }
  return (
    <p className="text-sm text-muted-foreground">
      {t(
        state === "loading"
          ? "Loading the transcript…"
          : "No transcript text is saved for this recording.",
      )}
    </p>
  );
}
