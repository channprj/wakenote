import { useSyncExternalStore } from "react";
import type { AppStatus } from "./types";

/**
 * Microphone levels change many times a second. They live outside the app
 * snapshot so a new level repaints the meters without rendering every screen.
 */
type LiveLevels = Pick<AppStatus, "level" | "microphone_captures">;

let current: LiveLevels | null = null;
const listeners = new Set<() => void>();

export function publishLiveLevels(status: LiveLevels | null) {
  current = status && {
    level: status.level,
    microphone_captures: status.microphone_captures,
  };
  listeners.forEach((listener) => listener());
}

export function liveLevels(): LiveLevels | null {
  return current;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** `status` with the newest levels; use it wherever a level is displayed. */
export function useLiveStatus<Status extends LiveLevels>(
  status: Status,
): Status {
  const levels = useSyncExternalStore(subscribe, liveLevels, () => null);
  return levels ? { ...status, ...levels } : status;
}

const recordingListeners = new Set<(level: number) => void>();
let stopNative: (() => void) | null = null;

/**
 * Loudness (0..1) of the capture or dictation being recorded, about 20 times a
 * second. All callers share one native subscription, which ends with the last of them.
 */
export function subscribeRecordingLevel(
  listener: (level: number) => void,
): () => void {
  recordingListeners.add(listener);
  stopNative ??= listenToRecordingLevels();
  return () => {
    recordingListeners.delete(listener);
    if (recordingListeners.size > 0) return;
    stopNative?.();
    stopNative = null;
  };
}

function listenToRecordingLevels(): () => void {
  if (typeof window === "undefined" || !window.__TAURI_INTERNALS__) {
    return () => {};
  }
  let stopped = false;
  let dictatedAt = -Infinity;
  const unlisteners: Array<() => void> = [];
  void import("@tauri-apps/api/event")
    .then(async ({ listen }) => {
      for (const event of ["overlay-level", "dictation-overlay-level"]) {
        const unlisten = await listen<{ levels: number[] }>(
          event,
          ({ payload }) => {
            const now = performance.now();
            if (event === "dictation-overlay-level") dictatedAt = now;
            // App sound must not make a silent dictation microphone look alive.
            else if (now - dictatedAt < 500) return;
            const level = Math.min(
              1,
              Math.max(0, ...payload.levels.filter(Number.isFinite)),
            );
            recordingListeners.forEach((listener) => listener(level));
          },
        );
        if (stopped) unlisten();
        else unlisteners.push(unlisten);
      }
    })
    .catch((error: unknown) => {
      console.error(
        "[wakenote FE] failed to subscribe to recording levels",
        error,
      );
    });
  return () => {
    stopped = true;
    unlisteners.forEach((unlisten) => unlisten());
  };
}
