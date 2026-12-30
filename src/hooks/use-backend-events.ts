import { useCallback, useEffect, useRef, useState } from "react";
import {
  type NativePermissionGuidancePayload,
  PERMISSION_GUIDANCE_EVENT,
} from "@/lib/permission-guidance";
import {
  loadDictationState,
  loadManualMeetingRecordingStatus,
} from "@/lib/tauri-client";
import {
  reduceTranscriptLog,
  type TranscriptEntry,
  type TranscriptEvent,
  withoutRecordings,
} from "@/lib/transcript-log";
import type {
  DictationStatePayload,
  ManualMeetingRecordingStatus,
  ModelFallbackPayload,
} from "@/lib/types";

type EventFields<Type extends TranscriptEvent["type"]> = Omit<
  Extract<TranscriptEvent, { type: Type }>,
  "type"
>;

const TRANSCRIPT_EVENTS: Record<string, (payload: never) => TranscriptEvent> = {
  "live-transcript-started": (payload: EventFields<"started">) => ({
    type: "started",
    ...payload,
  }),
  "live-transcript-partial": (payload: EventFields<"partial">) => ({
    type: "partial",
    ...payload,
  }),
  "live-transcript-committed": (payload: EventFields<"committed">) => ({
    type: "committed",
    ...payload,
  }),
  "live-transcript-final": (payload: EventFields<"final">) => ({
    type: "final",
    ...payload,
  }),
  "live-transcript-failed": (payload: EventFields<"failed">) => ({
    type: "failed",
    ...payload,
  }),
  "live-transcript-discarded": (payload: {
    source_key: string;
    chunk_id: number;
  }) => ({
    type: "committed",
    ...payload,
    audio_path: "",
    will_transcribe: false,
  }),
};

/** Changes that carry no state of their own; the snapshot is loaded again. */
const SNAPSHOT_EVENTS = [
  "source-capture-started",
  "source-capture-stopped",
  "source-capture-error",
  "dictionary-changed",
  "dictionary-file-error",
  "microphone-input-levels-changed",
  "live-input-changed",
  "settings-changed",
];

const ERROR_EVENTS = ["text-transform-error", "auto-type-error"];

export interface BackendEventHandlers {
  onSnapshotStale: () => void;
  onTranscriptSaved: () => void;
  onError: (message: string) => void;
  onPermissionRequired: () => void;
  onModelFallback: (payload: ModelFallbackPayload) => void;
}

/**
 * Listens to the backend for as long as the app is open. Payloads include
 * private transcripts, so their contents must never be logged.
 */
export function useBackendEvents(handlers: BackendEventHandlers) {
  const [transcriptLog, setTranscriptLog] = useState<TranscriptEntry[]>([]);
  const [dictation, setDictation] = useState<DictationStatePayload>({
    state: "idle",
    error: null,
  });
  const [meetingRecording, setMeetingRecording] = useState(false);
  const current = useRef(handlers);
  current.current = handlers;

  useEffect(() => {
    let cancelled = false;
    void loadDictationState()
      .then((state) => {
        if (!cancelled) setDictation(state);
      })
      .catch(() => {});
    void loadManualMeetingRecordingStatus()
      .then(({ state }) => {
        if (!cancelled) setMeetingRecording(state === "recording");
      })
      .catch(() => {});
    if (!window.__TAURI_INTERNALS__) {
      return () => {
        cancelled = true;
      };
    }

    const unlisteners: Array<() => void> = [];
    void (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      const on = async <Payload>(
        name: string,
        handle: (payload: Payload) => void,
      ) => {
        if (cancelled) return;
        const unlisten = await listen<Payload>(name, (event) => {
          if (!cancelled) handle(event.payload);
        });
        if (cancelled) unlisten();
        else unlisteners.push(unlisten);
      };
      for (const [name, parse] of Object.entries(TRANSCRIPT_EVENTS)) {
        await on<never>(name, (payload) => {
          const event = parse(payload);
          setTranscriptLog((entries) => reduceTranscriptLog(entries, event));
          if (event.type === "final") current.current.onTranscriptSaved();
        });
      }
      for (const name of SNAPSHOT_EVENTS) {
        await on(name, () => current.current.onSnapshotStale());
      }
      for (const name of ERROR_EVENTS) {
        await on(name, (payload) => current.current.onError(String(payload)));
      }
      await on<ModelFallbackPayload>(
        "transcription-model-fallback",
        (payload) => current.current.onModelFallback(payload),
      );
      const recordingsChanged = () => {
        current.current.onSnapshotStale();
        current.current.onTranscriptSaved();
      };
      await on("activity-changed", recordingsChanged);
      await on<DictationStatePayload>("dictation-state", (next) => {
        setDictation(next);
        if (next.error) current.current.onError(next.error);
        // A finished dictation adds an Activity job or a transcript.
        if (next.state === "idle") recordingsChanged();
      });
      await on<ManualMeetingRecordingStatus>(
        "manual-meeting-recording-state",
        ({ state }) => setMeetingRecording(state === "recording"),
      );
      await on<NativePermissionGuidancePayload>(PERMISSION_GUIDANCE_EVENT, () =>
        current.current.onPermissionRequired(),
      );
    })();

    return () => {
      cancelled = true;
      for (const unlisten of unlisteners) unlisten();
    };
  }, []);

  /** Drops recordings that no longer exist from the session's log. */
  const forgetRecordings = useCallback((paths: readonly string[]) => {
    setTranscriptLog((entries) => withoutRecordings(entries, paths));
  }, []);

  return {
    transcriptLog,
    forgetRecordings,
    dictation,
    setDictation,
    meetingRecording,
  };
}
