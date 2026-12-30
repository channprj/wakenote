import { useCallback, useRef, useState } from "react";
import { errorMessage, reportError } from "@/hooks/use-app-snapshot";
import { useLlmReportRuns } from "@/hooks/use-llm-report-runs";
import {
  type AudioMergeUiState,
  nextAudioMergeProgress,
} from "@/lib/audio-merge";
import { isActiveLlmReportRun } from "@/lib/llm-report-runs";
import {
  exportAllTranscriptDays,
  exportTranscriptDay,
  mergeTranscriptAudio,
  openTranscriptFolder,
  regenerateTranscript,
  startLlmReport,
  trashTranscripts,
} from "@/lib/tauri-client";
import type {
  AudioMergeStage,
  LlmReportKind,
  LlmReportRunSnapshot,
  RecentTranscript,
  TranscriptExportResult,
} from "@/lib/types";
import { formatLocalDay } from "../DatePagePicker";
import type { TranscriptNotice } from "./TranscriptNotices";
import type { TranscriptDays } from "./use-transcript-days";

type Entries = readonly RecentTranscript[];

type ExportState =
  | { status: "running"; day: string | null }
  | { status: "saved"; result: TranscriptExportResult }
  | { status: "failed"; message: string };

type TrashState =
  | { status: "running"; count: number }
  | { status: "failed"; count: number; message: string };

/** Recordings sent back to the queue; each leaves `waiting` when it settles. */
interface Regeneration {
  total: number;
  modelLabel: string;
  waiting: ReadonlySet<string>;
  failures: readonly string[];
}

const REPORT_LABEL: Record<LlmReportKind, string> = {
  summary: "Summary",
  detailed_report: "Detailed report",
};

const MERGE_STAGE_LABEL: Record<AudioMergeStage, string> = {
  preparing: "Preparing",
  converting: "Converting",
  combining: "Combining",
  encoding: "Encoding M4A",
  saved: "Saved",
};

