// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLanguage } from "@/i18n";
import { mockSnapshot } from "@/lib/app-state";
import { publishLiveLevels } from "@/lib/live-levels";
import type { TranscriptEntry } from "@/lib/transcript-log";
import type { AppSnapshot } from "@/lib/types";
import { LONG_CONTENT } from "@/test-fixtures/long-content";
import { installSettingsDom } from "@/test-fixtures/settings-harness";
import { CapturePage } from "./CapturePage";

beforeEach(installSettingsDom);
afterEach(() => {
  cleanup();
  act(() => setLanguage("en"));
  publishLiveLevels(null);
  vi.useRealTimers();
});

function capture(overrides: Partial<ComponentProps<typeof CapturePage>> = {}) {
  const props = {
    snapshot: listening(false),
    activityAttention: null,
    transcriptEntries: [],
    busy: false,
    onStart: vi.fn(),
    onStop: vi.fn(),
    onPatch: vi.fn(),
    onChooseSaveRoot: vi.fn(),
    onListMicrophones: vi.fn(),
    onOpenSettings: vi.fn(),
    onNavigate: vi.fn(),
    ...overrides,
  };
  const view = render(<CapturePage {...props} />);
  return {
    ...props,
    show: (snapshot: AppSnapshot) =>
      view.rerender(<CapturePage {...props} snapshot={snapshot} />),
    list: (transcriptEntries: TranscriptEntry[]) =>
      view.rerender(
        <CapturePage {...props} transcriptEntries={transcriptEntries} />,
      ),
  };
}

function listening(active: boolean): AppSnapshot {
  const snapshot = mockSnapshot();
  snapshot.settings.save_root_confirmed = true;
  snapshot.status.live_input_active = active;
  snapshot.status.tray_state = active ? "listening" : "idle";
  snapshot.status.level = {
    current_dbfs: -52,
    peak_dbfs: -48,
    noise_floor_dbfs: -55,
    suggested_threshold_dbfs: active ? -43.4 : -90,
  };
  for (const model of snapshot.models) model.status = "ready";
  return snapshot;
}

const transcript: TranscriptEntry = {
  chunk_id: 7,
  status: "partial",
  text: "현재 문장",
  started_at: "2026-07-15T00:00:00Z",
  recorded_at: "2026-07-15T00:00:00Z",
  audio_path: null,
  error: null,
};

