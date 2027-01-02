import {
  CompassIcon,
  CopyIcon,
  FileTextIcon,
  FolderOpenIcon,
  LanguagesIcon,
  MessagesSquareIcon,
  MicIcon,
  MonitorIcon,
  MoonIcon,
  PanelLeftIcon,
  Rows2Icon,
  Rows4Icon,
  SpellCheckIcon,
  SquareIcon,
  SunIcon,
  UploadIcon,
} from "lucide-react";
import { Tabs } from "radix-ui";
import {
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { AppPageRouter } from "./components/AppPageRouter";
import { CapturePage } from "./components/capture/CapturePage";
import {
  CorrectWordContext,
  CorrectWordDialog,
} from "./components/dictionary/CorrectWord";
import {
  leadToMeetings,
  MeetingTranscriptionPanel,
} from "./components/MeetingTranscriptionPanel";
import { forgetActivityPlace, QueuePanel } from "./components/QueuePanel";
import { ReportHistoryPanel } from "./components/ReportHistoryPanel";
import { OpenPassageContext } from "./components/reports/PassageTime";
import type { SettingsSearchEntry } from "./components/settings/search";
import {
  SettingsPage,
  type SettingsTarget,
} from "./components/settings/SettingsPage";
import { SettingsSidebar } from "./components/settings/SettingsSidebar";
import type { SettingsActions } from "./components/settings/types";
import { useSaveFolderNotice } from "./components/settings/use-save-folder-notice";
import { AppFrame } from "./components/shell/AppFrame";
import { AppSidebar } from "./components/shell/AppSidebar";
import {
  type CommandAction,
  CommandPalette,
} from "./components/shell/CommandPalette";
import { LiveCapsule } from "./components/shell/LiveCapsule";
import { TranscriptsPanel } from "./components/TranscriptsPanel";
import type { TranscriptFind } from "./components/TranscriptsView";
import { AppUpdates } from "./components/shell/AppUpdates";
import { Toaster } from "./components/ui/sonner";
import { WebhooksPanel } from "./components/WebhooksPanel";
import { useActivityAttention } from "./hooks/use-activity-attention";
import { reportError, useAppSnapshot } from "./hooks/use-app-snapshot";
import { useAppShortcuts } from "./hooks/use-app-shortcuts";
import { useBackendEvents } from "./hooks/use-backend-events";
import { useFinishedNotices } from "./hooks/use-finished-notices";
import { LAYER, useFocusKeeper, usePageFocus } from "./hooks/use-focus-keeper";
import { useSidebarHidden } from "./hooks/use-sidebar-hidden";
import { isCallSource, useSourceCapture } from "./hooks/use-source-capture";
import {
  resolveLanguage,
  setLanguage,
  t,
  translate,
  useLanguage,
} from "./i18n";
import { backendText } from "./i18n/backend";
import { appearanceFromSettings, applyAppearance } from "./lib/appearance";
import {
  showRecordingsInFileManagerLabel,
  sidebarShortcutHint,
} from "./lib/primary-modifier";
import {
  inputAvailability,
  isInputRunning,
  startLiveCaptureDisabledReason,
} from "./lib/capture-controls";
import { isComposingKey } from "./lib/composition";
import { inRecordingOrder, latestTranscriptText } from "./lib/live-transcripts";
import { reasonTitle } from "./lib/activity-attention";
import { fallbackNoticeDue } from "./lib/fallback-notice";
import { isModelBusy, withConnections } from "./lib/model-choice";
import { fallbackFor, formatModelLabel, isUsableModel } from "./lib/models";
import type { PrimaryRoute, SettingsSection } from "./lib/navigation";
import {
  missingPermissions,
  type PermissionFeature,
} from "./lib/permission-guidance";
import * as backend from "./lib/tauri-client";
import { textRoute } from "./lib/text-route";
import { formatLocalTimestamp, transcriptDay } from "./lib/transcript-history";
import { findInText, transcriptSource } from "./lib/transcript-reading";
import type { TranscriptEntry } from "./lib/transcript-log";
import type { AppSnapshot, QueueJob, SourcePayload } from "./lib/types";
import { shouldHandleFrontendHideShortcut } from "./lib/window-shortcuts";

const TranscriptionCostsPage = lazy(
  () => import("./components/TranscriptionCostsPage"),
);
const WelcomeTour = lazy(() => import("./components/welcome/WelcomeTour"));

interface ReportsLink {
  runId?: string;
  compose?: boolean;
  /** A new link opens the page again, even from the page itself. */
  key: number;
}

interface TranscriptsLink {
  source: "all" | "dictation";
  day: string | null;
  find?: TranscriptFind;
  /** A new link opens the page again, even from the page itself. */
  key: number;
}

const LAUNCH_AUTO_START_WINDOW_MS = 130_000;

function transcriptEntriesFromRecent(
  recentTranscripts: AppSnapshot["recent_transcripts"],
): TranscriptEntry[] {
  return [...recentTranscripts].reverse().map((transcript, index) => ({
    chunk_id: -1 - index,
    status: "final",
    text: transcript.text,
    source_label: transcriptSource(transcript).label,
    started_at: transcript.recorded_at,
    recorded_at: transcript.recorded_at,
    audio_path: transcript.audio_path,
    error: null,
  }));
}

const inSettings = (route: PrimaryRoute) =>
  route === "settings" || route === "costs";

/**
 * Fields save what was typed when they lose focus. One that leaves together
 * with its page never tells.
 */
function finishTyping() {
  const field = document.activeElement;
  if (
    field instanceof HTMLElement &&
    field.matches('[data-slot="page-body"] :is(input, textarea)')
  ) {
    field.blur();
  }
}

export default function App() {
  const [route, setRoute] = useState<PrimaryRoute>("capture");
  const [settingsSection, setSettingsSection] =
    useState<SettingsSection>("general");
  const [settingsTarget, setSettingsTarget] = useState<SettingsTarget | null>(
    null,
  );
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [sidebarHidden, toggleSidebar] = useSidebarHidden();
  /** Null until someone opens the tour, so its code loads only then. */
  const [touring, setTouring] = useState<boolean | null>(null);
  const [wrongWord, setWrongWord] = useState<string | null>(null);
  const [transcriptsLink, setTranscriptsLink] =
    useState<TranscriptsLink | null>(null);
  const [reportsLink, setReportsLink] = useState<ReportsLink | null>(null);
  /** Changes with every choice of a page, so the open one returns to its list. */
  const [listRequest, setListRequest] = useState(0);
  /** Changes when a link asks for the whole queue. */
  const [activityVisit, setActivityVisit] = useState(0);
  /** Changes when a search leads to Meetings, which then opens anew. */
  const [meetingsVisit, setMeetingsVisit] = useState(0);
  const routeBeforeSettings = useRef<PrimaryRoute>("capture");
  const onboardingHandled = useRef(false);
  const [awaitingAutoStart, setAwaitingAutoStart] = useState(true);

  const {
    snapshot,
    busy,
    trackSnapshot,
    update,
    perform,
    runAction,
    saveSettings,
    patchSettings,
    refreshQuietly,
    refreshTranscripts,
  } = useAppSnapshot({ awaitingAutoStart });
  const { settings, status, queue } = snapshot;
  const {
    openrouter_key_configured,
    openai_key_configured,
    soniox_key_configured,
    custom_endpoint,
  } = snapshot;
  const models = useMemo(
    () =>
      withConnections(snapshot.models, {
        openrouter_key_configured,
        openai_key_configured,
        soniox_key_configured,
        custom_endpoint,
      }),
    [
      snapshot.models,
      openrouter_key_configured,
      openai_key_configured,
      soniox_key_configured,
      custom_endpoint,
    ],
  );
  const attention = useActivityAttention(queue.jobs);

  const navigate = useCallback((next: PrimaryRoute) => {
    finishTyping();
    setTranscriptsLink(null);
    setReportsLink(null);
    setSettingsTarget(null);
    setListRequest((count) => count + 1);
    setRoute((current) => {
      if (inSettings(next) && !inSettings(current)) {
        routeBeforeSettings.current = current;
      }
      return next;
    });
  }, []);

  const openSettings = useCallback(
    (section: SettingsSection, label?: string, fallback?: string) => {
      navigate("settings");
      setSettingsSection(section);
      if (label) setSettingsTarget({ label, fallback, key: Date.now() });
    },
    [navigate],
  );
  /** Opens Reports on one report, or with the form for a new one. */
  const openReports = useCallback(
    (link: Omit<ReportsLink, "key">) => {
      navigate("reports");
      setReportsLink({ ...link, key: Date.now() });
    },
    [navigate],
  );
  const openTranscripts = useCallback(
    (link: Omit<TranscriptsLink, "key">) => {
      navigate("transcripts");
      setTranscriptsLink({ ...link, key: Date.now() });
    },
    [navigate],
  );
  /** For what a page or command just named, not for where one had left off. */
  const leadTo = (next: PrimaryRoute) => {
    if (next === "transcripts") {
      openTranscripts({
        source: "all",
        day: formatLocalTimestamp(new Date()).slice(0, 10),
      });
      return;
    }
    if (next === "activity") {
      forgetActivityPlace();
      setActivityVisit((count) => count + 1);
    }
    navigate(next);
  };
  const openSetting = useCallback(
    (entry: SettingsSearchEntry) =>
      openSettings(entry.section, entry.label, entry.fallback),
    [openSettings],
  );
  useFocusKeeper();
  const fallbackNoticedAt = useRef(new Map<string, number>());

  const [openedByKey, setOpenedByKey] = useState(0);
  usePageFocus(openedByKey);
  /** For what was chosen with the keyboard, which then belongs to the page. */
  const byKey =
    <Args extends unknown[]>(open: (...args: Args) => void) =>
    (...args: Args) => {
      open(...args);
      setOpenedByKey((count) => count + 1);
    };

  /**
   * One meeting, where `words` were said or at the passage that starts at `ms`,
   * or the list of those that have the words.
   */
  const openMeetings = (id: string | null, words = "", ms?: number) =>
    void leadToMeetings(id, words, ms).then(
      byKey(() => {
        setMeetingsVisit((count) => count + 1);
        navigate("meetings");
      }),
      () =>
        toast.error(t("Could not open the meeting"), {
          description: t(
            "It may be in the Trash, or the save folder may have changed.",
          ),
        }),
    );

  useFinishedNotices({
    route,
    transcriptsKey: transcriptsLink?.key,
    onOpenMeeting: openMeetings,
    onOpenReport: byKey((runId) => openReports({ runId })),
  });

  useAppShortcuts({
    onNavigate: byKey((route) => {
      setCommandsOpen(false);
      navigate(route);
    }),
    onToggleCommands: () => setCommandsOpen((open) => !open),
    onToggleSidebar: toggleSidebar,
    onZoomIn: () => void backend.zoomIn().catch(reportError),
  });

  const {
    transcriptLog,
    forgetRecordings,
    dictation,
    setDictation,
    meetingRecording,
  } = useBackendEvents({
    onSnapshotStale: () => void refreshQuietly(),
    onTranscriptSaved: () => void refreshTranscripts(),
    onError: reportError,
    onModelFallback: ({ requested_model_id, effective_model_id, reason }) => {
      const now = Date.now();
      const shownAt = fallbackNoticedAt.current;
      if (!fallbackNoticeDue(shownAt.get(requested_model_id), now)) return;
      shownAt.set(requested_model_id, now);
      toast.warning(
        t("{model} couldn't transcribe", {
          model: formatModelLabel(requested_model_id, models),
        }),
        {
          description: t("{reason}. {model} took over.", {
            reason: translate(reasonTitle(reason)),
            model: formatModelLabel(effective_model_id, models),
          }),
        },
      );
    },
    onPermissionRequired: () => {
      openSettings("audio");
      void (async () => {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const current = getCurrentWindow();
        await current.show();
        await current.setFocus();
      })().catch(reportError);
    },
  });

  async function refresh() {
    await perform(async () => {
      const commit = trackSnapshot();
      const next = await backend.loadSnapshot();
      commit(next);
      await guideFirstLaunch(next);
    });
  }

  /** A fresh install opens the welcome tour once. */
  async function guideFirstLaunch(next: AppSnapshot) {
    if (!backend.isTauriRuntime() || onboardingHandled.current) return;
    onboardingHandled.current = true;
    if (next.settings.permission_onboarding_seen) return;
    setAwaitingAutoStart(false);
    setTouring(true);
  }

  useEffect(() => {
    void refresh();
    void refreshTranscripts();
    const timer = window.setTimeout(
      () => setAwaitingAutoStart(false),
      LAUNCH_AUTO_START_WINDOW_MS,
    );
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!window.__TAURI_INTERNALS__) return;
    const hideWindow = (event: KeyboardEvent) => {
      if (!shouldHandleFrontendHideShortcut(event, navigator.platform)) return;
      event.preventDefault();
      void import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
        getCurrentWindow().hide(),
      );
    };
    window.addEventListener("keydown", hideWindow);
    return () => window.removeEventListener("keydown", hideWindow);
  }, []);

  const language = resolveLanguage(settings.app_language);
  useLayoutEffect(() => setLanguage(language), [language]);
  const shownLanguage = useLanguage();

  const appearance = appearanceFromSettings(settings);
  useEffect(
    () => applyAppearance(appearance),
    [appearance.mode, appearance.accent, appearance.density],
  );

  const cancelDictation = useCallback(async () => {
    try {
      setDictation(await backend.cancelDictation());
    } catch (caught) {
      reportError(caught);
    }
  }, [setDictation]);

  const dictating =
    dictation.state === "recording" || dictation.state === "transcribing";
  useEffect(() => {
    if (!dictating) return;
    const cancelOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.repeat || isComposingKey(event))
        return;
      // A menu or dialog in front takes the first Escape.
      if (document.querySelector(LAYER)) return;
      // The page below would close what it shows with the same key.
      event.preventDefault();
      event.stopPropagation();
      void cancelDictation();
    };
    window.addEventListener("keydown", cancelOnEscape, true);
    return () => window.removeEventListener("keydown", cancelOnEscape, true);
  }, [cancelDictation, dictating]);

  /**
   * Checks the permission again. macOS asks for the microphone in its own
   * window, so that question comes right here; anything else that is missing
   * opens its settings.
   */
  const ensurePermission = useCallback(
    async (feature: PermissionFeature) => {
      const result = await perform(async () => {
        let permissions = await backend.loadPermissionSnapshot();
        const [missing, ...others] = missingPermissions(feature, permissions);
        if (
          missing === "microphone" &&
          others.length === 0 &&
          permissions.microphone.can_request
        ) {
          ({ permissions } = await backend.requestMicrophonePermission());
        }
        update((current) => ({ ...current, permissions }));
        return missingPermissions(feature, permissions).length === 0;
      });
      if (result.ok && result.value) return true;
      openSettings("audio");
      return false;
    },
    [openSettings, perform, update],
  );

  const startCapture = useCallback(async () => {
    if (await ensurePermission("live_input")) {
      await runAction(backend.startLiveCapture);
    }
  }, [ensurePermission, runAction]);
  const stopCapture = useCallback(
    () => void runAction(backend.stopLiveCapture),
    [runAction],
  );

  /** Text of a deleted recording must not stay on screen or in Copy latest. */
  const recordingsTrashed = useCallback(
    (paths: readonly string[]) => {
      forgetRecordings(paths);
      void refreshTranscripts();
    },
    [forgetRecordings, refreshTranscripts],
  );

  const { detected, capturing } = useSourceCapture();
  const [stoppedSourceId, setStoppedSourceId] = useState<string | null>(null);
  const sourceStopped = !capturing && detected?.source_id === stoppedSourceId;
  // The backend forgets a stop when the app or tab closes.
  useEffect(() => {
    if (!detected) setStoppedSourceId(null);
  }, [detected]);
  const resumeSource = (sourceId: string) =>
    void backend.startSourceCapture(sourceId).catch(reportError);
  async function stopSource({ source_id, label }: SourcePayload) {
    setStoppedSourceId(source_id);
    try {
      await backend.stopSourceCapture();
    } catch (cause) {
      reportError(cause);
      return;
    }
    toast(t("Stopped recording {label}", { label }), {
      description: isCallSource(source_id)
        ? t("The call so far is in Meetings.")
        : undefined,
      action: { label: t("Resume"), onClick: () => resumeSource(source_id) },
    });
  }

  async function toggleMeetingRecording() {
    try {
      if (meetingRecording) await backend.stopManualMeetingRecording();
      else if (await ensurePermission("manual_meeting"))
        await backend.startManualMeetingRecording();
    } catch (cause) {
      reportError(cause);
    }
  }

  const trashJobs = useCallback(
    async (ids: number[]): Promise<number[]> => {
      const result = await perform(async () => {
        const commit = trackSnapshot();
        const outcome = await backend.trashActivityJobs(ids);
        commit(outcome.snapshot);
        const removed = new Set(outcome.removed_ids);
        recordingsTrashed(
          queue.jobs
            .filter((job) => removed.has(job.id))
            .map((job) => job.audio_path),
        );
        if (outcome.failures.length > 0) {
          const count = outcome.failures.length;
          const failed = outcome.failures.slice(0, 3);
          const detail = failed
            .map((failure) => `${failure.audio_path}: ${failure.error}`)
            .join("; ");
          reportError(
            `${count} selected ${count === 1 ? "recording was" : "recordings were"} not moved to Trash. ${detail}`,
            t(
              count === 1
                ? "{count} selected recording was not moved to Trash. {detail}"
                : "{count} selected recordings were not moved to Trash. {detail}",
              {
                count,
                detail: failed
                  .map(
                    (failure) =>
                      `${failure.audio_path}: ${backendText(failure.error)}`,
                  )
                  .join("; "),
              },
            ),
          );
        }
        return outcome.removed_ids;
      });
      return result.ok ? result.value : [];
    },
    [perform, queue.jobs, recordingsTrashed, trackSnapshot],
  );

  const transcriptEntries = useMemo(
    () =>
      inRecordingOrder([
        ...transcriptEntriesFromRecent(snapshot.recent_transcripts),
        ...transcriptLog,
      ]),
    [snapshot.recent_transcripts, transcriptLog, shownLanguage],
  );
  const latestText = useMemo(
    () => latestTranscriptText(transcriptEntries),
    [transcriptEntries],
  );
  const canProcessTranscription = useMemo(() => {
    const canStart = (job: QueueJob) => {
      const model = models.find((model) => model.id === job.model_id);
      if (model && isUsableModel(model)) return true;
      // A model that is being installed is worth the wait.
      if (model && isModelBusy(model.status)) return false;
      const options =
        job.transcription_options ?? settings.transcription_options;
      return fallbackFor(job.model_id, models, options) !== undefined;
    };
    return (
      !settings.pause_all &&
      settings.transcription_enabled &&
      queue.jobs.some((job) => job.status === "pending" && canStart(job))
    );
  }, [
    models,
    queue.jobs,
    settings.pause_all,
    settings.transcription_enabled,
    settings.transcription_options,
  ]);

  useSaveFolderNotice(settings, patchSettings);

  const closeTour = () => {
    setTouring(false);
    if (!settings.permission_onboarding_seen)
      void patchSettings({ permission_onboarding_seen: true });
  };

  const settingsActions = useMemo<SettingsActions>(() => {
    const run = (action: () => Promise<AppSnapshot>) => () =>
      void runAction(action);
    const save = async (action: () => Promise<AppSnapshot>) => {
      await runAction(action, true);
    };
    return {
      onPatch: patchSettings,
      onSavePatch: saveSettings,
      onListMicrophones: () => void refreshQuietly(),
      onOpenTranscriptionCosts: () => navigate("costs"),
      onOpenTour: () => setTouring(true),
      onOpenSetting: openSettings,
      onPermissionRequired: ensurePermission,
      onPreviewSubtitle: backend.previewSubtitle,
      onSetMicrophoneInputVolume: (deviceId, volumePercent) =>
        void runAction(() =>
          backend.setMicrophoneInputVolume(deviceId, volumePercent),
        ),
      onSuspendDictationShortcut: backend.suspendDictationShortcut,
      onResumeDictationShortcut: backend.resumeDictationShortcut,
      onPressedModifierShortcut: backend.pressedModifierShortcut,
      onOpenDictationHistory: (entry) =>
        openTranscripts({
          source: "dictation",
          day: entry
            ? formatLocalTimestamp(entry.recorded_at).slice(0, 10)
            : null,
        }),
      onChooseSaveRoot: run(backend.chooseSaveRoot),
      onRevealSaveFolder: run(backend.revealSaveFolder),
      onChooseModelDirectory: run(backend.chooseModelDirectory),
      onOpenDictionaryFile: run(backend.openDictionaryFile),
      onReloadDictionaryFile: run(backend.reloadDictionaryFile),
      onRequestAccessibilityPermission: run(
        backend.openAccessibilityPermissionAssistant,
      ),
      onRequestMicrophonePermission: run(
        snapshot.permissions.microphone.can_request
          ? backend.requestMicrophonePermission
          : backend.openMicrophonePermissionSettings,
      ),
      onRequestScreenRecordingPermission: run(
        backend.openScreenRecordingPermissionAssistant,
      ),
      onVerifyModel: (id) => void runAction(() => backend.verifyModel(id)),
      onDownloadModel: (id) => void runAction(() => backend.downloadModel(id)),
      onCancelModelDownload: (id) =>
        void runAction(() => backend.cancelModelDownload(id)),
      onDeleteModel: (id) => void runAction(() => backend.deleteModel(id)),
      onSaveOpenRouterApiKey: (key) =>
        save(() => backend.saveOpenRouterApiKey(key)),
      onDeleteOpenRouterApiKey: () => save(backend.deleteOpenRouterApiKey),
      onSaveOpenAiApiKey: (key) => save(() => backend.saveOpenAiApiKey(key)),
      onDeleteOpenAiApiKey: () => save(backend.deleteOpenAiApiKey),
      onSaveSonioxApiKey: (key) => save(() => backend.saveSonioxApiKey(key)),
      onDeleteSonioxApiKey: () => save(backend.deleteSonioxApiKey),
      onSaveChatEndpoint: (endpoint) =>
        save(() => backend.saveChatEndpoint(endpoint)),
      onDeleteChatEndpoint: () => save(backend.deleteChatEndpoint),
      onSaveCustomEndpoint: (endpoint) =>
        save(() => backend.saveCustomEndpoint(endpoint)),
      onDeleteCustomEndpoint: () => save(backend.deleteCustomEndpoint),
    };
  }, [
    ensurePermission,
    navigate,
    openSettings,
    openTranscripts,
    patchSettings,
    refreshQuietly,
    runAction,
    saveSettings,
    snapshot.permissions.microphone.can_request,
  ]);

  const startDisabledReason = startLiveCaptureDisabledReason(
    settings,
    status,
    inputAvailability(settings, snapshot.microphones).canStart,
  );
  const live = isInputRunning(status);
  const otherDensity =
    settings.interface_density === "compact" ? "comfortable" : "compact";

  const commandActions: CommandAction[] = [
    live
      ? {
          id: "stop",
          label: "Stop input",
          icon: SquareIcon,
          keywords: "microphone recording capture 녹음 중지 정지",
          run: stopCapture,
        }
      : {
          id: "start",
          label: "Start input",
          icon: MicIcon,
          keywords: "microphone recording capture listen 녹음 시작",
          hint: startDisabledReason ?? undefined,
          disabled: startDisabledReason !== null,
          run: () => void startCapture(),
        },
    {
      id: "record-meeting",
      label: meetingRecording ? "Stop meeting recording" : "Record meeting",
      icon: meetingRecording ? SquareIcon : MessagesSquareIcon,
      keywords: "start call system audio 회의 녹음",
      run: () => {
        navigate("meetings");
        void toggleMeetingRecording();
      },
    },
    {
      id: "new-report",
      label: "New report",
      icon: FileTextIcon,
      keywords: "summarize summary detailed report 요약 보고서",
      run: () => openReports({ compose: true }),
    },
    {
      id: "import",
      label: "Import audio files",
      icon: UploadIcon,
      keywords: "transcribe file m4a mp3 wav 가져오기 파일",
      run: () => {
        byKey(leadTo)("activity");
        void runAction(backend.chooseAudioFiles);
      },
    },
    {
      id: "copy-latest",
      label: "Copy latest transcript",
      icon: CopyIcon,
      keywords: "clipboard text 복사 전사",
      disabled: latestText === "",
      run: () =>
        void navigator.clipboard
          .writeText(latestText)
          .then(
            () => toast.success(t("Copied the latest transcript")),
            reportError,
          ),
    },
    {
      id: "copy-last-dictation",
      label: "Copy last dictation",
      icon: CopyIcon,
      keywords: "clipboard text typed voice 복사 받아쓰기 딕테이션 마지막",
      behindSettings: true,
      run: () =>
        void backend
          .copyLastDictation()
          .then(
            (copied) =>
              copied
                ? toast.success(t("Copied the last dictation"))
                : toast(t("No dictation yet")),
            reportError,
          ),
    },
    {
      id: "correct-word",
      label: "Correct a word…",
      icon: SpellCheckIcon,
      keywords:
        "spelling correction typo misspelled dictionary fix 오타 맞춤법 철자 교정 사전",
      run: () => setWrongWord(""),
    },
    {
      id: "sidebar",
      label: sidebarHidden ? "Show sidebar" : "Hide sidebar",
      icon: PanelLeftIcon,
      keywords: "toggle collapse expand side menu 사이드바 접기 펴기 숨기기 메뉴",
      shortcut: sidebarShortcutHint(),
      run: toggleSidebar,
    },
    {
      id: "reveal",
      label: showRecordingsInFileManagerLabel(),
      icon: FolderOpenIcon,
      keywords: "folder save 폴더 파인더",
      run: () => void runAction(backend.revealSaveFolder),
    },
    ...(
      [
        ["light", "Use Light appearance", SunIcon, "라이트"],
        ["dark", "Use Dark appearance", MoonIcon, "다크"],
        ["system", "Use System appearance", MonitorIcon, "시스템"],
      ] as const
    )
      .filter(([mode]) => mode !== settings.theme_mode)
      .map(([mode, label, icon, korean]) => ({
        id: `theme-${mode}`,
        label,
        icon,
        keywords: `theme mode ${korean}`,
        behindSettings: mode === "system",
        run: () => void patchSettings({ theme_mode: mode }),
      })),
    // Each in its own language, for whoever cannot read the one on screen.
    ...(
      [
        ["en", "Switch to English"],
        ["ko", "한국어로 바꾸기"],
      ] as const
    )
      .filter(([id]) => id !== language)
      .map(([id, label]) => ({
        id: `language-${id}`,
        label,
        icon: LanguagesIcon,
        keywords: "app language english korean 앱 언어 영어 한국어",
        behindSettings: true,
        run: () => void patchSettings({ app_language: id }),
      })),
    {
      id: "density",
      label:
        otherDensity === "compact"
          ? "Use compact layout"
          : "Use comfortable layout",
      icon: otherDensity === "compact" ? Rows4Icon : Rows2Icon,
      keywords: "density spacing dense view 컴팩트 콤팩트 밀도 간격 여백",
      run: () => void patchSettings({ interface_density: otherDensity }),
    },
    {
      id: "welcome-tour",
      label: "Show welcome tour",
      icon: CompassIcon,
      keywords:
        "onboarding intro guide tutorial help 온보딩 둘러보기 안내 튜토리얼 도움말",
      run: () => setTouring(true),
    },
  ];

  const reportRoutes = {
    summary: textRoute(snapshot, "summary"),
    detailed_report: textRoute(snapshot, "detailed_report"),
  };
  const reportBlockers = {
    summary: reportRoutes.summary.blockedReason,
    detailed_report: reportRoutes.detailed_report.blockedReason,
  };
  const textProcessing = textRoute(snapshot, "text_transform");

  const pages: Record<PrimaryRoute, () => ReactNode> = {
    capture: () => (
      <CapturePage
        snapshot={{ ...snapshot, models }}
        activityAttention={attention.attention}
        transcriptEntries={transcriptEntries}
        source={capturing || sourceStopped ? detected : null}
        sourceStopped={sourceStopped}
        dictation={dictation.state}
        meetingRecording={meetingRecording}
        busy={busy}
        onStart={() => void startCapture()}
        onStop={stopCapture}
        onStopSource={() => detected && void stopSource(detected)}
        onResumeSource={() => detected && resumeSource(detected.source_id)}
        onPatch={(patch) => void patchSettings(patch)}
        onChooseSaveRoot={() => void runAction(backend.chooseSaveRoot)}
        onListMicrophones={() => void refreshQuietly()}
        onOpenSettings={openSettings}
        onNavigate={leadTo}
      />
    ),
    meetings: () => (
      <MeetingTranscriptionPanel
        key={meetingsVisit}
        listRequest={listRequest}
        onBackToReport={() => navigate("reports")}
        onPermissionRequired={ensurePermission}
        models={models}
        meetingModelId={settings.meeting_model}
        selectedModelId={settings.selected_model}
        transcriptionLanguageHints={settings.transcription_language_hints}
        onMeetingModelChange={(meeting_model) =>
          void patchSettings({ meeting_model })
        }
        onOpenModelSettings={() => openSettings("models")}
        reports={{
          blockers: reportBlockers,
          onOpen: (runId) => openReports({ runId }),
          onOpenSettings: () => openSettings("integrations"),
        }}
      />
    ),
    transcripts: () => (
      <TranscriptsPanel
        key={transcriptsLink?.key}
        initialSourceFilter={transcriptsLink?.source}
        initialActiveDay={transcriptsLink?.day}
        initialFind={transcriptsLink?.find}
        translation={{
          enabled: settings.transcription_translation_enabled,
          language: settings.transcription_translation_language,
          model: JSON.stringify([
            textProcessing.provider,
            textProcessing.provider === "custom"
              ? snapshot.chat_endpoint?.base_url
              : null,
            textProcessing.model,
          ]),
          configured: !textProcessing.blockedReason,
          blockedReason: textProcessing.blockedReason,
        }}
        customSources={settings.custom_sources}
        models={models}
        selectedModelId={settings.selected_model}
        autoPlayNext={settings.autoplay_next_transcript}
        reportBlockers={reportBlockers}
        onOpenCapture={() => navigate("capture")}
        onOpenReports={(runId) => openReports({ runId })}
        onTrashed={(entries) =>
          recordingsTrashed(entries.map((entry) => entry.transcript_path))
        }
        onOpenSettings={openSettings}
      />
    ),
    reports: () => (
      <ReportHistoryPanel
        key={reportsLink?.key}
        initialRunId={reportsLink?.runId}
        initiallyComposing={reportsLink?.compose}
        listRequest={listRequest}
        routes={reportRoutes}
        maxIterations={settings.llm_max_iterations}
        onOpenIntegrationSettings={() => openSettings("integrations")}
        onOpenReportSettings={() =>
          openSettings("integrations", "Summary provider")
        }
        onOpenSourceDay={(day) => openTranscripts({ source: "all", day })}
        onOpenMeetings={() => openMeetings(null)}
        onOpenMeeting={openMeetings}
      />
    ),
    activity: () => (
      <QueuePanel
        key={activityVisit}
        nowMs={attention.nowMs}
        queue={queue}
        models={models}
        selectedModelId={settings.selected_model}
        canProcessTranscription={canProcessTranscription}
        onImportAudioFiles={() => void runAction(backend.chooseAudioFiles)}
        onEnqueueBacklog={() =>
          void runAction(() => backend.enqueueBacklog(settings.save_root))
        }
        onMarkAllRead={() => void runAction(backend.markAllActivityRead)}
        onCancelCurrent={() =>
          void runAction(backend.cancelCurrentTranscription)
        }
        onCancelJob={(id) =>
          void runAction(() => backend.cancelActivityJob(id))
        }
        onProcessNext={() => void runAction(backend.processNextTranscription)}
        onRetry={(id) => void runAction(() => backend.retryJob(id))}
        onSkip={(id) => void runAction(() => backend.skipJob(id))}
        onOpenFolder={(path) =>
          void runAction(() => backend.openTranscriptFolder(path))
        }
        onOpenSettings={openSettings}
        onTrash={trashJobs}
        onReprocess={(ids, modelId) =>
          runAction(() => backend.reprocessJobs(ids, modelId))
        }
      />
    ),
    webhooks: () => (
      <WebhooksPanel
        settings={settings.live_transcription_webhook}
        onOpenSettings={() => openSettings("integrations", "Enable webhook")}
      />
    ),
    costs: () => (
      <Suspense fallback={null}>
        <TranscriptionCostsPage
          models={models}
          onBack={() => openSettings("models")}
        />
      </Suspense>
    ),
    settings: () => (
      <SettingsPage
        section={settingsSection}
        target={settingsTarget}
        snapshot={snapshot}
        actions={settingsActions}
      />
    ),
  };

  const capsule = (
    <LiveCapsule
      status={status}
      dictation={dictation.state}
      meetingRecording={meetingRecording}
      sourceLabel={capturing ? detected?.label : null}
      latestText={latestText}
      waitingCount={status.queue.pending_count + status.queue.running_count}
      textOnPage={route === "capture"}
      compact={sidebarHidden}
      busy={busy}
      startDisabledReason={startDisabledReason}
      onStart={() => void startCapture()}
      onStop={stopCapture}
      onStopMeeting={() =>
        void backend.stopManualMeetingRecording().catch(reportError)
      }
      onStopSource={() => detected && void stopSource(detected)}
      onCancelDictation={() => void cancelDictation()}
      onOpenCapture={() => navigate("capture")}
      onOpenMeetings={() => navigate("meetings")}
    />
  );

  return (
    <AppUpdates>
      <Tabs.Root
        orientation="vertical"
        // Cloud usage is a page inside Transcription. With no section chosen, a
        // click on Transcription leads back to it.
        value={route === "costs" ? "" : settingsSection}
        onValueChange={(value) => {
          navigate("settings");
          setSettingsSection(value as SettingsSection);
        }}
        className="contents"
      >
        <AppFrame
          sidebarHidden={sidebarHidden}
          onToggleSidebar={toggleSidebar}
          capsule={capsule}
          sidebar={
            inSettings(route) ? (
              <SettingsSidebar
                section={route === "costs" ? "models" : settingsSection}
                onBack={() => navigate(routeBeforeSettings.current)}
                onJump={openSetting}
                capsule={capsule}
              />
            ) : (
              <AppSidebar
                activeRoute={route}
                queueAttentionCount={attention.attention?.count ?? 0}
                queueAttentionTone={attention.attention?.tone ?? "warning"}
                onNavigate={navigate}
                onOpenCommands={() => setCommandsOpen(true)}
                capsule={capsule}
              />
            )
          }
        >
          <CorrectWordContext value={setWrongWord}>
            <OpenPassageContext value={(id, ms) => openMeetings(id, "", ms)}>
              <AppPageRouter route={route} pages={pages} />
            </OpenPassageContext>
          </CorrectWordContext>
        </AppFrame>
        <CommandPalette
          open={commandsOpen}
          onOpenChange={setCommandsOpen}
          actions={commandActions}
          onNavigate={byKey(navigate)}
          onOpenSettings={byKey(openSettings)}
          onOpenTranscript={byKey((entry, query) => {
            const [match] = findInText(entry.text, query);
            openTranscripts({
              source: "all",
              day: transcriptDay(entry),
              find: { query, path: entry.transcript_path, start: match.start },
            });
          })}
          onOpenMeeting={openMeetings}
        />
        <CorrectWordDialog
          heard={wrongWord}
          settings={settings}
          onPatch={saveSettings}
          onClose={() => setWrongWord(null)}
        />
        {touring === null ? null : (
          <Suspense fallback={null}>
            <WelcomeTour
              open={touring}
              settings={settings}
              permissions={snapshot.permissions}
              canStartInput={!live && startDisabledReason === null}
              onPatch={(patch) => void patchSettings(patch)}
              onAllow={(permission) =>
                ({
                  microphone: settingsActions.onRequestMicrophonePermission,
                  accessibility:
                    settingsActions.onRequestAccessibilityPermission,
                  screen_recording:
                    settingsActions.onRequestScreenRecordingPermission,
                })[permission]()
              }
              onStartInput={() => {
                closeTour();
                navigate("capture");
                void startCapture();
              }}
              onClose={closeTour}
            />
          </Suspense>
        )}
        <Toaster />
      </Tabs.Root>
    </AppUpdates>
  );
}
