import { MicIcon, SquareIcon, XIcon } from "lucide-react";
import {
  LiveWaveform,
  type LiveWaveformState,
} from "@/components/audio/LiveWaveform";
import { Button } from "@/components/ui/button";
import { isInputRunning } from "@/lib/capture-controls";
import type { StatusTone } from "@/lib/status-summary";
import type { AppStatus, DictationStage } from "@/lib/types";
import { cn } from "@/lib/utils";
import { railHiddenClass } from "./Sidebar";

const DOT: Record<StatusTone, string> = {
  neutral: "bg-faint",
  primary: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
};

export function liveCapsuleState(
  status: Pick<
    AppStatus,
    "tray_state" | "live_input_active" | "runtime_warning"
  >,
  dictation: DictationStage,
  meetingRecording = false,
  sourceLabel: string | null = null,
): { label: string; tone: StatusTone; waveform: LiveWaveformState } {
  if (dictation === "recording") {
    return { label: "Dictating", tone: "primary", waveform: "recording" };
  }
  if (dictation === "transcribing") {
    return { label: "Writing dictation", tone: "primary", waveform: "idle" };
  }
  if (meetingRecording) {
    return {
      label: "Recording meeting",
      tone: "primary",
      waveform: "recording",
    };
  }
  if (sourceLabel) {
    return {
      label: `Recording ${sourceLabel}`,
      tone: "primary",
      waveform: "recording",
    };
  }
  if (isInputRunning(status)) {
    return status.tray_state === "recording"
      ? { label: "Recording", tone: "primary", waveform: "recording" }
      : { label: "Listening", tone: "success", waveform: "listening" };
  }
  if (status.tray_state === "transcribing") {
    return { label: "Transcribing", tone: "primary", waveform: "idle" };
  }
  if (status.tray_state === "paused") {
    return { label: "Paused", tone: "warning", waveform: "idle" };
  }
  if (status.tray_state === "error" || status.live_input_active) {
    return { label: "Needs attention", tone: "danger", waveform: "idle" };
  }
  return { label: "Mic off", tone: "neutral", waveform: "idle" };
}

/** Always-visible recording state and its one control, on every screen. */
export function LiveCapsule({
  status,
  dictation,
  meetingRecording = false,
  sourceLabel = null,
  latestText,
  busy,
  startDisabledReason,
  onStart,
  onStop,
  onStopMeeting,
  onStopSource,
  onCancelDictation,
  onOpenCapture,
  onOpenMeetings,
}: {
  status: Parameters<typeof liveCapsuleState>[0];
  dictation: DictationStage;
  meetingRecording?: boolean;
  /** The app whose sound is being recorded, such as Zoom. */
  sourceLabel?: string | null;
  latestText: string;
  busy: boolean;
  startDisabledReason: string | null;
  onStart: () => void;
  onStop: () => void;
  onStopMeeting?: () => void;
  onStopSource?: () => void;
  onCancelDictation: () => void;
  onOpenCapture: () => void;
  onOpenMeetings?: () => void;
}) {
  const state = liveCapsuleState(
    status,
    dictation,
    meetingRecording,
    sourceLabel,
  );
  const dictating = dictation === "recording" || dictation === "transcribing";
  const live =
    meetingRecording || sourceLabel !== null || isInputRunning(status);
  const stop = meetingRecording
    ? { label: "Stop and save meeting", run: onStopMeeting }
    : sourceLabel
      ? { label: `Stop recording ${sourceLabel}`, run: onStopSource }
      : { label: "Stop microphone", run: onStop };
  const text = latestText.trim();
  return (
    <section
      data-slot="live-capsule"
      data-dictation={dictation}
      data-live={live}
      aria-label="Recording status"
      className="mb-2 overflow-hidden rounded-xl bg-card shadow-raised ring-1 ring-border"
    >
      <div className="flex items-center gap-2 py-1.5 pr-1.5 pl-3 max-[900px]:group-data-[rail=true]/sidebar:flex-col max-[900px]:group-data-[rail=true]/sidebar:gap-0.5 max-[900px]:group-data-[rail=true]/sidebar:p-1.5">
        <button
          type="button"
          aria-label={`${state.label}. Open ${meetingRecording ? "Meetings" : "Capture"}`}
          title={state.label}
          onClick={meetingRecording ? onOpenMeetings : onOpenCapture}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-focus max-[900px]:group-data-[rail=true]/sidebar:size-6 max-[900px]:group-data-[rail=true]/sidebar:flex-none max-[900px]:group-data-[rail=true]/sidebar:justify-center"
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-2 shrink-0 rounded-full",
              DOT[state.tone],
              (live || dictating) && "animate-pulse-dot",
            )}
          />
          <span
            role="status"
            className="truncate max-[900px]:group-data-[rail=true]/sidebar:sr-only"
          >
            {state.label}
          </span>
        </button>
        {dictating ? (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="Cancel Dictation"
            title="Cancel dictation (Esc)"
            onClick={onCancelDictation}
          >
            <XIcon />
          </Button>
        ) : live ? (
          <Button
            type="button"
            size="icon-sm"
            variant="secondary"
            aria-label={stop.label}
            title={stop.label}
            disabled={busy}
            onClick={stop.run}
          >
            <SquareIcon className="size-3! fill-current" />
          </Button>
        ) : (
          <Button
            type="button"
            size="icon-sm"
            variant="secondary"
            aria-label="Start microphone"
            title={startDisabledReason ?? "Start input"}
            disabled={busy || startDisabledReason !== null}
            onClick={onStart}
          >
            <MicIcon />
          </Button>
        )}
      </div>
      <div
        data-open={live || dictating || Boolean(text)}
        className={cn("disclosure", railHiddenClass)}
      >
        <div className="min-h-0 overflow-hidden">
          {live || dictation === "recording" ? (
            <LiveWaveform
              state={state.waveform}
              barWidth={2}
              gap={2}
              className="h-6 px-3"
            />
          ) : null}
          {text ? (
            <div className="px-3 pt-0.5 pb-2.5">
              <p
                title={text}
                className="line-clamp-2 text-xs text-muted-foreground prose-text"
              >
                {text}
              </p>
            </div>
          ) : (
            <div className="h-2" />
          )}
        </div>
      </div>
    </section>
  );
}