describe("recording", () => {
  it("starts and stops input with one button", () => {
    const { onStart, onStop, show } = capture();
    screen.getByRole("heading", { name: "Mic off" });
    fireEvent.click(screen.getByRole("button", { name: "Start input" }));
    expect(onStart).toHaveBeenCalledOnce();

    show(listening(true));
    screen.getByRole("heading", { name: "Listening" });
    expect(screen.queryByRole("button", { name: "Start input" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop input" }));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("says that the microphone is off while recordings are transcribed", () => {
    const snapshot = listening(false);
    snapshot.status.tray_state = "transcribing";
    const { show } = capture({ snapshot });
    screen.getByRole("heading", { name: "Mic off" });

    const broken = listening(false);
    broken.status.tray_state = "transcribing";
    broken.status.live_input_active = true;
    broken.status.runtime_warning = "Live input stream error: gone";
    show(broken);
    screen.getByRole("heading", { name: "Needs attention" });
  });

  it("does not say Mic off while Dictating", () => {
    capture({ dictation: "recording" });
    screen.getByRole("heading", { name: "Dictating" });
    screen.getByText(/goes to the app/);
    screen.getByRole("button", { name: "Start input" });
  });

  it.each([true, false])(
    "leads to the meeting being recorded, with input on: %s",
    (active) => {
      const { onNavigate } = capture({
        meetingRecording: true,
        snapshot: listening(active),
      });
      screen.getByRole("heading", { name: "Recording meeting" });
      screen.getByText(/recording a meeting/);
      expect(screen.queryByRole("button", { name: /input$/ })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Open Meetings" }));
      expect(onNavigate).toHaveBeenCalledWith("meetings");
    },
  );

  it("shows a call being recorded, stops it and resumes it", () => {
    const zoom = { source_id: "zoom", label: "Zoom", app_name: "zoom.us" };
    const call = () => screen.getByRole("region", { name: "Zoom recording" });
    const onStopSource = vi.fn();
    const { show } = capture({ source: zoom, onStopSource });
    within(call()).getByText(/your microphone is off/i);
    show(listening(true));
    within(call()).getByText(/your microphone is included/i);
    fireEvent.click(
      within(call()).getByRole("button", { name: "Stop recording" }),
    );
    expect(onStopSource).toHaveBeenCalledOnce();
    cleanup();

    const onResumeSource = vi.fn();
    capture({ source: zoom, sourceStopped: true, onResumeSource });
    within(call()).getByText("Not recording Zoom");
    fireEvent.click(within(call()).getByRole("button", { name: "Resume" }));
    expect(onResumeSource).toHaveBeenCalledOnce();
  });

  it("offers a restart when the input stream broke", () => {
    const snapshot = listening(true);
    snapshot.status.runtime_warning =
      "Live input stream error: default input stream disconnected";
    capture({ snapshot });

    screen.getByRole("heading", { name: "Needs attention" });
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Start input" })
        .disabled,
    ).toBe(false);
  });

  it("says that a broken microphone records nothing, in plain words", () => {
    const snapshot = listening(true);
    const raw = "Live input stream error: default input stream disconnected";
    snapshot.status.runtime_warning = raw;
    capture({ snapshot });

    screen.getByText(
      "Nothing is being recorded. WakeNote is trying to reconnect the microphone.",
    );
    expect(
      within(screen.getByRole("alert")).getByText(
        "The microphone was disconnected or stopped responding.",
      ).title,
    ).toBe(raw);
  });

  it("does not promise saved audio while the microphone is broken", () => {
    const snapshot = listening(true);
    snapshot.settings.transcription_enabled = false;
    snapshot.status.runtime_warning =
      "Live input stream error: default input stream disconnected";
    capture({ snapshot });
    screen.getByText(/^Nothing is being recorded\./);
    expect(screen.queryByText(/only audio is saved/)).toBeNull();
  });

  it("keeps the heading in place when speech starts and pauses", () => {
    const speaking = listening(true);
    speaking.status.tray_state = "recording";
    const { show } = capture({ snapshot: listening(true) });
    const heading = screen.getByRole("heading", { name: "Listening" });
    show(speaking);
    expect(screen.getByRole("heading", { name: "Recording" })).toBe(heading);
  });

  it("says why input cannot start", () => {
    const snapshot = listening(false);
    snapshot.microphones = [];
    const { onOpenSettings } = capture({ snapshot });

    screen.getByText("No microphone available.");
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Start input" })
        .disabled,
    ).toBe(true);
    fireEvent.click(
      within(screen.getByRole("alert")).getByRole("button", {
        name: "Audio settings",
      }),
    );
    expect(onOpenSettings).toHaveBeenCalledWith("audio");
  });

  it.each([
    [{ pause_all: true }, "Resume", { pause_all: false }],
    [{ recording_enabled: false }, "Turn on", { recording_enabled: true }],
    [
      { transcription_enabled: false },
      "Turn on",
      { transcription_enabled: true },
    ],
  ])("turns %j back on from the page", (settings, name, patch) => {
    const snapshot = listening(false);
    Object.assign(snapshot.settings, settings);
    const { onPatch } = capture({ snapshot });
    fireEvent.click(screen.getByRole("button", { name }));
    expect(onPatch).toHaveBeenCalledWith(patch);
  });
});

describe("first use", () => {
  it("lets the notice settle where recordings are saved", () => {
    const snapshot = listening(false);
    snapshot.settings.save_root_confirmed = false;
    const { onPatch, onChooseSaveRoot } = capture({ snapshot });
    const notices = screen.getByRole("list", { name: "Needs your attention" });
    within(notices).getByText("Recordings are saved in ~/Documents/WakeNote");
    fireEvent.click(within(notices).getByRole("button", { name: "Keep" }));
    expect(onPatch).toHaveBeenCalledWith({
      save_root: snapshot.settings.save_root,
    });
    fireEvent.click(within(notices).getByRole("button", { name: "Change…" }));
    expect(onChooseSaveRoot).toHaveBeenCalledOnce();
  });

  it("points at dictation while it is off and nothing was recorded", () => {
    const { onOpenSettings, show, list } = capture();
    const link = () =>
      screen.queryByRole("button", { name: "turn on dictation" });
    fireEvent.click(link()!);
    expect(onOpenSettings).toHaveBeenCalledWith(
      "dictation",
      "Dictate with a shortcut",
    );
    show(listening(true));
    expect(link()).toBeNull();
    list([transcript]);
    expect(link()).toBeNull();
    const on = listening(false);
    on.settings.dictation_enabled = true;
    show(on);
    expect(link()).toBeNull();
  });
});

describe("input options", () => {
  it("switches the primary microphone and keeps the secondary", async () => {
    const user = userEvent.setup();
    const snapshot = listening(false);
    snapshot.settings.capture_microphones = [
      { id: "wired", label: "Wired" },
      { id: "wireless", label: "Wireless" },
    ];
    snapshot.microphones = ["Wired", "Wireless", "Studio"].map((label) => ({
      id: label.toLowerCase(),
      label,
      available: true,
      fallback: false,
    }));
    const { onPatch, onListMicrophones } = capture({ snapshot });

    await user.click(
      screen.getByRole("button", { name: "Microphone: Wired + Wireless" }),
    );
    expect(onListMicrophones).toHaveBeenCalledOnce();
    await user.click(
      await screen.findByRole("menuitemradio", { name: "Studio" }),
    );
    expect(onPatch).toHaveBeenCalledWith({
      capture_microphones: [
        { id: "studio", label: "Studio" },
        { id: "wireless", label: "Wireless" },
      ],
    });
  });

  it("offers only models that can run", async () => {
    const user = userEvent.setup();
    const snapshot = listening(false);
    const [missing, ready] = snapshot.models.filter(
      (model) => model.id !== snapshot.settings.selected_model,
    );
    missing.status = "missing";
    const { onPatch } = capture({ snapshot });

    await user.click(
      screen.getByRole("button", { name: /^Transcription model:/ }),
    );
    expect(
      screen.queryByRole("menuitemradio", { name: missing.display_name }),
    ).toBeNull();
    await user.click(
      screen.getByRole("menuitemradio", { name: ready.display_name }),
    );
    expect(onPatch).toHaveBeenCalledWith({ selected_model: ready.id });
  });
});

describe("sensitivity", () => {
  it("leads to the threshold itself for more settings", () => {
    const { onOpenSettings } = capture();
    fireEvent.click(screen.getByRole("button", { name: /^Sensitivity:/ }));
    fireEvent.click(screen.getByRole("button", { name: "More settings" }));
    expect(onOpenSettings).toHaveBeenCalledWith("audio", "Threshold");
  });
});

describe("calibration", () => {
  function openCalibration(snapshot = listening(true)) {
    vi.useFakeTimers();
    const view = capture({ snapshot });
    fireEvent.click(screen.getByRole("button", { name: /^Sensitivity:/ }));
    return view;
  }

  it("applies the newest suggested threshold after ten seconds", () => {
    const { onPatch } = openCalibration();
    fireEvent.click(screen.getByRole("button", { name: "Calibrate" }));
    act(() => vi.advanceTimersByTime(9_000));
    expect(onPatch).not.toHaveBeenCalled();

    publishLiveLevels({
      microphone_captures: [],
      level: {
        current_dbfs: -50,
        peak_dbfs: -40,
        noise_floor_dbfs: -58,
        suggested_threshold_dbfs: -46.2,
      },
    });
    act(() => vi.advanceTimersByTime(1_250));
    expect(onPatch).toHaveBeenCalledOnce();
    expect(onPatch).toHaveBeenCalledWith({
      threshold_dbfs: -46,
      calibration_completed: true,
    });
    act(() => vi.advanceTimersByTime(20_000));
    expect(onPatch).toHaveBeenCalledOnce();
  });

  it("keeps measuring while the popover is closed", () => {
    const { onPatch } = openCalibration();
    fireEvent.click(screen.getByRole("button", { name: "Calibrate" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    act(() => vi.advanceTimersByTime(10_250));
    expect(onPatch).toHaveBeenCalledWith({
      threshold_dbfs: -43,
      calibration_completed: true,
    });
  });

  it("changes nothing when input stops before the end", () => {
    const { onPatch, show } = openCalibration();
    fireEvent.click(screen.getByRole("button", { name: "Calibrate" }));
    act(() => vi.advanceTimersByTime(4_000));
    show(listening(false));
    act(() => vi.advanceTimersByTime(20_000));
    expect(onPatch).not.toHaveBeenCalled();
    screen.getByText(/the threshold did not change/);
  });

  it("needs live input", () => {
    openCalibration(listening(false));
    expect(screen.queryByRole("button", { name: "Calibrate" })).toBeNull();
    screen.getByText(/Start input to calibrate/);
  });
});

describe("latest transcripts", () => {
  const rows = () =>
    within(screen.getByRole("list", { name: "Latest transcripts" }))
      .getAllByRole("listitem")
      .map((row) => row.textContent);

  it("puts the words being spoken first", () => {
    capture({
      transcriptEntries: [
        {
          ...transcript,
          chunk_id: 1,
          status: "final",
          text: "먼저 끝난 문장",
          recorded_at: new Date(2026, 6, 15, 2, 30).toISOString(),
        },
        { ...transcript, text: LONG_CONTENT.korean },
      ],
    });
    const [live, finished] = rows();
    expect(live).toContain("Live");
    expect(live).toContain(LONG_CONTENT.korean);
    expect(finished).toContain("July 15");
    expect(finished).toContain("02:30");
    expect(finished).toContain("먼저 끝난 문장");
  });

  it("names the source only when there is more than one", () => {
    const wired = { ...transcript, source_key: "a", source_label: "Wired" };
    capture({ transcriptEntries: [wired] });
    expect(rows()[0]).not.toContain("Wired");
    cleanup();

    capture({
      transcriptEntries: [
        wired,
        { ...transcript, source_key: "b", source_label: "Wireless" },
      ],
    });
    expect(rows()[0]).toContain("Wireless");
    expect(rows()[1]).toContain("Wired");
  });

  it("names the source in the language of the app", () => {
    setLanguage("ko");
    capture({
      transcriptEntries: [
        { ...transcript, source_key: "a", source_label: "Dictation" },
        { ...transcript, source_key: "b", source_label: "Wired" },
      ],
    });
    const shown = screen.getByRole("list", { name: "최근 전사문" }).textContent;
    expect(shown).toContain("받아쓰기");
    expect(shown).toContain("Wired");
  });

  it("keeps the last preview when the final pass failed", () => {
    capture({
      transcriptEntries: [
        { ...transcript, status: "failed", error: "final pass failed" },
      ],
    });
    expect(rows()[0]).toContain("Needs review");
    expect(rows()[0]).toContain("현재 문장");
  });

  it("shows a waiting row, and an empty state before any speech", () => {
    capture({
      transcriptEntries: [{ ...transcript, status: "listening", text: "" }],
    });
    expect(rows()[0]).toContain("Text appears here");
    cleanup();

    capture();
    screen.getByText("No transcripts yet");
  });

  it("opens a row only for speech that starts while the page is open", () => {
    const entering = () =>
      within(screen.getByRole("list", { name: "Latest transcripts" }))
        .getAllByRole("listitem")
        .map((row) => row.dataset.entering !== undefined);
    const waiting = (chunk_id: number): TranscriptEntry => ({
      ...transcript,
      chunk_id,
      status: "listening",
      text: "",
    });
    const { list } = capture({ transcriptEntries: [waiting(1)] });
    expect(entering()).toEqual([false]);

    const done: TranscriptEntry = { ...transcript, chunk_id: 2 };
    list([waiting(1), { ...done, status: "final" }, waiting(3)]);
    expect(entering()).toEqual([true, false, false]);
    list([
      { ...done, status: "final" },
      { ...waiting(3), status: "partial" },
    ]);
    expect(entering()).toEqual([true, false]);
  });

  it("shows five rows and closes the one a new row pushes out", () => {
    const spoken = (chunk_id: number): TranscriptEntry => ({
      ...transcript,
      chunk_id,
      status: "final",
      text: `문장 ${chunk_id}`,
    });
    const five = [1, 2, 3, 4, 5].map(spoken);
    const { list } = capture({ transcriptEntries: five });
    const oldest = screen.getByText("문장 1").closest("li");
    expect(oldest?.dataset.open).toBe("true");
    list([...five, { ...transcript, chunk_id: 6, status: "listening" }]);
    expect(rows()).toHaveLength(5);
    expect(screen.getByText("문장 1").closest("li")).toBe(oldest);
    expect(oldest?.dataset.open).toBe("false");
    expect(oldest?.hasAttribute("inert")).toBe(true);
  });

  it("shows more rows in compact density", () => {
    const snapshot = listening(false);
    snapshot.settings.interface_density = "compact";
    capture({
      snapshot,
      transcriptEntries: Array.from({ length: 30 }, (_, index) => ({
        ...transcript,
        chunk_id: index,
        status: "final" as const,
        text: `문장 ${index}`,
      })),
    });
    expect(rows()).toHaveLength(20);
  });

  it("has a short date for a row from another day in compact density", () => {
    const recorded_at = "2024-03-05T09:30:00";
    capture({
      transcriptEntries: [{ ...transcript, recorded_at, status: "final" }],
    });
    const time = screen.getByText("Mar 5").closest("time");
    expect(time?.title).toContain("2024-03-05");
    expect(time?.textContent).toMatch(/^Tuesday, March 5, 2024 .*09:30$/);
  });

  it("puts rows in place at once while nobody can see the window", () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const waiting = (chunk_id: number): TranscriptEntry => ({
      ...transcript,
      chunk_id,
      status: "listening",
      text: "",
    });
    const items = () =>
      within(
        screen.getByRole("list", { name: "Latest transcripts" }),
      ).getAllByRole("listitem", { hidden: true });
    const { list } = capture({ transcriptEntries: [waiting(0)] });
    list([1, 2, 3, 4, 5, 6].map(waiting));
    expect(items()).toHaveLength(6);
    for (const row of items()) {
      expect(row.dataset.entering).toBeUndefined();
      expect(row.className).toContain("transition-none");
    }
    hidden.mockRestore();
    list([1, 2, 3, 4, 5, 6, 7].map(waiting));
    expect(items()[0].dataset.entering).toBeDefined();
  });

  it("brings a pushed-out row back at once when the new one is dropped", () => {
    const waiting = (chunk_id: number): TranscriptEntry => ({
      ...transcript,
      chunk_id,
      status: "listening",
      text: "",
    });
    const items = () =>
      within(
        screen.getByRole("list", { name: "Latest transcripts" }),
      ).getAllByRole("listitem");
    const { list } = capture({ transcriptEntries: [waiting(0)] });
    const five = [1, 2, 3, 4, 5].map(waiting);
    list(five);
    const [last] = items().slice(-1);
    expect(last?.dataset.entering).toBeDefined();
    list([...five, waiting(6)]);
    list(five);
    expect(items().at(-1)).toBe(last);
    // Only a row that has never been open may ease its height open.
    expect(last?.dataset.open).toBe("true");
    expect(last?.dataset.entering).toBeUndefined();
  });

  it("opens the full history", () => {
    const { onNavigate } = capture();
    fireEvent.click(screen.getByRole("button", { name: "All transcripts" }));
    expect(onNavigate).toHaveBeenCalledWith("transcripts");
  });

  it("explains when another model writes the live preview", () => {
    const snapshot = listening(false);
    snapshot.settings.selected_model = "qwen3-asr-1.7b";
    for (const model of snapshot.models) {
      model.status = ["qwen3-asr-1.7b", "whisper-turbo"].includes(model.id)
        ? "ready"
        : "missing";
    }
    capture({ snapshot });
    screen.getByText(
      "Live preview uses Whisper Turbo; final transcription remains Qwen3-ASR 1.7B.",
    );
  });

  it("drops the live preview line while the chosen model cannot run", () => {
    const snapshot = listening(false);
    snapshot.settings.selected_model = "qwen3-asr-1.7b";
    for (const model of snapshot.models) {
      model.status = model.id === "whisper-turbo" ? "ready" : "missing";
    }
    capture({ snapshot });
    expect(screen.queryByText(/final transcription/)).toBeNull();
  });
});
