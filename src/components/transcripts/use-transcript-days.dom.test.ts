// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  loadTranscriptDays,
  loadTranscriptsForDay,
  rebuildTranscriptDayIndex,
} from "@/lib/tauri-client";
import type { RecentTranscript } from "@/lib/types";
import { DAY, deferred, transcript } from "./test-helpers";
import { useTranscriptDays } from "./use-transcript-days";

vi.mock("@/lib/tauri-client", () => ({
  loadTranscriptDays: vi.fn(),
  loadTranscriptsForDay: vi.fn(),
  rebuildTranscriptDayIndex: vi.fn(),
}));

const loadDay = vi.mocked(loadTranscriptsForDay);
/** Answers of the reads that have started, in order. */
let answers: ReturnType<typeof deferred<RecentTranscript[]>>[] = [];
const nextAnswer = () => {
  const answer = deferred<RecentTranscript[]>();
  answers.push(answer);
  return answer.promise;
};
const texts = (entries?: readonly RecentTranscript[]) =>
  entries?.map((entry) => entry.text);

beforeEach(() => {
  answers = [];
  vi.mocked(loadTranscriptDays).mockReset().mockResolvedValue([]);
  loadDay.mockReset().mockImplementation(nextAnswer);
  vi.mocked(rebuildTranscriptDayIndex)
    .mockReset()
    .mockImplementation(nextAnswer);
});
afterEach(cleanup);

async function openedDays() {
  const hook = renderHook(() => useTranscriptDays());
  await act(async () => hook.result.current.openDay(DAY));
  return hook;
}

it("reads a day one at a time, so the last answer is the newest", async () => {
  const { result } = await openedDays();
  await act(async () => {
    for (let index = 0; index < 20; index += 1) {
      void result.current.refreshDay(DAY);
    }
  });
  expect(loadDay).toHaveBeenCalledTimes(1);
  await act(async () => answers[0].resolve([transcript({ text: "one" })]));
  expect(loadDay).toHaveBeenCalledTimes(2);
  await act(async () =>
    answers[1].resolve([
      transcript({ text: "one" }),
      transcript({ text: "two" }),
    ]),
  );
  expect(texts(result.current.entriesByDay.get(DAY))).toEqual(["one", "two"]);
  expect(loadDay).toHaveBeenCalledTimes(2);
});

it("keeps the more thorough of the reads that wait", async () => {
  const { result } = await openedDays();
  await act(async () => {
    result.current.reloadDay(DAY);
    void result.current.refreshDay(DAY);
  });
  await act(async () => answers[0].resolve([]));
  expect(rebuildTranscriptDayIndex).toHaveBeenCalledWith(DAY, true);
  expect(result.current.reloadingDay).toBe(DAY);
  await act(async () => answers[1].resolve([]));
  expect(result.current.reloadingDay).toBeNull();
  expect(loadDay).toHaveBeenCalledTimes(1);
});

it("reads an opened day once, and again only after a failure", async () => {
  const { result } = await openedDays();
  await act(async () => answers[0].reject(new Error("Folder is offline")));
  expect(result.current.errorByDay.get(DAY)).toBe("Folder is offline");
  expect(result.current.entriesByDay.has(DAY)).toBe(false);

  await act(async () => result.current.openDay(DAY));
  await act(async () => answers[1].resolve([transcript()]));
  expect(result.current.errorByDay.has(DAY)).toBe(false);
  await act(async () => result.current.openDay(DAY));
  expect(loadDay).toHaveBeenCalledTimes(2);
});

it("keeps unchanged entries, and what was read when a refresh fails", async () => {
  const { result } = await openedDays();
  await act(async () => answers[0].resolve([transcript({ text: "one" })]));
  const [first] = result.current.entriesByDay.get(DAY) ?? [];
  await act(async () => void result.current.refreshDay(DAY));
  await act(async () =>
    answers[1].resolve([
      transcript({ text: "two" }),
      transcript({ text: "one" }),
    ]),
  );
  expect(result.current.entriesByDay.get(DAY)?.[1]).toBe(first);
  await act(async () => void result.current.refreshDay(DAY));
  await act(async () => answers[2].reject(new Error("Folder is offline")));
  expect(result.current.entriesByDay.get(DAY)).toHaveLength(2);
});

it("lowers the count of a day with the entries that are removed", async () => {
  const other = { day: "2026-05-09", count: 2 };
  vi.mocked(loadTranscriptDays).mockResolvedValue([
    { day: DAY, count: 3 },
    other,
  ]);
  const { result } = await openedDays();
  const [one, two] = ["one", "two"].map((text) => transcript({ text }));
  await act(async () => answers[0].resolve([one, two]));
  act(() => result.current.removeEntries(new Set([one.transcript_path])));
  expect(texts(result.current.entriesByDay.get(DAY))).toEqual(["two"]);
  expect(result.current.days).toEqual([{ day: DAY, count: 2 }, other]);
});

it("starts no waiting read after it is closed", async () => {
  const { result, unmount } = await openedDays();
  await act(async () => void result.current.refreshDay(DAY));
  unmount();
  await act(async () => answers[0].resolve([]));
  expect(loadDay).toHaveBeenCalledTimes(1);
});
