// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "./lib/app-state";
import { primaryModifierEventInit, primaryModifierKeyboard, shortcutHint, usesMetaModifier } from "./lib/primary-modifier";
import { formatLocalTimestamp } from "./lib/transcript-history";
import type { AppSnapshot, AppStatus, LlmReportHistoryItem } from "./lib/types";

const mocks = vi.hoisted(() => ({
  loadSnapshot: vi.fn<() => Promise<AppSnapshot>>(),
  loadLiveStatus: vi.fn<() => Promise<AppStatus>>(),
  loadRecentTranscripts: vi.fn().mockResolvedValue([]),
  loadRecentDictations: vi.fn().mockResolvedValue([]),
  copyLastDictation: vi.fn<() => Promise<boolean>>(),
  loadTranscriptDays: vi.fn().mockResolvedValue([]),
  loadTranscriptsForDay: vi.fn().mockResolvedValue([]),
  loadListVisibility: vi.fn().mockResolvedValue({
    meetings: [],
    transcripts: [],
    report_runs: [],
    legacy_reports: [],
  }),
  loadDictationState: vi.fn().mockResolvedValue({ state: "idle", error: null }),
  cancelDictation: vi.fn(),
  loadPermissionSnapshot: vi.fn(),
  requestMicrophonePermission: vi.fn(),
  listLlmReportHistory: vi.fn().mockResolvedValue([]),
  listLlmReportRuns: vi.fn().mockResolvedValue([]),
  loadLlmReportHistoryDetail: vi.fn(),
  saveSettingsPatch: vi.fn(),
  startLiveCapture: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
  showMainWindow: vi.fn(),
  focusMainWindow: vi.fn(),
}));

vi.mock("./lib/tauri-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./lib/tauri-client")>();
  return {
    ...actual,
    loadSnapshot: mocks.loadSnapshot,
    loadLiveStatus: mocks.loadLiveStatus,
    loadRecentTranscripts: mocks.loadRecentTranscripts,
    loadRecentDictations: mocks.loadRecentDictations,
    copyLastDictation: mocks.copyLastDictation,
    loadTranscriptDays: mocks.loadTranscriptDays,
    loadTranscriptsForDay: mocks.loadTranscriptsForDay,
    loadListVisibility: mocks.loadListVisibility,
    loadDictationState: mocks.loadDictationState,
    cancelDictation: mocks.cancelDictation,
    loadPermissionSnapshot: mocks.loadPermissionSnapshot,
    requestMicrophonePermission: mocks.requestMicrophonePermission,
    listLlmReportHistory: mocks.listLlmReportHistory,
    listLlmReportRuns: mocks.listLlmReportRuns,
    loadLlmReportHistoryDetail: mocks.loadLlmReportHistoryDetail,
    saveSettingsPatch: mocks.saveSettingsPatch,
    startLiveCapture: mocks.startLiveCapture,
  };
});

vi.mock("@tauri-apps/api/event", () => ({ listen: mocks.listen }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    show: mocks.showMainWindow,
    setFocus: mocks.focusMainWindow,
  }),
}));

import App from "./App";

