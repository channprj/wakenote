import { fireEvent } from "@testing-library/react";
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

const ROW_HEIGHT = 40;
const VIEW = { top: 100, height: 400 };

/** Gives every list row a height, so tests can see where a row is on screen. */
export function installRowLayout() {
  Element.prototype.scrollBy = function (this: Element, ...[, y]: unknown[]) {
    this.scrollTop += Number(y);
  } as Element["scrollBy"];
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      if (this.matches('[data-slot="page-body"]')) {
        return new DOMRect(0, VIEW.top, 800, VIEW.height);
      }
      if (this.tagName !== "LI") return new DOMRect();
      const index = [...document.getElementsByTagName("li")].indexOf(
        this as HTMLLIElement,
      );
      const top = VIEW.top + index * ROW_HEIGHT - pageBody().scrollTop;
      return new DOMRect(0, top, 800, ROW_HEIGHT);
    },
  );
}

const matches = Element.prototype.matches;

/** jsdom guesses this; a browser shows focus only to someone at the keyboard. */
export function installFocusVisible(visible: boolean) {
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (
    this: Element,
    selector: string,
  ) {
    return selector === ":focus-visible"
      ? visible && this === document.activeElement
      : matches.call(this, selector);
  });
}

export function pageBody(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-slot="page-body"]')!;
}

export function scrollPageTo(top: number) {
  pageBody().scrollTop = top;
  fireEvent.scroll(pageBody());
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
