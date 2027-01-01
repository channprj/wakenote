import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { errorMessage, reportError } from "@/hooks/use-app-snapshot";
import { useListVisibility } from "@/hooks/use-list-visibility";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { projectListItems } from "@/lib/list-visibility";
import { isMeetingActive } from "@/lib/meeting-progress";
import {
  meetingTranscriptionModels,
  resolveMeetingModelId,
} from "@/lib/models";
import type { PermissionFeature } from "@/lib/permission-guidance";
import {
  cancelMeeting,
  importMeetingRecording,
  meetingDetail,
  nameMeetingSpeaker,
  openTranscriptFolder,
  renameMeeting,
  resumeMeeting,
  startMeetingTranscription,
  trashMeetings,
} from "@/lib/tauri-client";
import type {
  MeetingDetail,
  MeetingRecord,
  MeetingSummary,
  MeetingTranscriptionRequest,
  ModelDescriptor,
  LlmReportKind,
  TranscriptionLanguage,
} from "@/lib/types";
import type { ListVisibilityMode } from "./HiddenToggle";
import { MeetingList } from "./meetings/MeetingList";
import { MeetingReader } from "./meetings/MeetingReader";
import {
  MeetingTranscriptionDialog,
  type MeetingTranscriptionDialogProps,
} from "./meetings/MeetingTranscriptionDialog";
import { MeetingReportContext } from "./meetings/MeetingReportMenu";
import { RenameMeetingDialog } from "./meetings/RenameMeetingDialog";
import {
  type TrashedMeeting,
  TrashMeetingsDialog,
} from "./meetings/TrashMeetingsDialog";
import { useManualRecording } from "./meetings/use-manual-recording";
import {
  type MeetingReportAccess,
  useMeetingReports,
} from "./meetings/use-meeting-reports";
import { useMeetings } from "./meetings/use-meetings";

const HIDDEN_TOAST = "meetings-hidden";

/** Kept while the app is open, so the page comes back the way it was left. */
export const meetingsPlace = {
  detail: null as MeetingDetail | null,
  mode: "visible" as ListVisibilityMode,
  query: "",
  /**
   * What led to a meeting: words, or the time of a passage in a report. It opens
   * where they were said.
   */
  find: null as { id: string; words: string; ms?: number } | null,
};

/**
 * Prepares the page for what led to it: one meeting, where `words` were said or
 * at the passage that starts at `ms`, or the list of meetings that have the
 * words. The page has to be created after this.
 */
export async function leadToMeetings(
  id: string | null,
  words: string,
  ms?: number,
) {
  const detail = id === null ? null : await meetingDetail(id);
  Object.assign(meetingsPlace, {
    detail,
    mode: "visible",
    query: id === null ? words : "",
    find: id !== null ? { id, words, ms } : null,
  } satisfies typeof meetingsPlace);
}

/** What the transcription dialog is about to work on. */
type TranscriptionTarget = Pick<
  MeetingTranscriptionDialogProps,
  | "initialModelId"
  | "initialLanguage"
  | "initialLanguageHints"
  | "initialSpeakerLabels"
  | "targetTitle"
  | "savedParts"
> & { ids: string[] };

