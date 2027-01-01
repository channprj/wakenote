import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { forgetScroll } from "../hooks/use-kept-scroll";
import { useListVisibility } from "../hooks/use-list-visibility";
import { useLlmReportRuns } from "../hooks/use-llm-report-runs";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import {
  isListVisibilityTargetHidden,
  projectListItems,
  reportListVisibilityTarget,
} from "../lib/list-visibility";
import {
  combineReportEntries,
  type ReportListEntry,
} from "../lib/llm-report-runs";
import {
  cancelLlmReport,
  downloadLlmReport,
  listLlmReportHistory,
  retryLlmReport,
} from "../lib/tauri-client";
import type { TextRoute } from "../lib/text-route";
import type { LlmReportHistoryItem, LlmReportKind } from "../lib/types";
import { INITIAL_LIST_STATE, ReportHistoryView } from "./ReportHistoryView";
import { startInView } from "./meetings/passage";
import {
  type ReportActions,
  type RunBlockers,
  runBlocker,
} from "./reports/actions";
import { ReportComposer } from "./reports/ReportComposer";
import { ReportReader } from "./reports/ReportReader";
import { ReportRunView } from "./reports/ReportRunView";
import { errorMessage, useReportComposer } from "./reports/use-report-composer";
import { useReportTitles } from "./reports/use-report-titles";

const HIDDEN_TOAST = "reports-hidden";

/** Kept while the app is open, so the page comes back the way it was left. */
export const reportsPlace = {
  list: INITIAL_LIST_STATE,
  openKey: null as string | null,
  /** Stands in for the open report until the list has loaded. */
  entry: null as ReportListEntry | null,
};
/**
 * True while the page is shown. Another one that starts then takes its place
 * because its own item was pressed or a link was followed, not to come back.
 */
let onScreen = false;

/**
 * The open report. A run that has finished is found again as the report it
 * wrote, so its screen turns into the report.
 */
export function findOpenEntry(
  entries: readonly ReportListEntry[],
  key: string | null,
): ReportListEntry | null {
  if (!key) return null;
  return (
    entries.find((entry) => entry.key === key) ??
    entries.find((entry) => `run:${entry.sourceRun?.run_id}` === key) ??
    null
  );
}

