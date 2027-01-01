import { MicIcon, SquareIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import {
  LiveWaveform,
  type LiveWaveformState,
} from "@/components/audio/LiveWaveform";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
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
    return { label: t("Dictating"), tone: "primary", waveform: "recording" };
  }
  if (dictation === "transcribing") {
    return { label: t("Writing dictation"), tone: "primary", waveform: "idle" };
  }
  if (meetingRecording) {
    return {
      label: t("Recording meeting"),
      tone: "primary",
      waveform: "recording",
    };
  }
  if (sourceLabel) {
    return {
      label: t("Recording {source}", { source: sourceLabel }),
      tone: "primary",
      waveform: "recording",
    };
  }
  if (isInputRunning(status)) {
    return status.tray_state === "recording"
      ? { label: t("Recording|now"), tone: "primary", waveform: "recording" }
      : { label: t("Listening"), tone: "success", waveform: "listening" };
  }
  if (status.tray_state === "transcribing") {
    return { label: t("Transcribing"), tone: "primary", waveform: "idle" };
  }
  if (status.tray_state === "paused") {
    return { label: t("Paused"), tone: "warning", waveform: "idle" };
  }
  if (status.tray_state === "error" || status.live_input_active) {
    return { label: t("Needs attention"), tone: "danger", waveform: "idle" };
  }
  return { label: t("Mic off"), tone: "neutral", waveform: "idle" };
}

/** How long the result of a dictation stays before the queue count. */
const DICTATION_RESULT_MS = 10_000;

/** Whether `text` came from a dictation that just ended. */
function useFreshDictation(dictating: boolean, text: string): boolean {
  const [before, setBefore] = useState<string | null>(null);
  useEffect(() => {
    if (dictating) {
      setBefore(text);
      return;
    }
    const timer = window.setTimeout(() => setBefore(null), DICTATION_RESULT_MS);
    return () => window.clearTimeout(timer);
    // Only the text from before the dictation counts, not each later one.
  }, [dictating]);
  return before !== null && text !== before;
}

/**
 * Always-visible recording state and its one control, on every screen. `compact`
 * leaves only those two, for the title bar.
 */
export function LiveCapsule({
  status,
  dictation,
  meetingRecording = false,
  sourceLabel = null,
  latestText,
  waitingCount,
  textOnPage = false,
  compact = false,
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
  /** Recordings not transcribed yet. */
  waitingCount: number;
  /** The page shows the text and the count itself. */
  textOnPage?: boolean;
  compact?: boolean;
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
    ? { label: t("Stop and save meeting"), run: onStopMeeting }
    : sourceLabel
      ? {
          label: t("Stop recording {source}", { source: sourceLabel }),
          run: onStopSource,
        }
      : { label: t("Stop input"), run: onStop };
  const latest = latestText.trim();
  const freshDictation = useFreshDictation(dictating, latest);
  const queueOnly = !live && !dictating && status.tray_state === "transcribing";
  const count =
    waitingCount > 0
      ? t(
          waitingCount === 1
            ? "{count} recording left. Mic off."
            : "{count} recordings left. Mic off.",
          { count: waitingCount },
        )
      : "";
  // Words of a running dictation are not here yet, and a meeting shows none. The
  // last sentence would look like them.
  const wordless = dictating || (meetingRecording && !isInputRunning(status));
  const text =
    textOnPage || (wordless && !freshDictation)
      ? ""
      : queueOnly && !freshDictation
        ? count
        : latest;
  return (
    <section
      data-slot="live-capsule"
      data-dictation={dictation}
      data-live={live}
      aria-label={t("Recording status")}
      className={
        compact
          ? undefined
          : "mb-2 overflow-hidden rounded-xl bg-card shadow-raised ring-1 ring-border"
      }
    >
      {/* The sidebar holds the bottom edge still, so what grows goes above the
          button and never moves it away from the pointer. */}
      <div
        data-open={live || dictation === "recording"}
        className={cn("disclosure", compact ? "hidden" : railHiddenClass)}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="pt-2">
            <LiveWaveform
              state={state.waveform}
              barWidth={2}
              gap={2}
              className="h-6 px-3"
            />
          </div>
        </div>
      </div>
      <div
        data-open={Boolean(text)}
        className={cn("disclosure", compact ? "hidden" : railHiddenClass)}
      >
        <div className="min-h-0 overflow-hidden">
          {text ? (
            <p
              title={text}
              className="mx-3 mt-2 line-clamp-2 text-xs text-muted-foreground prose-text"
            >
              {text}
            </p>
          ) : null}
        </div>
      </div>
      <div
        className={cn(
          "flex items-center",
          !compact &&
            "gap-2 py-1.5 pr-1.5 pl-3 max-[900px]:group-data-[rail=true]/sidebar:flex-col max-[900px]:group-data-[rail=true]/sidebar:gap-0.5 max-[900px]:group-data-[rail=true]/sidebar:p-1.5",
        )}
      >
        <button
          type="button"
          aria-label={t(
            meetingRecording
              ? "{state}. Open Meetings"
              : "{state}. Open Capture",
            { state: state.label },
          )}
          title={state.label}
          onClick={meetingRecording ? onOpenMeetings : onOpenCapture}
          className={cn(
            "flex items-center rounded-md outline-none focus-visible:ring-3 focus-visible:ring-focus",
            compact
              ? "size-6 justify-center"
              : "min-w-0 flex-1 gap-2 text-left text-sm font-medium max-[900px]:group-data-[rail=true]/sidebar:size-6 max-[900px]:group-data-[rail=true]/sidebar:flex-none max-[900px]:group-data-[rail=true]/sidebar:justify-center",
          )}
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
            className={
              compact
                ? "sr-only"
                : "truncate max-[900px]:group-data-[rail=true]/sidebar:sr-only"
            }
          >
            {state.label}
          </span>
        </button>
        {/* Listening and Recording alternate with every pause in speech. A
            screen reader that said so would talk over the speaker. */}
        <span role="status" className="sr-only">
          {state.waveform === "listening" || state.label === t("Recording|now")
            ? t("Input is on")
            : state.label}
        </span>
        {dictating ? (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={t("Cancel Dictation")}
            title={t("Cancel dictation (Esc)")}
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
            aria-label={t("Start input")}
            title={startDisabledReason ?? t("Start input")}
            disabled={busy || startDisabledReason !== null}
            onClick={onStart}
          >
            <MicIcon />
          </Button>
        )}
      </div>
    </section>
  );
}