describe("settings persistence", () => {
  it("reports a failed explicit prompt save and preserves the draft", async () => {
    const user = userEvent.setup();
    const snapshot = mockSnapshot();
    snapshot.settings.permission_onboarding_seen = true;
    snapshot.settings.start_live_input_on_launch = false;
    mocks.loadSnapshot.mockResolvedValue(snapshot);
    mocks.saveSettingsPatch.mockRejectedValueOnce(
      new Error("Cannot write settings"),
    );
    mocks.saveSettingsPatch.mockResolvedValueOnce({
      ...snapshot,
      settings: {
        ...snapshot.settings,
        llm_summary_prompt_template: "Keep my draft",
      },
    });
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("tab", { name: "Integrations" }));
    const input = screen.getByRole("textbox", {
      name: "Summary prompt",
    });
    fireEvent.change(input, { target: { value: "Keep my draft" } });
    await user.click(
      screen.getByRole("button", { name: "Save Summary prompt" }),
    );
    expect(await screen.findByText("Cannot write settings")).toBeTruthy();
    expect((input as HTMLTextAreaElement).value).toBe("Keep my draft");
    await user.click(
      screen.getByRole("button", { name: "Save Summary prompt" }),
    );
    await waitFor(() =>
      expect(mocks.saveSettingsPatch).toHaveBeenCalledTimes(2),
    );
    expect(screen.queryByText("Cannot write settings")).toBeNull();
  });

  it("serializes separate prompt saves so an older response cannot undo the newer one", async () => {
    const user = userEvent.setup();
    const snapshot = mockSnapshot();
    snapshot.settings.permission_onboarding_seen = true;
    snapshot.settings.start_live_input_on_launch = false;
    mocks.loadSnapshot.mockResolvedValue(snapshot);
    let finishFirst!: (value: AppSnapshot) => void;
    mocks.saveSettingsPatch.mockImplementationOnce(
      () =>
        new Promise<AppSnapshot>((resolve) => {
          finishFirst = resolve;
        }),
    );
    const final = structuredClone(snapshot);
    final.settings.llm_summary_prompt_template = "New summary";
    final.settings.llm_report_prompt_template = "New report";
    mocks.saveSettingsPatch.mockResolvedValueOnce(final);
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("tab", { name: "Integrations" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Summary prompt" }), {
      target: { value: "New summary" },
    });
    await user.click(
      screen.getByRole("button", { name: "Save Summary prompt" }),
    );
    fireEvent.change(
      screen.getByRole("textbox", { name: "Detailed report prompt" }),
      { target: { value: "New report" } },
    );
    await user.click(
      screen.getByRole("button", {
        name: "Save Detailed report prompt",
      }),
    );
    expect(mocks.saveSettingsPatch).toHaveBeenCalledTimes(1);
    await act(async () =>
      finishFirst({
        ...snapshot,
        settings: {
          ...snapshot.settings,
          llm_summary_prompt_template: "New summary",
        },
      }),
    );
    await waitFor(() =>
      expect(mocks.saveSettingsPatch).toHaveBeenCalledTimes(2),
    );
    expect(
      (
        screen.getByRole("textbox", {
          name: "Detailed report prompt",
        }) as HTMLTextAreaElement
      ).value,
    ).toBe("New report");
  });

  it("does not let an older snapshot refresh roll back a saved prompt", async () => {
    const user = userEvent.setup();
    const snapshot = mockSnapshot();
    snapshot.settings.permission_onboarding_seen = true;
    snapshot.settings.start_live_input_on_launch = false;
    // Keep background polling out of this explicit refresh race.
    snapshot.status.tray_state = "paused";
    mocks.loadSnapshot
      .mockResolvedValue(snapshot)
      .mockResolvedValueOnce(snapshot);
    let finishRefresh!: (value: AppSnapshot) => void;
    mocks.loadSnapshot.mockImplementationOnce(
      () =>
        new Promise<AppSnapshot>((resolve) => {
          finishRefresh = resolve;
        }),
    );
    const saved = {
      ...snapshot,
      settings: {
        ...snapshot.settings,
        llm_summary_prompt_template: "Saved prompt",
      },
    };
    mocks.saveSettingsPatch.mockResolvedValue(saved);
    await act(async () => {
      render(<App />);
    });
    fireEvent.focus(window);
    expect(mocks.loadSnapshot).toHaveBeenCalledTimes(2);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("tab", { name: "Integrations" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Summary prompt" }), {
      target: { value: "Saved prompt" },
    });
    await user.click(
      screen.getByRole("button", { name: "Save Summary prompt" }),
    );
    await act(async () => finishRefresh(snapshot));
    expect(
      (
        screen.getByRole("textbox", {
          name: "Summary prompt",
        }) as HTMLTextAreaElement
      ).value,
    ).toBe("Saved prompt");
  });
});

class TestResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver = TestResizeObserver as typeof ResizeObserver;

Object.defineProperties(HTMLElement.prototype, {
  hasPointerCapture: {
    configurable: true,
    value: () => false,
  },
  setPointerCapture: {
    configurable: true,
    value: () => {},
  },
  releasePointerCapture: {
    configurable: true,
    value: () => {},
  },
});

function nativeSnapshot(
  marker: boolean,
  missing: "accessibility" | "microphone" | "screen_recording" | null,
) {
  const snapshot = mockSnapshot();
  snapshot.settings.permission_onboarding_seen = marker;
  if (missing) {
    snapshot.permissions[missing] = {
      ...snapshot.permissions[missing],
      status: "denied",
      label: "Needs access",
    };
  }
  return snapshot;
}

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: () => {},
  });
  Object.defineProperty(window, "__TAURI_INTERNALS__", {
    configurable: true,
    value: {},
  });
  mocks.loadRecentTranscripts.mockResolvedValue([]);
  mocks.loadRecentDictations.mockResolvedValue([]);
  mocks.loadTranscriptDays.mockResolvedValue([]);
  mocks.loadTranscriptsForDay.mockResolvedValue([]);
  mocks.loadDictationState.mockResolvedValue({ state: "idle", error: null });
  mocks.listen.mockResolvedValue(() => {});
  mocks.loadSnapshot.mockReset();
  mocks.loadLiveStatus
    .mockReset()
    .mockImplementation(async () => mockSnapshot().status);
  mocks.loadPermissionSnapshot.mockReset();
  mocks.requestMicrophonePermission.mockReset();
  mocks.saveSettingsPatch.mockReset();
  mocks.startLiveCapture.mockReset();
  mocks.showMainWindow.mockReset();
  mocks.focusMainWindow.mockReset();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

