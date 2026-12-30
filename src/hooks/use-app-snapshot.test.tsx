// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import type { AppSnapshot } from "@/lib/types";

const backend = vi.hoisted(() => ({
  saveSettingsPatch: vi.fn(),
  loadRecentTranscripts: vi.fn(),
}));
vi.mock("@/lib/tauri-client", async (original) => ({
  ...(await original<object>()),
  ...backend,
}));

import { useAppSnapshot } from "./use-app-snapshot";

afterEach(cleanup);

function pendingSave() {
  let finish = () => {};
  backend.saveSettingsPatch.mockReturnValue(
    new Promise<AppSnapshot>((resolve) => {
      finish = () => resolve(mockSnapshot());
    }),
  );
  return () => finish();
}

describe("recent transcripts", () => {
  it("are a new list after each refresh, even with the same words", async () => {
    backend.loadRecentTranscripts.mockImplementation(async () => [
      { transcript_path: "/tmp/one.txt", text: "spoken words" },
    ]);
    const { result } = renderHook(() =>
      useAppSnapshot({ awaitingAutoStart: false }),
    );
    await act(() => result.current.refreshTranscripts());
    const first = result.current.snapshot.recent_transcripts;
    await act(() => result.current.refreshTranscripts());
    const second = result.current.snapshot.recent_transcripts;
    expect(second).not.toBe(first);
    // The rows did not change, so nothing that shows one renders again.
    expect(second[0]).toBe(first[0]);

    await act(() => result.current.refreshQuietly());
    expect(result.current.snapshot.recent_transcripts).toBe(second);
  });
});

describe("busy", () => {
  it("stays off while a setting is saved, so Stop keeps working", async () => {
    const finish = pendingSave();
    const { result } = renderHook(() =>
      useAppSnapshot({ awaitingAutoStart: false }),
    );
    let saved = Promise.resolve();
    await act(async () => {
      saved = result.current.saveSettings({ threshold_dbfs: -40 });
    });
    expect(result.current.busy).toBe(false);

    await act(async () => {
      finish();
      await saved;
    });
    expect(result.current.busy).toBe(false);
  });

  it("ends with the action that set it, even during a save", async () => {
    const finish = pendingSave();
    const { result } = renderHook(() =>
      useAppSnapshot({ awaitingAutoStart: false }),
    );
    let stop = () => {};
    let action: Promise<unknown> = Promise.resolve();
    let saved = Promise.resolve();
    await act(async () => {
      action = result.current.perform(
        () => new Promise<void>((resolve) => (stop = resolve)),
      );
      saved = result.current.saveSettings({ threshold_dbfs: -40 });
    });
    expect(result.current.busy).toBe(true);

    await act(async () => {
      stop();
      await action;
    });
    expect(result.current.busy).toBe(false);
    await act(async () => {
      finish();
      await saved;
    });
  });
});
