import { vi } from "vitest";
import type { RecentTranscript } from "@/lib/types";
import type { TranscriptsViewProps } from "../TranscriptsView";

export const DAY = "2026-05-10";

export function transcript(
  overrides: Partial<RecentTranscript> = {},
): RecentTranscript {
  return {
    transcript_path: `/tmp/WakeNote/20260510/${overrides.text ?? "one"}.txt`,
    audio_path: `/tmp/WakeNote/20260510/${overrides.text ?? "one"}.m4a`,
    recorded_at: "2026-05-10T01:02:03+09:00",
    text: "one",
    ...overrides,
  };
}

/** Props of the view with the given days read and every action accepted. */
export function viewProps(
  visible: Record<string, RecentTranscript[]>,
  hidden: Record<string, RecentTranscript[]> = {},
) {
  return {
    today: new Date("2026-05-10T12:00:00+09:00"),
    days: Object.entries(visible).map(([day, entries]) => ({
      day,
      count: entries.length + (hidden[day]?.length ?? 0),
    })),
    visibleByDay: new Map(Object.entries(visible)),
    hiddenByDay: new Map(Object.entries(hidden)),
    onReloadDay: vi.fn(),
    onExport: vi.fn(),
    onMergeAudio: vi.fn(),
    onReport: vi.fn(),
    onRegenerate: vi.fn(),
    onOpenFolder: vi.fn(),
    onSetHidden: vi.fn().mockResolvedValue(true),
    onTrash: vi.fn().mockResolvedValue(new Set<string>()),
  } satisfies TranscriptsViewProps;
}

/** Browser features the menus, selects, and player need but jsdom lacks. */
export function installDomStubs() {
  Object.assign(globalThis, {
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  });
  Object.assign(HTMLElement.prototype, {
    hasPointerCapture: () => false,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    scrollIntoView: () => {},
  });
  Object.assign(HTMLMediaElement.prototype, {
    load: () => {},
    pause: () => {},
    play: () => Promise.resolve(),
  });
  Object.assign(HTMLCanvasElement.prototype, { getContext: () => null });
}

/** A promise that the test settles. */
export function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Value>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}