describe("welcome tour", () => {
  const tour = () =>
    screen.findByRole(
      "dialog",
      { name: "Choose your language" },
      { timeout: 5_000 },
    );

  function freshInstall() {
    const first = nativeSnapshot(false, "microphone");
    const seen = structuredClone(first);
    seen.settings.permission_onboarding_seen = true;
    mocks.loadSnapshot.mockResolvedValue(first);
    mocks.saveSettingsPatch.mockResolvedValue(seen);
  }

  it("opens on a fresh installation and is remembered once it is skipped", async () => {
    freshInstall();
    render(<App />);

    await tour();
    expect(mocks.saveSettingsPatch).not.toHaveBeenCalled();
    await userEvent.setup().click(screen.getByRole("button", { name: "Skip" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocks.saveSettingsPatch.mock.calls).toEqual([
      [{ permission_onboarding_seen: true }],
    ]);
    expect(screen.getByText("Capture", { selector: "h1" })).toBeTruthy();
    expect(mocks.startLiveCapture).not.toHaveBeenCalled();
  });

  it("starts input from the last step", async () => {
    const user = userEvent.setup();
    freshInstall();
    mocks.startLiveCapture.mockResolvedValue(nativeSnapshot(true, null));
    mocks.loadPermissionSnapshot.mockResolvedValue(
      nativeSnapshot(true, null).permissions,
    );
    render(<App />);

    await tour();
    await user.click(screen.getByRole("button", { name: /^Step 7 of 7/ }));
    await user.click(screen.getByRole("button", { name: "Start input" }));

    await waitFor(() => expect(mocks.startLiveCapture).toHaveBeenCalledOnce());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("stays away from an existing installation until Settings opens it", async () => {
    const user = userEvent.setup();
    mocks.loadSnapshot.mockResolvedValue(nativeSnapshot(true, "microphone"));
    render(<App />);

    await waitFor(() => expect(mocks.loadSnapshot).toHaveBeenCalled());
    expect(screen.getByText("Capture", { selector: "h1" })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(await screen.findByRole("button", { name: "Show tour" }));
    await tour();
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocks.saveSettingsPatch).not.toHaveBeenCalled();
  });

  it("does not come back in the same session when it could not be remembered", async () => {
    freshInstall();
    mocks.saveSettingsPatch.mockRejectedValue(new Error("save failed"));
    render(<App />);

    await tour();
    await userEvent.setup().click(screen.getByRole("button", { name: "Skip" }));
    expect(await screen.findByText("save failed")).toBeTruthy();
    fireEvent.focus(window);
    await waitFor(() => expect(mocks.loadSnapshot).toHaveBeenCalledTimes(2));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocks.saveSettingsPatch).toHaveBeenCalledTimes(1);
  });
});

describe("dictation history navigation", () => {
  it("opens a recent dictation's day with the dictation source filter", async () => {
    const user = userEvent.setup();
    const dictation = {
      transcript_path: "/tmp/20260510/090000-dictation.txt",
      audio_path: null,
      recorded_at: "2026-05-10T09:00:00+09:00",
      source: "microphone" as const,
      source_label: "dictation",
      text: "A recent dictated message",
    };
    const microphone = {
      ...dictation,
      transcript_path: "/tmp/ordinary.txt",
      source_label: null,
      text: "An ordinary capture",
    };
    mocks.loadSnapshot.mockResolvedValue(nativeSnapshot(true, null));
    mocks.loadRecentDictations.mockResolvedValue([dictation]);
    mocks.loadTranscriptDays.mockResolvedValue([
      { day: "2026-05-10", count: 2 },
    ]);
    mocks.loadTranscriptsForDay.mockResolvedValue([dictation, microphone]);
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("tab", { name: "Dictation" }));
    await screen.findByRole("list", { name: "Recent dictations" });
    await user.click(
      screen.getByRole("button", { name: "View all dictations" }),
    );
    await waitFor(() =>
      expect(mocks.loadTranscriptsForDay).toHaveBeenCalledWith(
        "2026-05-10",
        false,
      ),
    );
    expect(await screen.findByText(dictation.text)).toBeTruthy();
    expect(screen.queryByText(microphone.text)).toBeNull();
    expect(
      screen.getByRole("combobox", { name: "Transcript source" }).textContent,
    ).toContain("Dictations (1)");
  });
});

describe("the language of the app", () => {
  it("changes at once and leaves the open page as it is", async () => {
    const user = userEvent.setup();
    let saved = nativeSnapshot(true, null);
    mocks.loadSnapshot.mockImplementation(async () => saved);
    mocks.saveSettingsPatch.mockImplementation(async (patch) => {
      saved = { ...saved, settings: { ...saved.settings, ...patch } };
      return saved;
    });
    const command = async (query: string, name: string) => {
      await user.keyboard(primaryModifierKeyboard("k"));
      const palette = within(await screen.findByRole("dialog"));
      await user.type(palette.getByRole("combobox"), query);
      await user.click(await palette.findByRole("option", { name }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    };
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("tab", { name: "Storage" }));
    const page = document.querySelector('[data-slot="page-body"]');

    await command("한국어", "한국어로 바꾸기");
    expect(mocks.saveSettingsPatch).toHaveBeenCalledWith({
      app_language: "ko",
    });
    expect(
      await screen.findByText("저장 공간", { selector: "h1" }),
    ).toBeTruthy();
    expect(document.querySelector('[data-slot="page-body"]')).toBe(page);

    await command("english", "Switch to English");
    expect(await screen.findByText("Storage", { selector: "h1" })).toBeTruthy();
  });
});

describe("settings sections", () => {
  async function openSettings(snapshot = nativeSnapshot(true, null)) {
    const user = userEvent.setup();
    mocks.loadSnapshot.mockResolvedValue(snapshot);
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("tab", { name: "Audio" }));
    return user;
  }
  const page = () => screen.getByRole("heading", { level: 1 }).textContent;

  it("goes to a setting found with ⌘K, not back to the section clicked before", async () => {
    const user = await openSettings();
    await user.keyboard(primaryModifierKeyboard("k"));
    await user.type(
      await screen.findByRole("combobox", { name: /Search and commands/ }),
      "Output mode{Enter}",
    );
    await waitFor(() =>
      expect(document.activeElement?.closest("[data-setting]")).toBeTruthy(),
    );
    expect(page()).toBe("Dictation");
  });

  it.each([
    ["마이크", "Primary microphoneAudio"],
    ["테마", "ThemeGeneral"],
    ["다크", "ThemeGeneral"],
    ["라이트", "Use Light appearance"],
    ["시스템", "Capture system audioAudio"],
    ["받아쓰기", "DictationSettings"],
    ["복사", "Copy latest transcript"],
    ["마지막 받아쓰기", "Copy last dictation"],
  ])("answers %s with %s first in the dark theme", async (word, first) => {
    const snapshot = nativeSnapshot(true, null);
    snapshot.settings.theme_mode = "dark";
    const user = await openSettings(snapshot);
    await user.keyboard(primaryModifierKeyboard("k"));
    await user.click(
      await screen.findByRole("combobox", { name: /Search and commands/ }),
    );
    await user.paste(word);
    const palette = within(screen.getByRole("dialog"));
    await waitFor(() =>
      expect(palette.getAllByRole("option")[0].textContent).toBe(first),
    );
  });

  it("keeps the section when focus comes back to another tab", async () => {
    await openSettings();
    act(() => screen.getByRole("tab", { name: "Audio" }).blur());
    act(() => screen.getByRole("tab", { name: "General" }).focus());
    expect(page()).toBe("Audio");
    expect(document.activeElement).toBe(
      screen.getByRole("tab", { name: "Audio" }),
    );
  });

  it.each([
    [
      "another tab",
      (user: ReturnType<typeof userEvent.setup>) =>
        user.pointer({
          keys: "[MouseLeft]",
          target: screen.getByRole("tab", { name: "Audio" }),
        }),
    ],
    [
      "another page",
      async () => {
        fireEvent.keyDown(document.body, {
          key: "1",
          code: "Digit1",
          ...primaryModifierEventInit(),
        });
      },
    ],
  ])("saves a typed folder when %s is opened", async (_, leave) => {
    const snapshot = nativeSnapshot(true, null);
    snapshot.settings.save_root_confirmed = true;
    const user = await openSettings(snapshot);
    await user.click(screen.getByRole("tab", { name: "Storage" }));
    const folder = await screen.findByRole("textbox", { name: "Save folder" });
    mocks.saveSettingsPatch.mockResolvedValue({
      ...snapshot,
      settings: { ...snapshot.settings, save_root: "/tmp/elsewhere" },
    });
    await user.clear(folder);
    await user.type(folder, "/tmp/elsewhere");
    expect(mocks.saveSettingsPatch).not.toHaveBeenCalled();
    await leave(user);
    await waitFor(() =>
      expect(mocks.saveSettingsPatch).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ save_root: "/tmp/elsewhere" }),
      ),
    );
    expect(await screen.findByText(/^Earlier recordings stay in/)).toBeTruthy();
  });

  it("leaves the menu with one Tab after a click in it", async () => {
    const user = await openSettings();
    const tab = screen.getByRole("tab", { name: "Audio" });
    expect(document.activeElement).toBe(tab);
    await user.tab({ shift: true });
    expect(screen.getByRole("tablist").contains(document.activeElement)).toBe(
      false,
    );
    await user.tab();
    expect(document.activeElement).toBe(tab);
    await user.tab();
    expect(screen.getByRole("tablist").contains(document.activeElement)).toBe(
      false,
    );
  });

  it("changes the section with the arrow keys", async () => {
    const user = await openSettings();
    await user.keyboard("{ArrowDown}");
    await waitFor(() => expect(page()).toBe("Transcription"));
  });
});

