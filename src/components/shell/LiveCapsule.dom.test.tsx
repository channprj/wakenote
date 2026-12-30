// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import type { AppStatus, DictationStage } from "@/lib/types";
import { LiveCapsule, liveCapsuleState } from "./LiveCapsule";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const status = (patch: Partial<AppStatus>): AppStatus => ({
  ...mockSnapshot().status,
  ...patch,
});

describe("liveCapsuleState", () => {
  it("puts dictation first, then live input, then background work", () => {
    const cases: Array<[Partial<AppStatus>, DictationStage, string]> = [
      [
        { live_input_active: true, tray_state: "recording" },
        "recording",
        "Dictating",
      ],
      [
        { live_input_active: true, tray_state: "recording" },
        "transcribing",
        "Writing dictation",
      ],
      [
        { live_input_active: true, tray_state: "recording" },
        "idle",
        "Recording",
      ],
      [
        { live_input_active: true, tray_state: "listening" },
        "idle",
        "Listening",
      ],
      [
        { live_input_active: true, tray_state: "transcribing" },
        "idle",
        "Listening",
      ],
      [
        { live_input_active: false, tray_state: "transcribing" },
        "idle",
        "Transcribing",
      ],
      [
        { live_input_active: false, tray_state: "error" },
        "idle",
        "Needs attention",
      ],
      [{ live_input_active: false, tray_state: "idle" }, "idle", "Mic off"],
    ];
    for (const [patch, dictation, label] of cases) {
      expect(liveCapsuleState(status(patch), dictation).label).toBe(label);
    }
  });
});

