// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const tauri = vi.hoisted(() => ({
  handlers: new Map<string, (event: { payload: unknown }) => void>(),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (
    name: string,
    handler: (event: { payload: unknown }) => void,
  ) => {
    tauri.handlers.set(name, handler);
    return () => tauri.handlers.delete(name);
  },
}));
vi.mock("@/lib/tauri-client", async (original) => ({
  ...(await original<object>()),
  loadDictationState: async () => ({ state: "idle", error: null }),
  loadManualMeetingRecordingStatus: async () => ({ state: "idle" }),
}));

import { useBackendEvents } from "./use-backend-events";

beforeEach(() => {
  tauri.handlers.clear();
  vi.stubGlobal("__TAURI_INTERNALS__", {});
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows a recording that was added to Activity while the window is idle", async () => {
  const handlers = {
    onSnapshotStale: vi.fn(),
    onTranscriptSaved: vi.fn(),
    onError: vi.fn(),
    onPermissionRequired: vi.fn(),
    onModelFallback: vi.fn(),
  };
  renderHook(() => useBackendEvents(handlers));
  await vi.waitFor(() =>
    expect(tauri.handlers.has("activity-changed")).toBe(true),
  );
  act(() => tauri.handlers.get("activity-changed")?.({ payload: null }));
  expect(handlers.onSnapshotStale).toHaveBeenCalledTimes(1);
  expect(handlers.onTranscriptSaved).toHaveBeenCalledTimes(1);
});

describe("dictation-state", () => {
  it("reports why a dictation failed, once, and nothing for one that worked", async () => {
    const handlers = {
      onSnapshotStale: vi.fn(),
      onTranscriptSaved: vi.fn(),
      onError: vi.fn(),
      onPermissionRequired: vi.fn(),
      onModelFallback: vi.fn(),
    };
    const { result } = renderHook(() => useBackendEvents(handlers));
    await vi.waitFor(() =>
      expect(tauri.handlers.has("dictation-state")).toBe(true),
    );
    const emit = (payload: unknown) =>
      act(() => tauri.handlers.get("dictation-state")?.({ payload }));

    emit({ state: "recording", error: null });
    emit({ state: "transcribing", error: null });
    expect(handlers.onError).not.toHaveBeenCalled();
    emit({ state: "idle", error: "Nothing was recorded. Mic is off." });
    expect(handlers.onError.mock.calls).toEqual([
      ["Nothing was recorded. Mic is off."],
    ]);
    expect(result.current.dictation.state).toBe("idle");
    emit({ state: "recording", error: null });
    emit({ state: "idle", error: null });
    expect(handlers.onError).toHaveBeenCalledTimes(1);
  });
});