describe("the sidebar", () => {
  const stored = new Map<string, string>();
  beforeEach(() => {
    stored.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    });
    const snapshot = mockSnapshot();
    snapshot.settings.permission_onboarding_seen = true;
    snapshot.status.live_input_active = true;
    snapshot.status.tray_state = "recording";
    mocks.loadSnapshot.mockResolvedValue(snapshot);
    mocks.loadLiveStatus.mockResolvedValue(snapshot.status);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  const sidebar = () =>
    screen.queryByRole("complementary", { name: /sidebar/i });
  const press = () =>
    fireEvent.keyDown(document.activeElement ?? document.body, {
      code: "KeyS",
      ...(usesMetaModifier()
        ? { metaKey: true, ctrlKey: true }
        : { ctrlKey: true, altKey: true }),
    });

  it("goes away for its button and comes back for the same one", async () => {
    const user = userEvent.setup();
    render(<App />);
    const capsule = () =>
      within(screen.getByRole("region", { name: "Recording status" }));
    await waitFor(() => capsule().getByRole("button", { name: "Stop input" }));
    await user.click(screen.getByRole("button", { name: "Hide sidebar" }));
    expect(sidebar()).toBeNull();
    const show = screen.getByRole("button", { name: "Show sidebar" });
    expect(document.activeElement).toBe(show);
    capsule().getByRole("button", { name: "Recording. Open Capture" });
    capsule().getByRole("button", { name: "Stop input" });
    await user.keyboard("{Enter}");
    expect(sidebar()).toBeTruthy();
  });

  it("stays away in Settings and at the next start", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    press();
    expect(sidebar()).toBeNull();
    // The keyboard goes on in the page instead of starting over.
    await waitFor(() =>
      expect(
        document.activeElement?.closest('[data-slot="page-body"]'),
      ).toBeTruthy(),
    );
    unmount();

    render(<App />);
    expect(sidebar()).toBeNull();
    press();
    expect(sidebar()).toBeTruthy();
  });

  it("answers in the command menu", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.type(screen.getByRole("combobox"), "사이드바");
    await user.keyboard("{Enter}");
    expect(sidebar()).toBeNull();
  });
});

