// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import type { AppStatus, DictationStage } from "@/lib/types";
import { LiveCapsule, liveCapsuleState } from "./LiveCapsule";

afterEach(cleanup);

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
  ) {
    const handlers = {
      onStart: vi.fn(),
      onStop: vi.fn(),
      onCancelDictation: vi.fn(),
      onOpenCapture: vi.fn(),
    };
    render(
      <LiveCapsule
        status={status(patch)}
        dictation={dictation}
        latestText=""
        busy={false}
        startDisabledReason={reason}
        {...handlers}
      />,
    );
    return handlers;
  }

  it("offers the one action that fits the state", () => {
    const idle = mount({ live_input_active: false });
    fireEvent.click(screen.getByRole("button", { name: "Start microphone" }));
    expect(idle.onStart).toHaveBeenCalledOnce();
    cleanup();

    const live = mount({ live_input_active: true });
    fireEvent.click(screen.getByRole("button", { name: "Stop microphone" }));
    expect(live.onStop).toHaveBeenCalledOnce();
    cleanup();

    const dictating = mount({ live_input_active: true }, "recording");
    fireEvent.click(screen.getByRole("button", { name: "Cancel Dictation" }));
    expect(dictating.onCancelDictation).toHaveBeenCalledOnce();
    expect(
      screen.queryByRole("button", { name: "Stop microphone" }),
    ).toBeNull();
  });

  it("explains why input cannot start", () => {
    mount({ live_input_active: false }, "idle", "Pick a microphone first.");
    const start = screen.getByRole("button", { name: "Start microphone" });

    expect(start.hasAttribute("disabled")).toBe(true);
    expect(start.title).toBe("Pick a microphone first.");
  });
});
