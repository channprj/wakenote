import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import type { TranscriptNotice } from "@/components/transcripts/TranscriptNotices";
import { reportNotice } from "@/components/transcripts/use-transcript-actions";
import { errorMessage, reportError } from "@/hooks/use-app-snapshot";
import { useLlmReportRuns } from "@/hooks/use-llm-report-runs";
import { isActiveLlmReportRun, mergeLlmReportRun } from "@/lib/llm-report-runs";
import { reportKindLabel } from "@/lib/report-text";
import {
  cancelLlmReport,
  meetingDetail,
  startLlmReport,
} from "@/lib/tauri-client";
import type { LlmReportKind, LlmReportRunSnapshot } from "@/lib/types";
import { meetingReportEntries } from "./meeting-report";

/** What the app has to provide for reports on meetings. */
export interface MeetingReportAccess {
  /** Why the provider of each kind cannot run, or null when it can. */
  blockers: Readonly<Record<LlmReportKind, string | null>>;
  /** Shows one report, or all of them. */
  onOpen: (runId?: string) => void;
  /** Leads to where a provider is set up. */
  onOpenSettings: () => void;
}

export interface MeetingReportState {
  notices: readonly TranscriptNotice[];
  /** A summary of this meeting waits or is being written. */
  running: boolean;
}

/** The reports of one kind on one meeting. */
export interface MeetingReportRuns {
  newest?: LlmReportRunSnapshot;
  /** The newest one that was written. */
  finished?: LlmReportRunSnapshot;
  /** One that waits or is being written. */
  unfinished?: LlmReportRunSnapshot;
}

export type MeetingReports = Readonly<Record<LlmReportKind, MeetingReportRuns>>;

const NO_REPORTS: MeetingReports = { summary: {}, detailed_report: {} };

/** Kept while the app is open. */
export const meetingReportsPlace = {
  /** Shown until the runs are listed again. */
  runs: [] as readonly LlmReportRunSnapshot[],
  /** Runs whose notice was closed. */
  dismissed: new Set<string>(),
};

const appOpenedAt = Date.now();

/** Starts reports on meetings and says how each one is doing. */
export function useMeetingReports(access: MeetingReportAccess | undefined) {
  const { runs, loading, error } = useLlmReportRuns();
  const [, dismissedChanged] = useReducer((count: number) => count + 1, 0);
  const [pageOpenedAt] = useState(Date.now);
  /** What was asked for without a provider for it. */
  const [refused, setRefused] = useState<{
    id: string;
    kind: LlmReportKind;
  } | null>(null);
  const [failure, setFailure] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const starting = useRef(false);

  const listed = !loading && error === null;
  useEffect(() => {
    if (listed) meetingReportsPlace.runs = runs;
  }, [listed, runs]);
  const byMeeting = useMemo(
    () =>
      groupByMeeting(
        listed
          ? runs
          : runs.reduce(mergeLlmReportRun, [...meetingReportsPlace.runs]),
      ),
    [listed, runs],
  );
  const reportsOf = useCallback(
    (id: string) => byMeeting.get(id) ?? NO_REPORTS,
    [byMeeting],
  );

  const offered = access !== undefined;
  const summary = access?.blockers.summary ?? null;
  const detailed_report = access?.blockers.detailed_report ?? null;
  const blockers = useMemo(
    () => ({ summary, detailed_report }),
    [detailed_report, summary],
  );

  const onReport = async (id: string, kind: LlmReportKind) => {
    if (starting.current || reportsOf(id)[kind].unfinished) return;
    setFailure(null);
    const blocked = blockers[kind] !== null;
    setRefused(blocked ? { id, kind } : null);
    if (blocked) return;
    starting.current = true;
    try {
      await startReport(id, kind);
    } catch (cause) {
      setFailure({ id, message: errorMessage(cause) });
    } finally {
      starting.current = false;
    }
  };

  /** Lines up a summary of each meeting. Resolves to those without one. */
  const summarizeAll = async (ids: readonly string[]): Promise<string[]> => {
    if (starting.current || !access) return [...ids];
    if (summary) {
      toast.error("No provider is set up for summaries", {
        description: `${summary}.`,
        action: { label: "Open settings", onClick: access.onOpenSettings },
      });
      return [...ids];
    }
    starting.current = true;
    let started = 0;
    let silent = 0;
    let reason = "";
    const failed: string[] = [];
    for (const id of ids) {
      try {
        if (await startReport(id, "summary")) started += 1;
        else silent += 1;
      } catch (cause) {
        failed.push(id);
        reason = errorMessage(cause);
      }
    }
    starting.current = false;
    const description =
      [
        silent > 0 &&
          `${counted(silent, "meeting has", "meetings have")} no speech.`,
        failed.length > 0 &&
          `${counted(failed.length, "meeting", "meetings")} could not be summarized. ${reason}`,
      ]
        .filter(Boolean)
        .join(" ") || undefined;
    if (started === 0) {
      toast.error("No summary was started", { description });
    } else {
      toast(`${counted(started, "summary", "summaries")} started`, {
        description,
        action: { label: "Open reports", onClick: () => access.onOpen() },
      });
    }
    return failed;
  };

  const reportState = (id: string): MeetingReportState => {
    if (!access) return { notices: [], running: false };
    const notices: TranscriptNotice[] = [];
    const setup = refused?.id === id ? blockers[refused.kind] : null;
    if (setup) {
      notices.push({
        id: "report-setup",
        tone: "error",
        title: "No provider is set up for this report",
        detail: `${setup}.`,
        action: { label: "Open settings", onSelect: access.onOpenSettings },
        onDismiss: () => setRefused(null),
      });
    }
    if (failure?.id === id) {
      notices.push({
        id: "report-failure",
        tone: "error",
        title: "Could not start the report",
        detail: failure.message,
        onDismiss: () => setFailure(null),
      });
    }
    const reports = reportsOf(id);
    for (const { newest: run } of [reports.summary, reports.detailed_report]) {
      if (!run || meetingReportsPlace.dismissed.has(run.run_id)) continue;
      const notice = runNotice(run, pageOpenedAt, access.onOpen, () => {
        meetingReportsPlace.dismissed.add(run.run_id);
        dismissedChanged();
      });
      if (notice) notices.push(notice);
    }
    return { notices, running: reports.summary.unfinished !== undefined };
  };

  return { offered, blockers, reportsOf, onReport, summarizeAll, reportState };
}