describe("a page opened with the keyboard", () => {
  const body = () => document.querySelector('[data-slot="page-body"]');
  const heading = () =>
    screen.getByRole("heading", { level: 1 }).textContent ?? "";
  async function start() {
    const user = userEvent.setup();
    mocks.loadSnapshot.mockResolvedValue(nativeSnapshot(true, null));
    render(<App />);
    await screen.findByRole("button", { name: "Settings" });
    return user;
  }

  it("has the focus after ⌘ and a digit, not the item chosen before", async () => {
    const user = await start();
    act(() => screen.getByRole("button", { name: "Webhooks" }).focus());
    await user.keyboard("{Enter}");
    await user.keyboard(primaryModifierKeyboard("[Digit3]"));
    await waitFor(() => expect(document.activeElement).toBe(body()));
    expect(heading()).toBe("Meetings");

    act(() => screen.getByRole("button", { name: "Meetings" }).focus());
    await user.keyboard(primaryModifierKeyboard("[Digit3]"));
    await waitFor(() => expect(document.activeElement).toBe(body()));
  });

  it("has the focus after ⌘K", async () => {
    const user = await start();
    act(() => screen.getByRole("button", { name: "Webhooks" }).focus());
    await user.keyboard(primaryModifierKeyboard("k"));
    await user.type(
      await screen.findByRole("combobox", { name: /Search and commands/ }),
      "Reports{Enter}",
    );
    await waitFor(() => expect(document.activeElement).toBe(body()));
    expect(heading()).toBe("Reports");
  });

  it("copies the last dictation from the command menu", async () => {
    const user = await start();
    for (const [copied, message] of [
      [true, "Copied the last dictation"],
      [false, "No dictation yet"],
    ] as const) {
      mocks.copyLastDictation.mockResolvedValueOnce(copied);
      await user.keyboard(primaryModifierKeyboard("k"));
      await user.type(
        await screen.findByRole("combobox", { name: /Search and commands/ }),
        "Copy last dictation{Enter}",
      );
      expect(await screen.findByText(message)).toBeTruthy();
    }
  });

  it("is in front after ⌘ and a digit in the command menu", async () => {
    const user = await start();
    await user.keyboard(primaryModifierKeyboard("k"));
    await screen.findByRole("combobox", { name: /Search and commands/ });
    await user.keyboard(primaryModifierKeyboard("[Digit3]"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(heading()).toBe("Meetings");
    await waitFor(() => expect(document.activeElement).toBe(body()));
  });

  it("keeps the settings menu around Cloud usage", async () => {
    const user = await start();
    await user.keyboard(primaryModifierKeyboard("[Digit4]"));
    await user.keyboard(primaryModifierKeyboard("k"));
    await user.type(
      await screen.findByRole("combobox", { name: /Search and commands/ }),
      "Cloud usage{Enter}",
    );
    expect(
      await screen.findByRole(
        "heading",
        { level: 1, name: "Cloud usage" },
        { timeout: 5_000 },
      ),
    ).toBeTruthy();
    await user.click(screen.getByRole("tab", { name: "Transcription" }));
    expect(heading()).toBe("Transcription");
    await user.click(
      within(screen.getByRole("complementary")).getByRole("button", {
        name: "Settings",
      }),
    );
    expect(heading()).toBe("Reports");
  });
});

describe("an open report", () => {
  const item: LlmReportHistoryItem = {
    report_id: "report-1",
    kind: "summary",
    created_at: "2026-05-11T09:00:00+09:00",
    file_name: "20260511-summary.md",
    report_path: "/tmp/20260511-summary.md",
    model: null,
    iterations_used: null,
    max_iterations: null,
    success_criteria_met: null,
    completion_reason: null,
    quality_feedback: null,
    selected_count: 1,
    date_range: "2026-05-10",
    usage: null,
    legacy: false,
  };
  beforeEach(() => {
    mocks.loadSnapshot.mockResolvedValue(nativeSnapshot(true, null));
    mocks.listLlmReportHistory.mockResolvedValue([item]);
    mocks.loadLlmReportHistoryDetail.mockResolvedValue({
      item,
      content: "# Launch notes",
    });
  });
  const openReport = async (user: ReturnType<typeof userEvent.setup>) => {
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Reports" }));
    await user.click(
      await screen.findByRole("button", { name: "Launch notes" }),
    );
    await screen.findByRole("button", { name: "More actions" });
  };

  it("closes when its page is chosen again", async () => {
    const user = userEvent.setup();
    await openReport(user);
    await user.keyboard(primaryModifierKeyboard("[Digit4]"));
    expect(
      await screen.findByRole("button", { name: "Launch notes" }),
    ).toBeTruthy();
  });

  it("stays open when Escape cancels a dictation", async () => {
    const user = userEvent.setup();
    const handlers = new Map<string, (event: { payload: unknown }) => void>();
    mocks.listen.mockImplementation(async (name, handler) => {
      handlers.set(name, handler);
      return () => {};
    });
    mocks.cancelDictation.mockResolvedValue({ state: "idle", error: null });
    await openReport(user);
    act(() =>
      handlers.get("dictation-state")?.({
        payload: { state: "recording", error: null },
      }),
    );
    await user.keyboard("{Escape}");
    expect(mocks.cancelDictation).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "More actions" })).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(
      await screen.findByRole("button", { name: "Launch notes" }),
    ).toBeTruthy();
    expect(mocks.cancelDictation).toHaveBeenCalledOnce();
  });

  it("leads to the day it was written from, with every source shown", async () => {
    const user = userEvent.setup();
    mocks.loadTranscriptDays.mockResolvedValue([
      { day: "2026-05-10", count: 1 },
    ]);
    mocks.loadTranscriptsForDay.mockResolvedValue([
      {
        transcript_path: "/tmp/20260510/090000.txt",
        audio_path: null,
        recorded_at: "2026-05-10T09:00:00+09:00",
        source: "microphone",
        source_label: null,
        text: "The capture behind the report",
      },
    ]);
    await openReport(user);
    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(
      screen.getByRole("menuitem", { name: /Open transcripts from/ }),
    );
    expect(
      await screen.findByText("The capture behind the report"),
    ).toBeTruthy();
    expect(mocks.loadTranscriptsForDay).toHaveBeenCalledWith(
      "2026-05-10",
      false,
    );
  });
});