export function ReportHistoryPanel({
  routes,
  maxIterations,
  onOpenIntegrationSettings,
  onOpenReportSettings,
  onOpenSourceDay,
  onOpenMeetings,
  onOpenMeeting,
  initialRunId,
  initiallyComposing,
  listRequest,
}: {
  routes: Record<LlmReportKind, TextRoute>;
  maxIterations: number;
  onOpenIntegrationSettings: () => void;
  onOpenReportSettings?: () => void;
  /** Shows the transcripts a report was written from. */
  onOpenSourceDay?: (day: string) => void;
  onOpenMeetings?: () => void;
  /** Shows the meeting a report was written from. */
  onOpenMeeting?: (id: string) => void;
  /** A run to open with: its report once it is written. */
  initialRunId?: string;
  initiallyComposing?: boolean;
  /**
   * Each new value closes the open report and shows the list. The page comes
   * back as it was left, whatever the value is by then.
   */
  listRequest?: number;
}) {
  const {
    runs,
    loading: runsLoading,
    error: runsError,
    refresh: refreshRuns,
  } = useLlmReportRuns();
  const visibility = useListVisibility();
  const [items, setItems] = useState<LlmReportHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [listState, setListState] = useState(reportsPlace.list);
  const [openKey, setOpenKey] = useState(() => {
    if (initialRunId) return `run:${initialRunId}`;
    return initiallyComposing || onScreen ? null : reportsPlace.openKey;
  });
  const [pendingRunId, setPendingRunId] = useState<string | null>(null);
  const titles = useReportTitles(items);

  if (!ready && !historyLoading && !runsLoading && !visibility.loading) {
    setReady(true);
  }

  const entries = useMemo(
    () => combineReportEntries(runs, items),
    [items, runs],
  );
  const projected = useMemo(
    () =>
      projectListItems(entries, visibility.state, reportListVisibilityTarget),
    [entries, visibility.state],
  );
  const { entry: lastEntry } = reportsPlace;
  const openEntry =
    findOpenEntry(entries, openKey) ??
    (ready || !lastEntry ? null : findOpenEntry([lastEntry], openKey));
  useLayoutEffect(() => {
    onScreen = true;
    return () => {
      onScreen = false;
    };
  }, []);
  useEffect(() => {
    const list = { ...listState, selectedKeys: new Set<string>() };
    Object.assign(reportsPlace, { list, openKey, entry: openEntry });
  }, [listState, openKey, openEntry]);

  const historyRequest = useRef(0);
  const refreshHistory = useCallback(async () => {
    const request = ++historyRequest.current;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const next = await listLlmReportHistory();
      if (request === historyRequest.current) setItems(next);
    } catch (caught) {
      if (request === historyRequest.current) {
        setHistoryError(errorMessage(caught));
      }
    } finally {
      if (request === historyRequest.current) setHistoryLoading(false);
    }
  }, []);
  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);

  // A finished run has written a report the list does not hold yet. Loading
  // starts before paint, so its screen never calls the file missing meanwhile.
  const finishedRuns = useRef(new Set<string>());
  useLayoutEffect(() => {
    const finished = runs.filter(
      (run) =>
        run.status === "completed" &&
        run.report_id &&
        !finishedRuns.current.has(run.run_id),
    );
    if (finished.length === 0) return;
    for (const run of finished) finishedRuns.current.add(run.run_id);
    void refreshHistory();
  }, [refreshHistory, runs]);

  useEffect(() => {
    if (!visibility.error) return;
    toast.error(t("Hidden reports could not be updated"), {
      description: backendText(visibility.error),
    });
  }, [visibility.error]);
  // Undo acts on this screen's list, so the offer ends with the screen.
  useEffect(() => () => void toast.dismiss(HIDDEN_TOAST), []);

  const bodyRef = useRef<HTMLDivElement>(null);
  /** The report on screen, or the one that was. */
  const lastKey = useRef<string | null>(null);
  const readerKey = openEntry?.key ?? null;
  const back = useCallback(() => setOpenKey(null), []);
  useLayoutEffect(() => {
    if (readerKey) lastKey.current = readerKey;
    const body = bodyRef.current;
    if (readerKey || !body || !ready) return;
    const opened = [
      ...body.querySelectorAll<HTMLElement>('[data-slot="report-row"]'),
    ]
      .find((row) => row.dataset.key === lastKey.current)
      ?.querySelector<HTMLElement>('[data-slot="report-open"]');
    // Scrolls only to a row that the restored position leaves out.
    if (opened) opened.focus();
    else startInView(body, '[data-slot="report-row"]');
  }, [readerKey, ready]);

  const openStartedRun = useCallback(
    (runId: string) => {
      setOpenKey(`run:${runId}`);
      // The new run is listed at the top.
      forgetScroll("reports");
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
      void refreshRuns();
    },
    [refreshRuns],
  );
  const composer = useReportComposer(openStartedRun);
  const { show: showComposer } = composer;
  useEffect(() => {
    if (initiallyComposing) showComposer();
  }, [initiallyComposing, showComposer]);

  const answeredRequest = useRef(listRequest);
  const { setOpen: setComposerOpen, submitting } = composer;
  useEffect(() => {
    if (answeredRequest.current === listRequest) return;
    answeredRequest.current = listRequest;
    back();
    if (!submitting) setComposerOpen(false);
  }, [back, listRequest, setComposerOpen, submitting]);

  const { setTargetsHidden } = visibility;
  const openIntegrationsRef = useRef(onOpenIntegrationSettings);
  const openSourceDayRef = useRef(onOpenSourceDay);
  const openMeetingRef = useRef(onOpenMeeting);
  useEffect(() => {
    openIntegrationsRef.current = onOpenIntegrationSettings;
    openSourceDayRef.current = onOpenSourceDay;
    openMeetingRef.current = onOpenMeeting;
  });
  const canOpenSourceDay = onOpenSourceDay !== undefined;
  const canOpenMeeting = onOpenMeeting !== undefined;

  const actions = useMemo<ReportActions>(() => {
    const withRun = async (
      runId: string,
      failure: string,
      work: () => Promise<void>,
    ) => {
      setPendingRunId(runId);
      try {
        await work();
      } catch (caught) {
        toast.error(failure, {
          description: backendText(errorMessage(caught)),
        });
      } finally {
        setPendingRunId(null);
      }
    };
    return {
      open: setOpenKey,
      cancel: (runId) =>
        void withRun(runId, t("The report could not be canceled"), async () => {
          await cancelLlmReport(runId);
        }),
      runAgain: (runId) =>
        void withRun(runId, t("The report could not run again"), async () => {
          openStartedRun((await retryLlmReport(runId)).run_id);
        }),
      download: async (report) => {
        try {
          const path = await downloadLlmReport(
            report.report_id,
            report.file_name,
          );
          if (path) toast.success(t("Report saved"), { description: path });
        } catch (caught) {
          toast.error(t("The report could not be saved"), {
            description: backendText(errorMessage(caught)),
          });
        }
      },
      setHidden: async (selected, hidden) => {
        const targets = selected.map(reportListVisibilityTarget);
        const done = await setTargetsHidden(targets, hidden);
        if (!done) return false;
        const count = targets.length;
        const title =
          count === 1
            ? t(hidden ? "Report hidden" : "Report restored")
            : t(
                hidden ? "{count} reports hidden" : "{count} reports restored",
                {
                  count,
                },
              );
        toast(title, {
          id: HIDDEN_TOAST,
          description: hidden ? t("The file stays on disk.") : undefined,
          action: {
            label: t("Undo"),
            onClick: () => void setTargetsHidden(targets, !hidden),
          },
        });
        return true;
      },
      openIntegrations: () => openIntegrationsRef.current(),
      openSourceDay: canOpenSourceDay
        ? (day) => openSourceDayRef.current?.(day)
        : undefined,
      openMeeting: canOpenMeeting
        ? (id) => openMeetingRef.current?.(id)
        : undefined,
    };
  }, [openStartedRun, setTargetsHidden, canOpenSourceDay, canOpenMeeting]);

  const summaryBlocked = routes.summary.blockedReason;
  const detailedBlocked = routes.detailed_report.blockedReason;
  const blockers = useMemo(
    () => ({
      summary: runBlocker(summaryBlocked),
      detailed_report: runBlocker(detailedBlocked),
    }),
    [summaryBlocked, detailedBlocked],
  );

  return (
    <>
      {openEntry ? (
        <OpenReport
          key={openEntry.key}
          entry={openEntry}
          hidden={isListVisibilityTargetHidden(
            visibility.state,
            reportListVisibilityTarget(openEntry),
          )}
          opening={historyLoading}
          pending={
            pendingRunId !== null &&
            pendingRunId === openEntry.sourceRun?.run_id
          }
          blockers={blockers}
          actions={actions}
          onBack={back}
        />
      ) : (
        <ReportHistoryView
          visibleEntries={projected.visible}
          hiddenEntries={projected.hidden}
          titles={titles}
          state={listState}
          onStateChange={setListState}
          loading={!ready}
          refreshing={historyLoading || runsLoading}
          error={historyError ?? runsError}
          cancellingRunId={pendingRunId}
          blockers={blockers}
          actions={actions}
          bodyRef={bodyRef}
          onRefresh={() => void Promise.all([refreshHistory(), refreshRuns()])}
          onNewReport={composer.show}
          onOpenSettings={onOpenReportSettings}
        />
      )}
      <ReportComposer
        open={composer.open}
        onOpenChange={composer.setOpen}
        days={composer.days}
        daysLoading={composer.daysLoading}
        daysError={composer.daysError}
        onReloadDays={() => void composer.reloadDays()}
        routes={routes}
        maxIterations={maxIterations}
        submitting={composer.submitting}
        error={composer.error}
        onGenerate={(kind, days) => void composer.generate(kind, days)}
        onOpenIntegrationSettings={onOpenIntegrationSettings}
        onOpenMeetings={onOpenMeetings}
      />
    </>
  );
}

function OpenReport({
  entry,
  opening,
  pending,
  actions,
  onBack,
  ...shared
}: {
  entry: ReportListEntry;
  hidden: boolean;
  /** The list is still fetching the report a finished run wrote. */
  opening: boolean;
  pending: boolean;
  blockers: RunBlockers;
  actions: ReportActions;
  onBack: () => void;
}) {
  const readerActions = useMemo<ReportActions>(
    () => ({
      ...actions,
      setHidden: async (entries, hidden) => {
        const done = await actions.setHidden(entries, hidden);
        if (done) onBack();
        return done;
      },
    }),
    [actions, onBack],
  );
  return entry.report ? (
    <ReportReader
      entry={entry}
      actions={readerActions}
      onBack={onBack}
      {...shared}
    />
  ) : (
    <ReportRunView
      entry={entry}
      opening={opening && entry.run.status === "completed"}
      pending={pending}
      actions={readerActions}
      onBack={onBack}
      {...shared}
    />
  );
}