/** Everything that acts on transcripts, with what to show about each action. */
export function useTranscriptActions(
  { refreshDay, refreshDays, removeEntries }: TranscriptDays,
  onOpenReports?: (runId: string) => void,
) {
  const { activeRun, runs } = useLlmReportRuns();
  const [exporting, setExporting] = useState<ExportState | null>(null);
  const [merge, setMerge] = useState<AudioMergeUiState>({ status: "idle" });
  const [trash, setTrash] = useState<TrashState | null>(null);
  const [regeneration, setRegeneration] = useState<Regeneration | null>(null);
  const [startedRunId, setStartedRunId] = useState<string | null>(null);
  const [reportFailure, setReportFailure] = useState<string | null>(null);
  const trashRunning = useRef(false);

  const openFolder = useCallback((path: string) => {
    openTranscriptFolder(path).catch(reportError);
  }, []);

  const exportDays = useCallback(async (day: string | null) => {
    setExporting({ status: "running", day });
    try {
      const result = await (day
        ? exportTranscriptDay(day)
        : exportAllTranscriptDays());
      setExporting(result ? { status: "saved", result } : null);
    } catch (caught) {
      setExporting({ status: "failed", message: errorMessage(caught) });
    }
  }, []);

  const mergeAudio = useCallback(async (entries: Entries) => {
    let operation_id = "merge-pending";
    try {
      const result = await mergeTranscriptAudio(entries, (progress) => {
        operation_id = progress.operation_id;
        setMerge((state) => nextAudioMergeProgress(state, progress));
      });
      if (result) setMerge({ status: "saved", ...result });
    } catch (caught) {
      const message = errorMessage(caught);
      setMerge({ status: "error", operation_id, message });
    }
  }, []);

  const moveToTrash = useCallback(
    async (entries: Entries): Promise<ReadonlySet<string>> => {
      if (entries.length === 0 || trashRunning.current) return new Set();
      trashRunning.current = true;
      setTrash({ status: "running", count: entries.length });
      try {
        const outcome = await trashTranscripts(entries);
        const removed = new Set(outcome.removed_transcript_paths);
        if (removed.size > 0) {
          removeEntries(removed);
          for (const day of recordedDays(
            entries.filter((entry) => removed.has(entry.transcript_path)),
          )) {
            void refreshDay(day);
          }
          void refreshDays();
        }
        const { failures } = outcome;
        setTrash(
          failures.length > 0
            ? {
                status: "failed",
                count: failures.length,
                message: failures[0].error,
              }
            : null,
        );
        return removed;
      } catch (caught) {
        setTrash({
          status: "failed",
          count: entries.length,
          message: errorMessage(caught),
        });
        return new Set();
      } finally {
        trashRunning.current = false;
      }
    },
    [refreshDay, refreshDays, removeEntries],
  );

  const settleRegeneration = useCallback(
    (audioPath: string | null, failure?: string) => {
      setRegeneration((state) => {
        if (!state || !audioPath || !state.waiting.has(audioPath)) return state;
        const waiting = new Set(state.waiting);
        waiting.delete(audioPath);
        const failures = failure
          ? [...state.failures, failure]
          : state.failures;
        return waiting.size === 0 && failures.length === 0
          ? null
          : { ...state, waiting, failures };
      });
    },
    [],
  );

  const regenerate = useCallback(
    async (entries: Entries, modelId: string, modelLabel: string) => {
      const targets = entries.filter((entry) => entry.audio_path);
      if (targets.length === 0) return;
      setRegeneration((state) => {
        const waiting = new Set(state?.waiting);
        for (const entry of targets) waiting.add(entry.audio_path as string);
        return { total: waiting.size, modelLabel, waiting, failures: [] };
      });
      for (const { audio_path } of targets) {
        try {
          await regenerateTranscript(audio_path as string, modelId);
        } catch (caught) {
          settleRegeneration(audio_path, errorMessage(caught));
        }
      }
      for (const day of recordedDays(targets)) void refreshDay(day, "download");
      void refreshDays();
    },
    [refreshDay, refreshDays, settleRegeneration],
  );

  const generateReport = useCallback(
    async (entries: Entries, kind: LlmReportKind) => {
      if (entries.length === 0) return;
      setReportFailure(null);
      try {
        const run = await startLlmReport({ kind, transcripts: [...entries] });
        setStartedRunId(run.run_id);
      } catch (caught) {
        setReportFailure(errorMessage(caught));
      }
    },
    [],
  );

  // The report asked for here can wait behind another one.
  const shownRun =
    runs.find((run) => run.run_id === startedRunId) ?? activeRun ?? null;

  const notices: TranscriptNotice[] = [];
  if (exporting) {
    notices.push(exportNotice(exporting, openFolder, () => setExporting(null)));
  }
  if (merge.status !== "idle") {
    notices.push(
      mergeNotice(merge, openFolder, () => setMerge({ status: "idle" })),
    );
  }
  if (trash) notices.push(trashNotice(trash, () => setTrash(null)));
  if (regeneration) {
    notices.push(regenerationNotice(regeneration, () => setRegeneration(null)));
  }
  if (reportFailure) {
    notices.push({
      id: "report-failure",
      tone: "error",
      title: "Could not start the report",
      detail: reportFailure,
      onDismiss: () => setReportFailure(null),
    });
  }
  if (shownRun) {
    notices.push(
      reportNotice(shownRun, onOpenReports, () => setStartedRunId(null)),
    );
  }

  return {
    notices,
    exportRunning: exporting?.status === "running",
    mergeRunning: merge.status === "running",
    trashRunning: trash?.status === "running",
    openFolder,
    exportDays,
    mergeAudio,
    moveToTrash,
    regenerate,
    settleRegeneration,
    generateReport,
  };
}

function recordedDays(entries: Entries): Set<string> {
  return new Set(
    entries.map((entry) => formatLocalDay(new Date(entry.recorded_at))),
  );
}

