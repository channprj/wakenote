import { useEffect, useRef } from "react";

export interface TranscriptEventHandlers {
  /** A recording has its text, live or from the queue. */
  onSaved: (recordedAt: string | null, audioPath: string | null) => void;
  /** A recording could not be transcribed. */
  onFailed: (audioPath: string | null, error: string) => void;
  onDictationEnded: () => void;
}

interface RecordingPayload {
  recorded_at?: string | null;
  audio_path?: string | null;
  error?: string | null;
}

/** Listens for transcripts the backend finishes while the page is open. */
export function useTranscriptEvents(handlers: TranscriptEventHandlers) {
  const current = useRef(handlers);
  current.current = handlers;

  useEffect(() => {
    if (!window.__TAURI_INTERNALS__) return;
    let cancelled = false;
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
      await on<RecordingPayload>("live-transcript-final", (payload) =>
        current.current.onSaved(
          payload.recorded_at ?? null,
          payload.audio_path ?? null,
        ),
      );
      await on<RecordingPayload>("live-transcript-failed", (payload) =>
        current.current.onFailed(
          payload.audio_path ?? null,
          payload.error ?? "The recording could not be transcribed",
        ),
      );
      await on<{ state: string }>("dictation-state", ({ state }) => {
        if (state === "idle") current.current.onDictationEnded();
      });
    })();
    return () => {
      cancelled = true;
      for (const unlisten of unlisteners) unlisten();
    };
  }, []);
}