export function MeetingTranscriptionPanel({
  onPermissionRequired,
  models,
  meetingModelId,
  selectedModelId,
  transcriptionLanguageHints,
  onMeetingModelChange,
  onOpenModelSettings,
  reports,
  listRequest,
  onBackToReport,
}: {
  onPermissionRequired: (feature: PermissionFeature) => Promise<boolean>;
  models: ModelDescriptor[];
  meetingModelId: string;
  selectedModelId: string;
  transcriptionLanguageHints?: TranscriptionLanguage[];
  onMeetingModelChange: (modelId: string) => void;
  onOpenModelSettings: () => void;
  /** Without it, meetings offer no summary or detailed report. */
  reports?: MeetingReportAccess;
  /**
   * Each new value closes the open meeting and shows the list. The page comes
   * back as it was left, whatever the value is by then.
   */
  listRequest?: number;
  /** Returns to the report that led to a passage of a meeting. */
  onBackToReport?: () => void;
}) {
  const library = useMeetings(meetingsPlace.detail);
  const { meetings, detail, open, close, refresh, reload, setStatus } = library;
  const { forgetLive } = library;
  const visibility = useListVisibility();
  const [mode, setMode] = useState(meetingsPlace.mode);
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState(meetingsPlace.query);
  const [find, setFind] = useState(meetingsPlace.find);
  /** A link or a search led here, so a recording must not take the meeting away. */
  const [asked] = useState(find !== null);
  const [canceling, setCanceling] = useState<ReadonlySet<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [target, setTarget] = useState<TranscriptionTarget | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  /** The meeting on screen, or the one that was. */
  const openedId = useRef<string | null>(null);
  if (detail) openedId.current = detail.record.id;
  useEffect(() => {
    Object.assign(meetingsPlace, { detail, mode, query, find: null });
  }, [detail, mode, query]);

  const recorder = useManualRecording({
    requestPermission: useCallback(
      () => onPermissionRequired("manual_meeting"),
      [onPermissionRequired],
    ),
    onEnded: (stopped) => {
      void refresh();
      if (stopped) void open(stopped);
    },
  });

  // A page that comes back during a recording shows it, not the open meeting.
  // The open one waits for that answer, so that it never appears and goes.
  const { known, recording } = recorder;
  const [settled, setSettled] = useState(detail === null || asked);
  useLayoutEffect(() => {
    if (recording && !asked) close();
    if (known) setSettled(true);
  }, [asked, close, known, recording]);

  useEffect(() => {
    if (visibility.error) reportError(visibility.error);
  }, [visibility.error]);
  // Undo acts on this screen's list, so the offer ends with the screen.
  useEffect(() => () => void toast.dismiss(HIDDEN_TOAST), []);

  const projected = useMemo(
    () =>
      projectListItems(meetings ?? [], visibility.state, ({ id }) => ({
        kind: "meeting",
        id,
      })),
    [meetings, visibility.state],
  );
  const displayed = projected[mode];
  // A meeting that left the list must not be part of the next bulk action.
  const selected = useMemo(() => {
    const ids = displayed
      .filter(({ id }) => selection.has(id))
      .map(({ id }) => id);
    return ids.length === selection.size ? selection : new Set(ids);
  }, [displayed, selection]);

  const answeredRequest = useRef(listRequest);
  useEffect(() => {
    if (answeredRequest.current === listRequest) return;
    answeredRequest.current = listRequest;
    close();
    setDialogOpen(false);
  }, [close, listRequest]);

  const defaultModelId = resolveMeetingModelId(
    meetingModelId,
    selectedModelId,
    models,
  );
  const askFor = (next: TranscriptionTarget) => {
    setTarget(next);
    setDialogError(null);
    setDialogOpen(true);
  };
  const lastAsked = useRef(0);
  const transcribe = useStable(
    async (asked: MeetingSummary | MeetingRecord) => {
      const order = ++lastAsked.current;
      let meeting = asked;
      // A list entry lacks the settings the meeting was transcribed with.
      if (asked.status !== "recorded" && !("transcription_request" in asked)) {
        try {
          meeting = (await meetingDetail(asked.id)).record;
        } catch (cause) {
          reportError(cause);
          return;
        }
        if (order !== lastAsked.current) return;
      }
      const request =
        "transcription_request" in meeting
          ? meeting.transcription_request
          : null;
      const preferred =
        request?.model_id ??
        (meeting.status === "recorded" ? defaultModelId : meeting.model_id);
      askFor({
        ids: [meeting.id],
        targetTitle: meeting.title,
        savedParts:
          meeting.status === "recorded" ? 0 : meeting.progress.segments_done,
        initialModelId: meetingTranscriptionModels(models).some(
          ({ id }) => id === preferred,
        )
          ? preferred
          : defaultModelId,
        initialLanguage: meeting.language,
        initialLanguageHints:
          request?.language_hints ?? transcriptionLanguageHints,
        initialSpeakerLabels: request?.speaker_separation_enabled || undefined,
      });
    },
  );
  const transcribeSelected = (ready: MeetingSummary[]) => {
    if (ready.length === 1) {
      void transcribe(ready[0]);
      return;
    }
    askFor({
      ids: ready.map(({ id }) => id),
      savedParts: ready.reduce(
        (parts, { progress }) => parts + progress.segments_done,
        0,
      ),
      initialModelId: defaultModelId,
      initialLanguage: "auto",
      initialLanguageHints: transcriptionLanguageHints,
    });
  };

  const start = async (request: MeetingTranscriptionRequest) => {
    if (!target) return false;
    setDialogError(null);
    const failed: string[] = [];
    let reason = "";
    // One after another: the worker runs them in the order they arrive.
    for (const id of target.ids) {
      try {
        await startMeetingTranscription(id, request);
        forgetLive(id);
      } catch (cause) {
        failed.push(id);
        reason = errorMessage(cause);
      }
    }
    await refresh();
    for (const id of target.ids) await reload(id);
    setSelection((current) =>
      current.size > 0
        ? new Set(failed.filter((id) => current.has(id)))
        : current,
    );
    if (failed.length === 0) return true;
    setTarget({ ...target, ids: failed });
    setDialogError(
      target.ids.length === 1
        ? reason
        : t("Could not start {count} of {total} meetings. {reason}", {
            count: failed.length,
            total: target.ids.length,
            reason: backendText(reason),
          }),
    );
    setDialogOpen(true);
    return false;
  };

  const importAudio = async () => {
    setImporting(true);
    try {
      const imported = await importMeetingRecording();
      if (!imported) return;
      await refresh();
      await open(imported.id);
      void transcribe(imported);
    } catch (cause) {
      reportError(cause);
    } finally {
      setImporting(false);
    }
  };

  const cancel = useStable(async (id: string) => {
    const mark = (on: boolean) =>
      setCanceling((current) => {
        const next = new Set(current);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      });
    mark(true);
    try {
      await cancelMeeting(id);
      await refresh();
      await reload(id);
    } catch (cause) {
      mark(false);
      reportError(cause);
    }
  });

  const resume = useStable(async (id: string) => {
    const running = meetings?.find(
      (meeting) => meeting.id !== id && meeting.status === "processing",
    );
    if (running) {
      toast(t("Another meeting is being transcribed"), {
        description: t("Resume this one when “{title}” is done.", {
          title: running.title,
        }),
      });
      return;
    }
    try {
      const { status } = await resumeMeeting(id);
      forgetLive(id);
      // The worker writes the new status a moment later. Until its first
      // progress arrives, the meeting must not offer Resume again.
      setStatus(id, isMeetingActive(status) ? status : "pending");
    } catch (cause) {
      reportError(cause);
    }
  });

  const openFolder = useStable(async (id: string) => {
    try {
      const { audio_path } =
        detail?.record.id === id ? detail : await meetingDetail(id);
      await openTranscriptFolder(audio_path);
    } catch (cause) {
      reportError(cause);
    }
  });

  const setHidden = useStable(async (ids: string[], hidden: boolean) => {
    const targets = ids.map((id) => ({ kind: "meeting" as const, id }));
    if (!(await visibility.setTargetsHidden(targets, hidden))) return;
    setSelection(new Set());
    if (detail && ids.includes(detail.record.id)) close();
    const done = t(
      ids.length === 1
        ? hidden
          ? "Meeting hidden"
          : "Meeting restored to the list"
        : hidden
          ? "{count} meetings hidden"
          : "{count} meetings restored to the list",
      { count: ids.length },
    );
    toast(done, {
      id: HIDDEN_TOAST,
      description: hidden ? t("The files stay on disk.") : undefined,
      action: {
        label: t("Undo"),
        onClick: () => void visibility.setTargetsHidden(targets, !hidden),
      },
    });
  });

  const [renaming, setRenaming] = useState<TrashedMeeting | null>(null);
  const rename = async (id: string, title: string) => {
    await renameMeeting(id, title);
    await Promise.all([refresh(), reload(id)]);
  };

  const nameSpeaker = async (id: string, speaker: string, name: string) => {
    await nameMeetingSpeaker(id, speaker, name);
    await reload(id);
  };

  const [trashing, setTrashing] = useState<TrashedMeeting[] | null>(null);
  /** The rows that can take the keyboard after a dialog, the best one first. */
  const nearby = useRef<string[]>([]);
  const trash = async (ids: string[]) => {
    const result = await trashMeetings(ids);
    const removed = new Set(result.removed_ids);
    const at = displayed.findIndex(({ id }) => removed.has(id));
    if (at >= 0) {
      nearby.current = [
        ...displayed.slice(at),
        ...displayed.slice(0, at).reverse(),
      ].flatMap(({ id }) => (removed.has(id) ? [] : [id]));
    }
    if (detail && removed.has(detail.record.id)) leaveMeeting();
    if (removed.has(recorder.notice?.meetingId ?? "")) recorder.dismissNotice();
    await refresh();
    return result;
  };
  const focusNearby = (event: Event) => {
    if (nearby.current.length === 0) return;
    const rows = [
      ...document.querySelectorAll<HTMLElement>("[data-meeting-open]"),
    ];
    const row = nearby.current
      .map((id) => rows.find(({ dataset }) => dataset.meetingOpen === id))
      .find(Boolean);
    nearby.current = [];
    if (!row) return;
    event.preventDefault();
    row.focus();
  };

  const askName = useStable((meeting: MeetingSummary) => {
    nearby.current = [meeting.id];
    setRenaming(meeting);
  });
  const askTrash = useStable((asked: MeetingSummary[]) => {
    nearby.current = asked.map(({ id }) => id);
    setTrashing(asked);
  });

  const openMeeting = useStable((id: string, words?: string) => {
    setFind(words ? { id, words } : null);
    void open(id);
  });
  const leaveMeeting = () => {
    setFind(null);
    close();
  };

  const source = find?.id === detail?.record.id ? find : null;
  const fromReport = source?.ms !== undefined && onBackToReport !== undefined;

  const { offered, blockers, reportsOf, onReport, summarizeAll, reportState } =
    useMeetingReports(reports);
  // The open meeting shows how its report is doing, so a row opens it.
  const report = useStable((id: string, kind: LlmReportKind) => {
    if (detail?.record.id !== id) openMeeting(id);
    void onReport(id, kind);
  });
  const openReport = useStable((runId: string) => reports?.onOpen(runId));
  const reportCommands = useMemo(
    () =>
      offered
        ? { blockers, reportsOf, onReport: report, onOpen: openReport }
        : null,
    [blockers, offered, openReport, report, reportsOf],
  );
  const summarizeSelected = async (chosen: MeetingSummary[]) => {
    const failed = await summarizeAll(chosen.map(({ id }) => id));
    setSelection((current) => new Set(failed.filter((id) => current.has(id))));
  };
  // A meeting that finished, or started again, is no longer being canceled.
  const cancelingNow = useMemo(
    () =>
      new Set(
        (meetings ?? [])
          .filter(
            ({ id, status }) => canceling.has(id) && isMeetingActive(status),
          )
          .map(({ id }) => id),
      ),
    [canceling, meetings],
  );
  useEffect(() => {
    if (meetings && cancelingNow.size !== canceling.size) {
      setCanceling(cancelingNow);
    }
  }, [canceling, cancelingNow, meetings]);

  return (
    <MeetingReportContext value={reportCommands}>
      {!settled ? null : detail ? (
        <MeetingReader
          key={detail.record.id}
          detail={detail}
          live={library.liveById[detail.record.id]}
          canceling={cancelingNow.has(detail.record.id)}
          hidden={visibility.state.meetings.includes(detail.record.id)}
          initialFind={source?.words}
          initialPassage={source?.ms}
          models={models}
          report={reportState(detail.record.id)}
          backLabel={t(fromReport ? "Report" : "Meetings")}
          onBack={fromReport ? onBackToReport : leaveMeeting}
          onTranscribe={() => void transcribe(detail.record)}
          onResume={() => void resume(detail.record.id)}
          onCancel={() => void cancel(detail.record.id)}
          onOpenFolder={() => void openFolder(detail.record.id)}
          onSetHidden={(hidden) => void setHidden([detail.record.id], hidden)}
          onRename={() => setRenaming(detail.record)}
          onTrash={() => setTrashing([detail.record])}
          onNameSpeaker={(speaker, name) =>
            nameSpeaker(detail.record.id, speaker, name)
          }
        />
      ) : (
        <MeetingList
          // The recording takes room above the rows, so they wait for it.
          meetings={meetings && known && !visibility.loading ? displayed : null}
          loadFailed={library.loadFailed}
          liveById={library.liveById}
          canceling={cancelingNow}
          mode={mode}
          hiddenCount={projected.hidden.length}
          selection={selected}
          models={models}
          meetingModelId={meetingModelId}
          selectedModelId={selectedModelId}
          recorder={recorder}
          importing={importing}
          query={query}
          openedId={openedId}
          onReload={() => void refresh()}
          onImport={() => void importAudio()}
          onQueryChange={setQuery}
          onModeChange={(next) => {
            setMode(next);
            setSelection(new Set());
          }}
          onSelectionChange={setSelection}
          onTranscribeSelected={transcribeSelected}
          onSummarizeSelected={(chosen) => void summarizeSelected(chosen)}
          onMeetingModelChange={onMeetingModelChange}
          onOpenModelSettings={onOpenModelSettings}
          onOpen={openMeeting}
          onTranscribe={transcribe}
          onResume={resume}
          onCancel={cancel}
          onOpenFolder={openFolder}
          onSetHidden={setHidden}
          onRename={askName}
          onTrash={askTrash}
        />
      )}
      <RenameMeetingDialog
        meeting={renaming}
        onRename={rename}
        onClose={() => setRenaming(null)}
        onCloseAutoFocus={focusNearby}
      />
      <TrashMeetingsDialog
        meetings={trashing}
        onTrash={trash}
        onClose={() => setTrashing(null)}
        onCloseAutoFocus={focusNearby}
      />
      {target ? (
        <MeetingTranscriptionDialog
          {...target}
          targetCount={target.ids.length}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          models={models}
          error={dialogError}
          onOpenModelSettings={onOpenModelSettings}
          onSubmit={start}
        />
      ) : null}
    </MeetingReportContext>
  );
}

/** A callback that keeps its identity and always runs the newest version. */
function useStable<Args extends unknown[], Result>(
  callback: (...args: Args) => Result,
): (...args: Args) => Result {
  const latest = useRef(callback);
  latest.current = callback;
  const [stable] = useState(
    () =>
      (...args: Args) =>
        latest.current(...args),
  );
  return stable;
}
