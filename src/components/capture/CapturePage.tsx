import { ArrowRightIcon, MicIcon, SquareIcon } from "lucide-react";
import { LiveWaveform } from "@/components/audio/LiveWaveform";
import { liveCapsuleState } from "@/components/shell/LiveCapsule";
import { Page } from "@/components/shell/Page";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { isCallSource } from "@/hooks/use-source-capture";
import { t } from "@/i18n";
import type { ActivityAttention } from "@/lib/activity-attention";
import {
  inputAvailability,
  isInputRunning,
  isLiveInputStreamErrored,
  startLiveCaptureDisabledReason,
} from "@/lib/capture-controls";
import { captureNotices } from "@/lib/capture-notices";
import {
  COMPACT_RECENT_TRANSCRIPT_LIMIT,
  livePreviewPresentation,
  RECENT_TRANSCRIPT_LIMIT,
} from "@/lib/live-transcripts";
import { isUsableModel } from "@/lib/models";
import type { PrimaryRoute, SettingsSection } from "@/lib/navigation";
import type { TranscriptEntry } from "@/lib/transcript-log";
import type {
  AppSettings,
  AppSnapshot,
  DictationStage,
  SourcePayload,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { CaptureNotices } from "./CaptureNotices";
import { LiveTranscriptList } from "./LiveTranscriptList";
import { SensitivityPopover } from "./SensitivityPopover";
import { MicrophoneMenu, ModelMenu } from "./SourceMenus";

export interface CapturePageProps {
  snapshot: AppSnapshot;
  activityAttention: ActivityAttention | null;
  transcriptEntries: TranscriptEntry[];
  /** The app whose sound is being recorded, or was until someone stopped it. */
  source?: SourcePayload | null;
  sourceStopped?: boolean;
  dictation?: DictationStage;
  meetingRecording?: boolean;
  busy: boolean;
  onStart: () => void;
  onStop: () => void;
  onStopSource?: () => void;
  onResumeSource?: () => void;
  onPatch: (patch: Partial<AppSettings>) => void;
  onChooseSaveRoot: () => void;
  onListMicrophones: () => void;
  onOpenSettings: (section: SettingsSection, label?: string) => void;
  onNavigate: (route: PrimaryRoute) => void;
}

export function CapturePage({
  snapshot,
  activityAttention,
  transcriptEntries,
  source = null,
  sourceStopped = false,
  dictation = "idle",
  meetingRecording = false,
  busy,
  onStart,
  onStop,
  onStopSource,
  onResumeSource,
  onPatch,
  onChooseSaveRoot,
  onListMicrophones,
  onOpenSettings,
  onNavigate,
}: CapturePageProps) {
  const { settings, status, microphones, models } = snapshot;
  const running = isInputRunning(status);
  const state = liveCapsuleState(
    // This page is about the microphone, and the line below tells what is left
    // to transcribe.
    status.tray_state === "transcribing"
      ? { ...status, tray_state: "idle" }
      : status,
    dictation,
    meetingRecording,
  );
  const startReason = startLiveCaptureDisabledReason(
    settings,
    status,
    inputAvailability(settings, microphones).canStart,
  );
  const guidance =
    otherRecording(dictation, meetingRecording) ??
    captureGuidance(snapshot, startReason);
  const preview = livePreviewPresentation(settings.selected_model, models);
  const chosen = models.find((model) => model.id === settings.selected_model);
  const previewDiffers =
    settings.transcription_enabled &&
    chosen !== undefined &&
    isUsableModel(chosen) &&
    preview.previewModelId !== settings.selected_model;

  return (
    <Page slot="capture" title={t("Capture")}>
      <CaptureNotices
        notices={captureNotices(snapshot, activityAttention)}
        onOpen={(target) =>
          target === "activity" ? onNavigate(target) : onOpenSettings(target)
        }
        onKeepFolder={() => onPatch({ save_root: settings.save_root })}
        onChangeFolder={onChooseSaveRoot}
      />

      {source ? (
        <section
          aria-label={t("{source} recording", { source: source.label })}
          className="mb-8 flex animate-page-in items-center gap-3 rounded-xl bg-card px-4 py-3 ring-1 ring-border compact:mb-2 compact:rounded-lg compact:py-1 compact:pr-1 compact:pl-3"
        >
          <span
            aria-hidden="true"
            className={cn(
              "mx-1 size-2 shrink-0 rounded-full",
              sourceStopped ? "bg-faint" : "animate-pulse-dot bg-primary",
            )}
          />
          <div className="min-w-0 flex-1 compact:flex compact:flex-wrap compact:gap-x-2">
            <p role="status" className="truncate font-medium">
              {t(
                sourceStopped ? "Not recording {source}" : "Recording {source}",
                { source: source.label },
              )}
            </p>
            <p className="text-muted-foreground">
              {sourceStopped
                ? t("It stays off until you resume it.")
                : !isCallSource(source.source_id)
                  ? t("The sound of {app} is being saved.", {
                      app: source.app_name,
                    })
                  : running
                    ? t(
                        "Your microphone is included. The call is saved in Meetings.",
                      )
                    : t(
                        "Your microphone is off, so only the other side is recorded.",
                      )}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={sourceStopped ? onResumeSource : onStopSource}
          >
            {sourceStopped ? t("Resume") : t("Stop recording")}
          </Button>
        </section>
      ) : null}

      <section
        aria-label={t("Recorder")}
        className="pt-3 compact:grid compact:grid-cols-[auto_minmax(0,1fr)] compact:items-center compact:gap-x-4 compact:pt-1"
      >
        <div className="flex items-start gap-4 compact:col-span-2 compact:items-center">
          <div className="min-w-0 flex-1 compact:flex compact:flex-wrap compact:items-baseline compact:gap-x-3">
            <h2
              data-tone={state.tone}
              className="text-3xl font-semibold tracking-[-0.02em] compact:text-xl compact:tracking-[-0.012em]"
            >
              {state.label}
            </h2>
            <p className="mt-1 flex min-h-7 flex-wrap items-center gap-x-2 text-base text-muted-foreground compact:mt-0 compact:text-sm">
              {guidance.text}
              {guidance.fix ? (
                <Button
                  type="button"
                  size="sm"
                  variant="link"
                  className="px-0 text-base compact:text-sm"
                  onClick={() => guidance.fix && onPatch(guidance.fix.patch)}
                >
                  {guidance.fix.label}
                </Button>
              ) : null}
            </p>
          </div>
          {meetingRecording ? (
            // Stop input would not stop what the heading says is running.
            <Button
              type="button"
              size="lg"
              variant="secondary"
              onClick={() => onNavigate("meetings")}
              className="mt-0.5 min-w-34 compact:mt-0 compact:h-8 compact:text-sm"
            >
              {t("Open Meetings")}
            </Button>
          ) : (
            <Button
              type="button"
              size="lg"
              variant={running ? "secondary" : "default"}
              disabled={busy || (!running && startReason !== null)}
              onClick={running ? onStop : onStart}
              className="mt-0.5 min-w-34 compact:mt-0 compact:h-8 compact:text-sm"
            >
              {busy ? (
                <Spinner data-icon="inline-start" />
              ) : running ? (
                <SquareIcon
                  data-icon="inline-start"
                  className="size-3.5! fill-current"
                />
              ) : (
                <MicIcon data-icon="inline-start" />
              )}
              {running ? t("Stop input") : t("Start input")}
            </Button>
          )}
        </div>

        <LiveWaveform
          state={state.waveform}
          className="mt-4 h-24 compact:order-1 compact:mt-0 compact:h-8 compact:max-[900px]:col-span-2"
        />

        <div
          role="group"
          aria-label={t("Input options")}
          className="-mx-2.5 mt-3 flex min-w-0 flex-wrap items-center gap-1 compact:mt-0"
        >
          <MicrophoneMenu
            settings={settings}
            microphones={microphones}
            onPatch={onPatch}
            onOpen={onListMicrophones}
            onManage={() => onOpenSettings("audio")}
          />
          <ModelMenu
            selectedModelId={settings.selected_model}
            models={models}
            onPatch={onPatch}
            onManage={() => onOpenSettings("models")}
          />
          <SensitivityPopover
            thresholdDbfs={settings.threshold_dbfs}
            status={status}
            onPatch={onPatch}
            onManage={() => onOpenSettings("audio", "Threshold")}
          />
        </div>
      </section>

      <section aria-labelledby="capture-latest" className="mt-8 border-t pt-5 compact:mt-2 compact:pt-1.5">
        <div className="mb-1 flex items-center justify-between gap-3 compact:mb-0">
          <h2 id="capture-latest" className="text-base font-semibold">
            {t("Latest|transcripts")}
          </h2>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="-mr-2.5"
            onClick={() => onNavigate("transcripts")}
          >
            {t("All transcripts")}
            <ArrowRightIcon data-icon="inline-end" />
          </Button>
        </div>
        {previewDiffers ? (
          <p className="mb-2 text-xs text-muted-foreground">
            {preview.description}
          </p>
        ) : null}
        <LiveTranscriptList
          entries={transcriptEntries}
          limit={
            settings.interface_density === "compact"
              ? COMPACT_RECENT_TRANSCRIPT_LIMIT
              : RECENT_TRANSCRIPT_LIMIT
          }
          liveActive={running}
          onSetUpDictation={
            settings.dictation_enabled
              ? undefined
              : () => onOpenSettings("dictation", "Dictate with a shortcut")
          }
        />
      </section>
    </Page>
  );
}

interface Guidance {
  text: string;
  fix?: { label: string; patch: Partial<AppSettings> };
}

/** What else uses the microphone, which the heading then names. */
function otherRecording(
  dictation: DictationStage,
  meetingRecording: boolean,
): Guidance | null {
  if (dictation === "recording") {
    return { text: t("What you say goes to the app you are typing in.") };
  }
  if (dictation === "transcribing") {
    return { text: t("The text goes to the app you are typing in.") };
  }
  return meetingRecording
    ? { text: t("The microphone is recording a meeting.") }
    : null;
}

/** One sentence on what happens next, and the switch that unblocks it. */
function captureGuidance(
  { settings, status, queue }: AppSnapshot,
  startReason: string | null,
): Guidance {
  if (settings.pause_all) {
    return {
      text: t("All capture is paused."),
      fix: { label: t("Resume"), patch: { pause_all: false } },
    };
  }
  if (!settings.recording_enabled) {
    return {
      text: t("Recording is turned off."),
      fix: { label: t("Turn on"), patch: { recording_enabled: true } },
    };
  }
  if (isLiveInputStreamErrored(status)) {
    return {
      text: t(
        "Nothing is being recorded. WakeNote is trying to reconnect the microphone.",
      ),
    };
  }
  if (!settings.transcription_enabled) {
    return {
      text: t("Transcription is off, so only audio is saved."),
      fix: { label: t("Turn on"), patch: { transcription_enabled: true } },
    };
  }
  if (isInputRunning(status)) {
    return {
      text:
        status.tray_state === "recording"
          ? t("Recording until the next pause.")
          : t("Recording starts when someone speaks."),
    };
  }
  if (startReason) return { text: `${startReason}.` };
  const waiting = queue.pending_count + queue.running_count;
  if (status.tray_state === "transcribing" && waiting > 0) {
    return {
      text: t(
        waiting === 1
          ? "{count} recording left to transcribe."
          : "{count} recordings left to transcribe.",
        { count: waiting },
      ),
    };
  }
  return { text: t("WakeNote records speech and skips the silence.") };
}