describe("a link that names what it opens", () => {
  it("shows the whole queue after an import, not the view that was left", async () => {
    const user = userEvent.setup();
    const snapshot = nativeSnapshot(true, null);
    snapshot.queue.jobs = [
      {
        id: 1,
        audio_path: "/recordings/20260804/090000.wav",
        model_id: "alpha",
        status: "completed",
      },
    ];
    mocks.loadSnapshot.mockResolvedValue(snapshot);
    render(<App />);
    const view = (name: RegExp) => screen.getByRole("tab", { name });
    await user.click(await screen.findByRole("button", { name: /^Activity/ }));
    await user.click(view(/Needs attention/));
    await user.click(screen.getByRole("button", { name: "Capture" }));
    await user.click(screen.getByRole("button", { name: /^Activity/ }));
    expect(view(/Needs attention/).ariaSelected).toBe("true");

    await user.keyboard(primaryModifierKeyboard("k"));
    await user.type(
      await screen.findByRole("combobox", { name: /Search and commands/ }),
      "Import audio files{Enter}",
    );
    await waitFor(() => expect(view(/^All$/).ariaSelected).toBe("true"));
  });

  it("shows every transcript of today from Capture", async () => {
    const user = userEvent.setup();
    const today = formatLocalTimestamp(new Date());
    const spoken = {
      transcript_path: "/tmp/today.txt",
      audio_path: null,
      recorded_at: today,
      source: "microphone" as const,
      source_label: null,
      text: "Said a moment ago",
    };
    mocks.loadSnapshot.mockResolvedValue(nativeSnapshot(true, null));
    mocks.loadRecentTranscripts.mockResolvedValue([spoken]);
    mocks.loadTranscriptDays.mockResolvedValue([
      { day: "2026-05-10", count: 1 },
      { day: today.slice(0, 10), count: 1 },
    ]);
    mocks.loadTranscriptsForDay.mockResolvedValue([spoken]);
    render(<App />);
    const source = () =>
      screen.findByRole("combobox", { name: "Transcript source" });
    await user.click(
      await screen.findByRole("button", { name: "Transcripts" }),
    );
    await user.click(await source());
    await user.click(await screen.findByRole("option", { name: /Dictations/ }));
    await user.click(screen.getByRole("button", { name: "Capture" }));
    await user.click(screen.getByRole("button", { name: "Transcripts" }));
    expect((await source()).textContent).toContain("Dictations");

    await user.click(screen.getByRole("button", { name: "Capture" }));
    await user.click(screen.getByRole("button", { name: "All transcripts" }));
    expect((await source()).textContent).toContain("All");
    expect(mocks.loadTranscriptsForDay).toHaveBeenLastCalledWith(
      today.slice(0, 10),
      false,
    );
  });
});