function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function exportNotice(
  state: ExportState,
  onOpenFolder: (path: string) => void,
  onDismiss: () => void,
): TranscriptNotice {
  const id = "export";
  switch (state.status) {
    case "running":
      return {
        id,
        tone: "progress",
        title: state.day
          ? `Exporting ${state.day}`
          : "Exporting every day with transcripts",
      };
    case "saved": {
      const { destination_path, day_count, transcript_count } = state.result;
      return {
        id,
        tone: "success",
        title: `Exported ${counted(transcript_count, "transcript")} across ${counted(day_count, "day")}`,
        action: {
          label: "Show in Finder",
          onSelect: () => onOpenFolder(destination_path),
        },
        onDismiss,
      };
    }
    case "failed":
      return {
        id,
        tone: "error",
        title: "Could not export the transcripts",
        detail: state.message,
        onDismiss,
      };
  }
}

function mergeNotice(
  state: Exclude<AudioMergeUiState, { status: "idle" }>,
  onOpenFolder: (path: string) => void,
  onDismiss: () => void,
): TranscriptNotice {
  const id = "merge";
  switch (state.status) {
    case "running":
      return {
        id,
        tone: "progress",
        title: "Merging audio",
        detail: [
          `${state.percent}%`,
          MERGE_STAGE_LABEL[state.stage],
          `${state.completed_inputs} of ${state.total_inputs} files`,
          state.current_input_label,
        ]
          .filter(Boolean)
          .join(" · "),
        percent: state.percent,
      };
    case "saved":
      return {
        id,
        tone: "success",
        title: `Merged ${counted(state.input_count, "recording")}`,
        detail: state.destination_path,
        action: {
          label: "Show in Finder",
          onSelect: () => onOpenFolder(state.destination_path),
        },
        onDismiss,
      };
    case "error":
      return {
        id,
        tone: "error",
        title: "Could not merge the audio",
        detail: state.message,
        onDismiss,
      };
  }
}

function trashNotice(
  state: TrashState,
  onDismiss: () => void,
): TranscriptNotice {
  return state.status === "running"
    ? {
        id: "trash",
        tone: "progress",
        title: `Moving ${counted(state.count, "transcript")} to Trash`,
      }
    : {
        id: "trash",
        tone: "error",
        title: `${counted(state.count, "transcript")} could not be moved to Trash`,
        detail: state.message,
        onDismiss,
      };
}

function regenerationNotice(
  { total, modelLabel, waiting, failures }: Regeneration,
  onDismiss: () => void,
): TranscriptNotice {
  if (waiting.size > 0) {
    const settled = total - waiting.size;
    return {
      id: "regeneration",
      tone: "progress",
      title: `Transcribing ${counted(total, "recording")} again`,
      detail: `${settled} of ${total} done · ${modelLabel} · The text returns here when it is ready.`,
      percent: (settled / total) * 100,
      onDismiss,
    };
  }
  return {
    id: "regeneration",
    tone: "error",
    title: `${counted(failures.length, "recording")} could not be transcribed again`,
    detail: failures[0],
    onDismiss,
  };
}

/** How a report is doing, with the way to it. */
export function reportNotice(
  run: LlmReportRunSnapshot,
  onOpenReports: ((runId: string) => void) | undefined,
  onDismiss: () => void,
): TranscriptNotice {
  const active = isActiveLlmReportRun(run);
  const waiting = run.status === "queued";
  const completed = run.status === "completed";
  const label = REPORT_LABEL[run.kind];
  return {
    id: "report",
    tone: waiting
      ? "waiting"
      : active
        ? "progress"
        : completed
          ? "success"
          : "error",
    title: waiting
      ? `${label} is waiting`
      : active
        ? `${label} in progress`
        : completed
          ? `${label} is ready`
          : `${label} ${run.status === "cancelled" ? "was canceled" : "failed"}`,
    detail: waiting
      ? "It starts when the report before it is done."
      : active
        ? [
            run.iteration > 0
              ? `Pass ${run.iteration} of ${run.max_iterations}`
              : "Preparing",
            run.message,
          ].join(" · ")
        : run.status === "failed"
          ? (run.error ?? run.message)
          : undefined,
    action: onOpenReports && {
      label: run.kind === "summary" ? "Open summary" : "Open report",
      onSelect: () => onOpenReports(run.run_id),
    },
    onDismiss: active ? undefined : onDismiss,
  };
}
