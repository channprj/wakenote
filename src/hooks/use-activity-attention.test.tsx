// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIVITY_WARNING_WINDOW_MS } from "@/lib/activity-attention";
import type { QueueJob } from "@/lib/types";
import { useActivityAttention } from "./use-activity-attention";

const occurredAt = Date.parse("2026-08-04T00:00:00.000Z");

function warningJob(id = 1, at = occurredAt): QueueJob {
  return {
    id,
    audio_path: `/tmp/${id}.wav`,
    model_id: "whisper-medium",
    status: "completed",
    issue: {
      severity: "warning",
      code: "transcript_artifact",
      message: "Transcript may contain an artifact",
      occurred_at: new Date(at).toISOString(),
    },
  };
}

describe("useActivityAttention", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("expires a warning at exactly ten minutes without an interval", () => {
    vi.setSystemTime(occurredAt + ACTIVITY_WARNING_WINDOW_MS - 1);
    const intervalSpy = vi.spyOn(window, "setInterval");
    const { result, unmount } = renderHook(() =>
      useActivityAttention([warningJob()]),
    );

    expect(result.current.attention?.tone).toBe("warning");
    expect(vi.getTimerCount()).toBe(1);
    expect(intervalSpy).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(1));
    expect(result.current.attention).toBeNull();
    // Only the end of the day is left to wait for.
    expect(vi.getTimerCount()).toBe(1);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
    intervalSpy.mockRestore();
  });

  it("clears the old timeout when a newer warning changes the boundary", () => {
    vi.setSystemTime(occurredAt + 1_000);
    const { result, rerender, unmount } = renderHook(
      ({ jobs }) => useActivityAttention(jobs),
      { initialProps: { jobs: [warningJob()] } },
    );
    expect(vi.getTimerCount()).toBe(1);

    const newerAt = occurredAt + 900;
    rerender({ jobs: [warningJob(2, newerAt)] });
    expect(result.current.attention?.nextExpiryAt).toBe(
      newerAt + ACTIVITY_WARNING_WINDOW_MS,
    );
    expect(vi.getTimerCount()).toBe(1);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  describe("without any job changing", () => {
    const jobs: QueueJob[] = [];
    const day = (nowMs: number) => new Date(nowMs).getDate();
    const mount = () => renderHook(() => useActivityAttention(jobs));

    it("moves to each new local day at midnight", () => {
      vi.setSystemTime(new Date(2026, 7, 4, 23, 59, 59));
      const { result } = mount();
      expect(day(result.current.nowMs)).toBe(4);
      act(() => vi.advanceTimersByTime(999));
      expect(day(result.current.nowMs)).toBe(4);
      act(() => vi.advanceTimersByTime(1));
      expect(day(result.current.nowMs)).toBe(5);
      act(() => vi.advanceTimersByTime(24 * 60 * 60_000));
      expect(day(result.current.nowMs)).toBe(6);
    });

    it.each([
      ["focus", () => window],
      ["visibilitychange", () => document],
    ] as const)("catches up on %s after the Mac slept", (type, target) => {
      vi.setSystemTime(new Date(2026, 7, 4, 22));
      const { result } = mount();
      const before = result.current;
      act(() => void target().dispatchEvent(new Event(type)));
      expect(result.current).toBe(before);

      // The clock moves on, but the timers do not.
      vi.setSystemTime(new Date(2026, 7, 6, 8));
      act(() => void target().dispatchEvent(new Event(type)));
      expect(day(result.current.nowMs)).toBe(6);
      expect(vi.getTimerCount()).toBe(1);
    });

    it("releases its listeners", () => {
      const spies = [window, document].map((target) => ({
        added: vi.spyOn(target, "addEventListener"),
        removed: vi.spyOn(target, "removeEventListener"),
      }));
      const { unmount } = mount();
      const mine = spies.map(({ added }) =>
        added.mock.calls.filter(([type]) =>
          ["focus", "visibilitychange"].includes(type),
        ),
      );
      expect(mine.map((calls) => calls.length)).toEqual([1, 1]);
      unmount();
      spies.forEach(({ added, removed }, index) => {
        for (const [type, listener] of mine[index]) {
          expect(removed).toHaveBeenCalledWith(type, listener);
        }
        added.mockRestore();
        removed.mockRestore();
      });
    });
  });
});