describe("explicit action permission guidance", () => {
  it("routes a denied live-input start to Audio without starting capture", async () => {
    const user = userEvent.setup();
    const snapshot = nativeSnapshot(true, "microphone");
    mocks.loadSnapshot.mockResolvedValue(snapshot);
    mocks.loadPermissionSnapshot.mockResolvedValue(snapshot.permissions);

    render(<App />);

    await user.click(
      await screen.findByRole("button", { name: "Start input" }),
    );

    expect(
      (await screen.findByRole("tab", { name: "Audio" })).getAttribute(
        "aria-selected",
      ),
    ).toBe("true");
    expect(mocks.loadPermissionSnapshot).toHaveBeenCalledOnce();
    expect(mocks.startLiveCapture).not.toHaveBeenCalled();
  });

  it("asks for the microphone on the spot and starts once it is allowed", async () => {
    const user = userEvent.setup();
    const undecided = nativeSnapshot(true, "microphone");
    undecided.permissions.microphone.can_request = true;
    mocks.loadSnapshot.mockResolvedValue(undecided);
    mocks.loadPermissionSnapshot.mockResolvedValue(undecided.permissions);
    mocks.requestMicrophonePermission.mockResolvedValue(
      nativeSnapshot(true, null),
    );
    mocks.startLiveCapture.mockResolvedValue(nativeSnapshot(true, null));

    render(<App />);
    await user.click(
      await screen.findByRole("button", { name: "Start input" }),
    );

    await waitFor(() => expect(mocks.startLiveCapture).toHaveBeenCalledOnce());
    expect(screen.queryByRole("tab", { name: "Audio" })).toBeNull();
  });

  it("opens Audio when the question about the microphone is turned down", async () => {
    const user = userEvent.setup();
    const undecided = nativeSnapshot(true, "microphone");
    undecided.permissions.microphone.can_request = true;
    mocks.loadSnapshot.mockResolvedValue(undecided);
    mocks.loadPermissionSnapshot.mockResolvedValue(undecided.permissions);
    mocks.requestMicrophonePermission.mockResolvedValue(
      nativeSnapshot(true, "microphone"),
    );

    render(<App />);
    await user.click(
      await screen.findByRole("button", { name: "Start input" }),
    );

    await screen.findByRole("tab", { name: "Audio" });
    expect(mocks.startLiveCapture).not.toHaveBeenCalled();
  });

  it("starts live input after a fresh permission snapshot grants access", async () => {
    const user = userEvent.setup();
    const snapshot = nativeSnapshot(true, null);
    mocks.loadSnapshot.mockResolvedValue(snapshot);
    mocks.loadPermissionSnapshot.mockResolvedValue(snapshot.permissions);
    mocks.startLiveCapture.mockResolvedValue(snapshot);

    render(<App />);

    await user.click(
      await screen.findByRole("button", { name: "Start input" }),
    );

    await waitFor(() => expect(mocks.startLiveCapture).toHaveBeenCalledOnce());
    expect(mocks.loadPermissionSnapshot).toHaveBeenCalledOnce();
  });
});