/** False when nothing was said in the meeting. */
async function startReport(id: string, kind: LlmReportKind): Promise<boolean> {
  // Read again, because the transcript is also a file people can edit.
  const detail = await meetingDetail(id);
  const transcripts = meetingReportEntries(detail);
  if (transcripts.length === 0) return false;
  const meeting = { id, title: detail.record.title };
  await startLlmReport({ kind, transcripts, meeting });
  return true;
}

/** `runs` begin with the newest. */
function groupByMeeting(runs: readonly LlmReportRunSnapshot[]) {
  const found = new Map<string, Record<LlmReportKind, MeetingReportRuns>>();
  for (const run of runs) {
    if (!run.meeting) continue;
    const { id } = run.meeting;
    const reports = found.get(id) ?? { summary: {}, detailed_report: {} };
    found.set(id, reports);
    const ofKind = reports[run.kind];
    ofKind.newest ??= run;
    if (run.status === "completed") ofKind.finished ??= run;
    if (isActiveLlmReportRun(run)) ofKind.unfinished ??= run;
  }
  return found;
}

/**
 * What the open meeting says about its newest report of a kind: how it is
 * doing, that it is ready if that happened on this page, or that it failed.
 */
function runNotice(
  run: LlmReportRunSnapshot,
  pageOpenedAt: number,
  onOpen: (runId: string) => void,
  onDismiss: () => void,
): TranscriptNotice | null {
  const id = `report-${run.kind}`;
  const notice = { ...reportNotice(run, onOpen, onDismiss), id };
  const endedAt = Date.parse(run.finished_at ?? run.updated_at);
  const cancel = {
    label: "Cancel",
    onSelect: () => void cancelLlmReport(run.run_id).catch(reportError),
  };
  switch (run.status) {
    case "queued":
      return {
        ...notice,
        title: `${reportKindLabel(run.kind)} is waiting`,
        detail: "It starts when the report before it is done.",
        action: cancel,
      };
    case "running":
      return { ...notice, action: cancel };
    case "stopping":
      return { ...notice, action: undefined };
    case "completed":
      if (endedAt < pageOpenedAt) return null;
      // The header leads to the summary.
      return run.kind === "summary" ? { ...notice, action: undefined } : notice;
    case "failed":
      if (endedAt < appOpenedAt) return null;
      return {
        ...notice,
        action: {
          label: "Show details",
          onSelect: () => onOpen(run.run_id),
        },
      };
    case "cancelled":
      return null;
  }
}

function counted(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}
