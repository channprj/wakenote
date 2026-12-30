import { useCallback, useMemo, useReducer, useRef, useState } from "react";
import type { TranscriptNotice } from "@/components/transcripts/TranscriptNotices";
import { reportNotice } from "@/components/transcripts/use-transcript-actions";
import { errorMessage } from "@/hooks/use-app-snapshot";
import { useLlmReportRuns } from "@/hooks/use-llm-report-runs";
import { isActiveLlmReportRun } from "@/lib/llm-report-runs";
import { meetingDetail, startLlmReport } from "@/lib/tauri-client";
import type { LlmReportKind, LlmReportRunSnapshot } from "@/lib/types";
import { meetingReportEntries } from "./meeting-report";

/** What the app has to provide for reports on meetings. */
export interface MeetingReportAccess {
  /** Why the provider of each kind cannot run, or null when it can. */
  blockers: Readonly<Record<LlmReportKind, string | null>>;
  onOpen: (runId: string) => void;
  /** Leads to where a provider is set up. */
  onOpenSettings: () => void;
}

export interface MeetingReportState {
  notices: readonly TranscriptNotice[];
  /** A report on this meeting is being written. */
  running: boolean;
}

/**
 * The last run of each meeting as it was last seen, kept while the app is open.
 * The page shows it at once, before the list of runs is loaded.
 */
export const meetingReportRuns = new Map<string, LlmReportRunSnapshot>();

/** Starts reports on meetings and says how each one is doing. */
export function useMeetingReports(access: MeetingReportAccess | undefined) {
  const { activeRun, runs } = useLlmReportRuns();
  const [, runsChanged] = useReducer((count: number) => count + 1, 0);
  /** What was asked for while it could not start. */
  const [refused, setRefused] = useState<{
    id: string;
    kind: LlmReportKind;
    /** The report that was in the way. */
    waitingFor: string | undefined;
  } | null>(null);
  const [failure, setFailure] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const starting = useRef(false);

  const offered = access !== undefined;
  const summaryBlocked = access?.blockers.summary ?? null;
  const detailedBlocked = access?.blockers.detailed_report ?? null;
  const activeRunId = activeRun?.run_id;
  const blockers = useMemo(() => {
    const running = activeRunId ? "A report is already running" : null;
    return {
      summary: summaryBlocked ?? running,
      detailed_report: detailedBlocked ?? running,
    };
  }, [activeRunId, detailedBlocked, summaryBlocked]);

  const onReport = useCallback(
    async (id: string, kind: LlmReportKind) => {
      if (starting.current) return;
      setFailure(null);
      const blocked = blockers[kind] !== null;
      setRefused(blocked ? { id, kind, waitingFor: activeRunId } : null);
      if (blocked) return;
      starting.current = true;
      try {
        // Read again, because the transcript is also a file people can edit.
        const detail = await meetingDetail(id);
        const transcripts = meetingReportEntries(detail);
        if (transcripts.length === 0) return;
        const meeting = { id, title: detail.record.title };
        const run = await startLlmReport({ kind, transcripts, meeting });
        meetingReportRuns.set(id, run);
        runsChanged();
      } catch (cause) {
        setFailure({ id, message: errorMessage(cause) });
      } finally {
        starting.current = false;
      }
    },
    [activeRunId, blockers],
  );

  const reportState = (id: string): MeetingReportState => {
    if (!access) return { notices: [], running: false };
    const known = meetingReportRuns.get(id);
    const run = runs.find((one) => one.run_id === known?.run_id) ?? known;
    if (run) meetingReportRuns.set(id, run);
    const notices: TranscriptNotice[] = [];
    if (refused?.id === id) {
      const setup = access.blockers[refused.kind];
      if (setup) {
        notices.push({
          id: "report-setup",
          tone: "error",
          title: "No provider is set up for this report",
          detail: `${setup}.`,
          action: { label: "Open settings", onSelect: access.onOpenSettings },
          onDismiss: () => setRefused(null),
        });
      } else if (activeRunId && activeRunId === refused.waitingFor) {
        notices.push({
          id: "report-waiting",
          tone: "progress",
          title: "Another report is being written",
          detail: "Wait for it to finish, or cancel it.",
          action: {
            label: "Open report",
            onSelect: () => access.onOpen(activeRunId),
          },
          onDismiss: () => setRefused(null),
        });
      }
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
    if (run) {
      notices.push(
        reportNotice(run, access.onOpen, () => {
          meetingReportRuns.delete(id);
          runsChanged();
        }),
      );
    }
    return { notices, running: run ? isActiveLlmReportRun(run) : false };
  };

  return { offered, blockers, onReport, reportState };
}