describe("LiveCapsule", () => {
  function mount(
    patch: Partial<AppStatus>,
    dictation: DictationStage = "idle",
    reason: string | null = null,
    meeting: Partial<ComponentProps<typeof LiveCapsule>> = {},
  ) {
    const handlers = {
      onStart: vi.fn(),
      onStop: vi.fn(),
      onCancelDictation: vi.fn(),
      onOpenCapture: vi.fn(),
    };
    const capsule = (
      nextPatch: Partial<AppStatus>,
      nextDictation: DictationStage,
      props: Partial<ComponentProps<typeof LiveCapsule>> = {},
    ) => (
      <LiveCapsule
        status={status(nextPatch)}
        dictation={nextDictation}
        latestText=""
        waitingCount={0}
        busy={false}
        startDisabledReason={reason}
        {...handlers}
        {...meeting}
        {...props}
      />
    );
    const view = render(capsule(patch, dictation));
    return {
      ...handlers,
      show: (...next: Parameters<typeof capsule>) =>
        view.rerender(capsule(...next)),
    };
  }

  it("offers the one action that fits the state", () => {
    const idle = mount({ live_input_active: false });
    fireEvent.click(screen.getByRole("button", { name: "Start input" }));
    expect(idle.onStart).toHaveBeenCalledOnce();
    cleanup();

    const live = mount({ live_input_active: true });
    fireEvent.click(screen.getByRole("button", { name: "Stop input" }));
    expect(live.onStop).toHaveBeenCalledOnce();
    cleanup();

    const dictating = mount({ live_input_active: true }, "recording");
    fireEvent.click(screen.getByRole("button", { name: "Cancel Dictation" }));
    expect(dictating.onCancelDictation).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Stop input" })).toBeNull();
  });

  it("tells a screen reader about changes, not about pauses in speech", () => {
    const spoken = () => screen.getByRole("status").textContent;
    const { show } = mount({ live_input_active: false });
    expect(spoken()).toBe("Mic off");
    show({ live_input_active: true, tray_state: "listening" }, "idle");
    expect(spoken()).toBe("Input is on");
    show({ live_input_active: true, tray_state: "recording" }, "idle");
    expect(spoken()).toBe("Input is on");
    show({ live_input_active: true, tray_state: "listening" }, "recording");
    expect(spoken()).toBe("Dictating");
  });

  it("shows and stops a meeting recording from any page", () => {
    const onStopMeeting = vi.fn();
    const onOpenMeetings = vi.fn();
    const handlers = mount({ live_input_active: true }, "idle", null, {
      meetingRecording: true,
      onStopMeeting,
      onOpenMeetings,
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Recording meeting. Open Meetings" }),
    );
    expect(onOpenMeetings).toHaveBeenCalledOnce();
    fireEvent.click(
      screen.getByRole("button", { name: "Stop and save meeting" }),
    );
    expect(onStopMeeting).toHaveBeenCalledOnce();
    expect(handlers.onStop).not.toHaveBeenCalled();
  });

  it("names the app being recorded and stops only that recording", () => {
    const onStopSource = vi.fn();
    const handlers = mount({ live_input_active: true }, "idle", null, {
      sourceLabel: "Zoom",
      onStopSource,
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Recording Zoom. Open Capture" }),
    );
    expect(handlers.onOpenCapture).toHaveBeenCalledOnce();
    fireEvent.click(
      screen.getByRole("button", { name: "Stop recording Zoom" }),
    );
    expect(onStopSource).toHaveBeenCalledOnce();
    expect(handlers.onStop).not.toHaveBeenCalled();
  });

  it("explains why input cannot start", () => {
    mount({ live_input_active: false }, "idle", "Pick a microphone first.");
    const start = screen.getByRole("button", { name: "Start input" });

    expect(start.hasAttribute("disabled")).toBe(true);
    expect(start.title).toBe("Pick a microphone first.");
  });

  it("keeps its controls below everything that changes the height", () => {
    mount({ live_input_active: true }, "idle", null, {
      latestText: "방금 들은 문장",
    });
    const text = screen.getByText("방금 들은 문장");
    for (const button of screen.getAllByRole("button")) {
      expect(
        text.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  describe("while the queue works with input off", () => {
    const queueOnly = {
      live_input_active: false,
      tray_state: "transcribing",
    } as const;
    const old = { latestText: "어제 받아쓴 문장", waitingCount: 3 };

    it("shows what is left instead of an old sentence", () => {
      const { show } = mount(queueOnly, "idle", null, old);
      expect(screen.queryByText(old.latestText)).toBeNull();
      screen.getByText("3 recordings left. Mic off.");
      show(queueOnly, "idle", { waitingCount: 1 });
      screen.getByText("1 recording left. Mic off.");
      show(queueOnly, "idle", { waitingCount: 0 });
      expect(screen.queryByText(/Mic off/)).toBeNull();
    });

    it("keeps the words that are being spoken", () => {
      mount(
        { live_input_active: true, tray_state: "transcribing" },
        "idle",
        null,
        old,
      );
      screen.getByText(old.latestText);
    });

    it("does not show an old sentence as the words of a dictation", () => {
      const { show } = mount(
        { live_input_active: true, tray_state: "transcribing" },
        "recording",
        null,
        old,
      );
      expect(screen.queryByText(old.latestText)).toBeNull();
      show(queueOnly, "transcribing");
      expect(screen.queryByText(old.latestText)).toBeNull();
      show(queueOnly, "transcribing", { latestText: "방금 받아쓴 문장" });
      screen.getByText("방금 받아쓴 문장");
    });

    it("does not show an old sentence as the words of a meeting", () => {
      const meeting = { ...old, meetingRecording: true };
      const { show } = mount(queueOnly, "idle", null, meeting);
      expect(screen.queryByText(old.latestText)).toBeNull();
      show({ live_input_active: true, tray_state: "listening" }, "idle");
      screen.getByText(old.latestText);
    });

    it("confirms a dictation before it goes back to the count", () => {
      vi.useFakeTimers();
      const { show } = mount(queueOnly, "recording", null, old);
      show(queueOnly, "transcribing");
      show(queueOnly, "idle");
      screen.getByText("3 recordings left. Mic off.");
      show(queueOnly, "idle", { latestText: "방금 받아쓴 문장" });
      screen.getByText("방금 받아쓴 문장");
      act(() => vi.advanceTimersByTime(10_000));
      screen.getByText("3 recordings left. Mic off.");
      expect(vi.getTimerCount()).toBe(0);
    });

    it("tells a new dictation from an old one that began on Capture", () => {
      const onCapture = { ...old, textOnPage: true };
      const { show } = mount(queueOnly, "recording", null, onCapture);
      expect(screen.queryByText(old.latestText)).toBeNull();
      const elsewhere = { textOnPage: false };
      show(queueOnly, "idle", elsewhere);
      screen.getByText("3 recordings left. Mic off.");
      show(queueOnly, "idle", { ...elsewhere, latestText: "방금 받아쓴 문장" });
      screen.getByText("방금 받아쓴 문장");
    });
  });
});
