// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest";

type Handler = (event: { payload: { levels: number[] } }) => void;
const native = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name: string, handler: unknown) => {
    native.set(name, handler);
    return () => native.delete(name);
  }),
}));

import { subscribeRecordingLevel } from "./live-levels";

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
});

it("draws only the dictation microphone while dictating", async () => {
  vi.useFakeTimers();
  Object.assign(window, { __TAURI_INTERNALS__: {} });
  const heard: number[] = [];
  const stop = subscribeRecordingLevel((level) => heard.push(level));
  await vi.waitFor(() => expect(native.size).toBe(2));
  const emit = (name: string, level: number) =>
    (native.get(name) as Handler)({ payload: { levels: [level] } });

  emit("overlay-level", 0.8);
  emit("dictation-overlay-level", 0.1);
  emit("overlay-level", 0.9);
  expect(heard).toEqual([0.8, 0.1]);

  vi.advanceTimersByTime(600);
  emit("overlay-level", 0.7);
  expect(heard).toEqual([0.8, 0.1, 0.7]);

  stop();
  expect(native.size).toBe(0);
});