describe("native permission guidance", () => {
  it("shows WakeNote and selects Audio for a typed Dictation event", async () => {
    let guidanceHandler:
      | ((event: { payload: unknown }) => void | Promise<void>)
      | undefined;
    mocks.listen.mockImplementation(async (eventName, handler) => {
      if (eventName === "permission-guidance-required") {
        guidanceHandler = handler;
      }
      return () => {};
    });
    mocks.loadSnapshot.mockResolvedValue(nativeSnapshot(true, null));

    render(<App />);

    await waitFor(() => expect(guidanceHandler).toBeTypeOf("function"));
    await act(async () => {
      await guidanceHandler?.({
        payload: {
          feature: "dictation_recording",
          permission: "microphone",
        },
      });
    });

    expect(
      screen.getByRole("tab", { name: "Audio" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(mocks.showMainWindow).toHaveBeenCalledOnce();
    expect(mocks.focusMainWindow).toHaveBeenCalledOnce();
  });
});

it("reads the settings again when a shortcut or the menu bar changed them", async () => {
  const handlers = new Map<string, (event: { payload: unknown }) => void>();
  mocks.listen.mockImplementation(async (name, handler) => {
    handlers.set(name, handler);
    return () => {};
  });
  mocks.loadSnapshot.mockResolvedValue(nativeSnapshot(true, null));
  render(<App />);
  await waitFor(() => expect(handlers.has("settings-changed")).toBe(true));
  const loads = mocks.loadSnapshot.mock.calls.length;
  await act(async () => handlers.get("settings-changed")!({ payload: null }));
  expect(mocks.loadSnapshot.mock.calls.length).toBeGreaterThan(loads);
});

describe("model fallback", () => {
  it("says once that another model took over", async () => {
    let fallbackHandler: ((event: { payload: unknown }) => void) | undefined;
    mocks.listen.mockImplementation(async (name, handler) => {
      if (name === "transcription-model-fallback") fallbackHandler = handler;
      return () => {};
    });
    mocks.loadSnapshot.mockResolvedValue(nativeSnapshot(true, null));

    render(<App />);
    await waitFor(() => expect(fallbackHandler).toBeTypeOf("function"));
    const payload = {
      requested_model_id: "whisper-large",
      effective_model_id: "tiny-asr",
      reason: "transport",
    };
    act(() => fallbackHandler!({ payload }));
    act(() => fallbackHandler!({ payload }));

    expect(
      await screen.findByText("Whisper Large couldn't transcribe"),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "The connection to the provider failed. Tiny ASR took over.",
      ),
    ).toBeTruthy();
    expect(
      screen.getAllByText("Whisper Large couldn't transcribe"),
    ).toHaveLength(1);
  });
});

describe("transcript event privacy", () => {
  it("does not write transcript event content to the console", async () => {
    const eventNames = [
      "live-transcript-partial",
      "live-transcript-final",
      "text-transform-error",
    ];
    const handlers = new Map<string, (event: { payload: unknown }) => void>();
    mocks.listen.mockImplementation(async (name, handler) => {
      handlers.set(name, handler);
      return () => {};
    });
    mocks.loadSnapshot.mockResolvedValue(nativeSnapshot(true, null));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      render(<App />);
      await waitFor(() => {
        for (const eventName of eventNames) {
          expect(handlers.has(eventName), eventName).toBe(true);
        }
      });
      const marker = "PRIVATE_TRANSCRIPT_SENTINEL";
      for (const eventName of eventNames) {
        const payload =
          eventName === "text-transform-error"
            ? marker
            : {
                source_key: "microphone",
                source_label: "Microphone",
                chunk_id: 1,
                audio_path: "/tmp/fixture.wav",
                text: marker,
              };
        await act(async () => handlers.get(eventName)!({ payload }));
        expect(JSON.stringify(log.mock.calls), eventName).not.toContain(marker);
      }
    } finally {
      log.mockRestore();
    }
  });
});

describe("backend polling", () => {
  const wait = (ms: number) =>
    act(() => new Promise((resolve) => setTimeout(resolve, ms)));

  function capturingSnapshot() {
    const snapshot = nativeSnapshot(true, null);
    snapshot.status.live_input_active = true;
    snapshot.status.tray_state = "listening";
    return snapshot;
  }

  it("keeps one level reading in flight while the backend is busy", async () => {
    mocks.loadSnapshot.mockResolvedValue(capturingSnapshot());
    mocks.loadLiveStatus.mockReturnValue(new Promise(() => {}));
    render(<App />);

    await waitFor(() => expect(mocks.loadLiveStatus).toHaveBeenCalledOnce());
    // Several 100 ms ticks pass while the backend stays busy.
    await wait(500);

    expect(mocks.loadLiveStatus).toHaveBeenCalledOnce();
    expect(mocks.loadSnapshot).toHaveBeenCalledOnce();
  });

  it("folds refresh requests during a slow snapshot load into one more load", async () => {
    let finish!: (value: AppSnapshot) => void;
    const snapshot = nativeSnapshot(true, null);
    snapshot.settings.start_live_input_on_launch = false;
    mocks.loadSnapshot.mockResolvedValue(snapshot);
    render(<App />);
    await waitFor(() => expect(mocks.loadSnapshot).toHaveBeenCalledOnce());
    mocks.loadSnapshot.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );

    for (let index = 0; index < 5; index += 1) fireEvent.focus(window);
    expect(mocks.loadSnapshot).toHaveBeenCalledTimes(2);
    await act(async () => finish(snapshot));

    expect(mocks.loadSnapshot).toHaveBeenCalledTimes(3);
  });

  it("does not poll while nothing is running", async () => {
    const snapshot = nativeSnapshot(true, null);
    snapshot.settings.start_live_input_on_launch = false;
    mocks.loadSnapshot.mockResolvedValue(snapshot);
    render(<App />);
    await waitFor(() => expect(mocks.loadSnapshot).toHaveBeenCalledOnce());
    await wait(400);

    expect(mocks.loadLiveStatus).not.toHaveBeenCalled();
    expect(mocks.loadSnapshot).toHaveBeenCalledOnce();
  });
});
