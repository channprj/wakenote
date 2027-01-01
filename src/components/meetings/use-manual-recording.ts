import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, reportError } from "@/hooks/use-app-snapshot";
import {
  isTauriRuntime,
  loadManualMeetingRecordingStatus,
  startManualMeetingRecording,
  stopManualMeetingRecording,
} from "@/lib/tauri-client";
import type { ManualMeetingRecordingStatus } from "@/lib/types";

const IDLE: ManualMeetingRecordingStatus = {
  generation: 0,
  state: "off",
  meeting_id: null,
  started_at: null,
  elapsed_ms: 0,
  remaining_ms: 18_000_000,
  inputs: ["Microphone", "System Audio"],
  stop_reason: null,
  error: null,
};

export interface RecordingNotice {
  tone: "error" | "info";
  /** In English; shown with `t`. */
  title:
    | "Recording did not start"
    | "The recording could not be saved"
    | "Recording stopped at the 5-hour limit"
    | "Recording stopped early";
  description: string;
  meetingId: string | null;
}

/** Why the last recording did not start, or ended without anyone stopping it. */
export function recordingNotice(
  status: ManualMeetingRecordingStatus,
  startError: string | null,
): RecordingNotice | null {
  if (startError) {
    return {
      tone: "error",
      title: "Recording did not start",
      description: startError,
      meetingId: null,
    };
  }
  if (status.state === "error") {
    return {
      tone: "error",
      title: "The recording could not be saved",
      description: status.error ?? "Try recording again.",
      meetingId: null,
    };
  }
  if (status.state === "off" && status.stop_reason === "maximum_duration") {
    return {
      tone: "info",
      title: "Recording stopped at the 5-hour limit",
      description: "Everything up to that point is saved.",
      meetingId: status.meeting_id,
    };
  }
  if (status.state === "off" && status.stop_reason === "error") {
    return {
      tone: "error",
      title: "Recording stopped early",
      description:
        "WakeNote could not write the audio fast enough. Everything before that is saved.",
      meetingId: status.meeting_id,
    };
  }
  return null;
}

/**
 * The backend repeats why its last recording ended every time it is asked, so
 * a dismissed notice stays dismissed while the app runs.
 */
let dismissedGeneration = -1;

export function useManualRecording({
  requestPermission,
  onEnded,
}: {
  requestPermission: () => Promise<boolean>;
  /** A recording is over. `stopped` is the meeting the user just stopped. */
  onEnded: (stopped: string | null) => void;
}) {
  const [status, setStatus] = useState(IDLE);
  const [known, setKnown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(dismissedGeneration);
  const ended = useRef(onEnded);
  ended.current = onEnded;
  /** Answers and events carry the whole status, so only the newest counts. */
  const update = useRef(0);

  const ask = useCallback(
    async (request: () => Promise<ManualMeetingRecordingStatus>) => {
      const mine = ++update.current;
      const next = await request();
      if (mine === update.current) setStatus(next);
      return next;
    },
    [],
  );

  const poll = useCallback(() => {
    // A failed poll leaves the last known status; the next one tries again.
    void ask(loadManualMeetingRecordingStatus)
      .catch(() => undefined)
      .finally(() => setKnown(true));
  }, [ask]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    poll();
    if (isTauriRuntime()) {
      void import("@tauri-apps/api/event")
        .then(({ listen }) =>
          listen<ManualMeetingRecordingStatus>(
            "manual-meeting-recording-state",
            ({ payload }) => {
              if (disposed) return;
              update.current += 1;
              setStatus(payload);
              if (payload.state !== "recording") ended.current(null);
            },
          ),
        )
        .then((stop) => {
          if (disposed) stop();
          else unlisten = stop;
        })
        // Polling still follows the recording without the event.
        .catch(() => undefined);
    }
    return () => {
      disposed = true;
      update.current += 1;
      unlisten?.();
    };
  }, [poll]);

  const recording = status.state === "recording";
  useEffect(() => {
    // While a start or stop is under way, its own answer is the newest status.
    if (!recording || busy) return;
    const timer = window.setInterval(poll, 1_000);
    return () => window.clearInterval(timer);
  }, [busy, poll, recording]);

  const start = useCallback(async () => {
    setBusy(true);
    setStartError(null);
    try {
      if (await requestPermission()) await ask(startManualMeetingRecording);
    } catch (cause) {
      setStartError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }, [ask, requestPermission]);

  const stop = useCallback(async () => {
    setBusy(true);
    try {
      const next = await ask(stopManualMeetingRecording);
      ended.current(next.state === "off" ? next.meeting_id : null);
    } catch (cause) {
      reportError(cause);
    } finally {
      setBusy(false);
    }
  }, [ask]);

  const dismissNotice = useCallback(() => {
    setStartError(null);
    dismissedGeneration = status.generation;
    setDismissed(status.generation);
  }, [status.generation]);

  return {
    status,
    /** The backend has said whether a recording is under way. */
    known,
    recording,
    busy,
    notice:
      startError !== null || dismissed !== status.generation
        ? recordingNotice(status, startError)
        : null,
    start,
    stop,
    dismissNotice,
  };
}
