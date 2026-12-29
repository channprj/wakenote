// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  OverlayCaptionSnapshot,
  OverlayCaptionStyle,
} from "./overlay-state";

const tauri = vi.hoisted(() => ({
  handlers: new Map<string, Set<(event: { payload: unknown }) => void>>(),
  listen: vi.fn(),
  invoke: vi.fn(),
}));

vi.mock("@tauri-apps/api/event", () => ({ listen: tauri.listen }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: tauri.invoke }));

import { RecordingOverlay } from "./RecordingOverlay";

function listen(name: string, handler: (event: { payload: unknown }) => void) {
  const handlers = tauri.handlers.get(name) ?? new Set();
  tauri.handlers.set(name, handlers.add(handler));
  return Promise.resolve(() => void handlers.delete(handler));
}

function listenerCount(): number {
  return [...tauri.handlers.values()].reduce((sum, set) => sum + set.size, 0);
}

function emit(name: string, payload: unknown) {
  act(() => {
    tauri.handlers.get(name)?.forEach((handler) => handler({ payload }));
  });
}

function dictation(
  state: string,
  message: string | null = null,
  style: Record<string, unknown> = {},
) {
  emit("dictation-overlay-state", {
    state,
    message,
    style: { background_color: "#000000", background_opacity: 88, ...style },
  });
}

function caption(
  text: string,
  {
    style,
    ...patch
  }: Partial<Omit<OverlayCaptionSnapshot, "style">> & {
    style?: Partial<OverlayCaptionStyle>;
  } = {},
) {
  emit("overlay-caption-updated", {
    generation: 1,
    visible: true,
    source: "live_transcription",
    phase: "partial",
    text,
    position: "bottom",
    style,
    ...patch,
  });
}

function hideCaption() {
  emit("overlay-caption-hidden", { visible: false, text: "" });
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

const status = () => screen.queryByRole("status");

async function open() {
  const view = render(<RecordingOverlay />);
  await act(async () => {});
  return view;
}

beforeEach(() => {
  vi.useFakeTimers();
  tauri.handlers.clear();
  tauri.listen.mockImplementation(listen);
  tauri.invoke.mockResolvedValue(null);
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  HTMLCanvasElement.prototype.getContext = () => null;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("captions", () => {
  it("shows nothing until a caption has text", async () => {
    const { container } = await open();
    expect(container.innerHTML).toBe("");
    caption("");
    expect(container.innerHTML).toBe("");
  });

  it("shows the text verbatim, without labels or controls", async () => {
    const text = "균형 잡힌 첫 줄\n읽기 편한 두 번째 줄";
    await open();
    for (const phase of ["partial", "refining", "final"] as const) {
      caption(text, { phase });
      expect(status()?.textContent).toBe(text);
    }
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("starts from the backend's current caption", async () => {
    tauri.invoke.mockResolvedValue({
      visible: true,
      text: "already on screen",
    });
    await open();
    expect(status()?.textContent).toBe("already on screen");
  });

  it("keeps a caption event that is newer than the first snapshot", async () => {
    let answer: (value: unknown) => void = () => {};
    tauri.invoke.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await open();
    caption("newer");
    await act(async () => answer({ visible: true, text: "older" }));
    expect(status()?.textContent).toBe("newer");
  });

  it("animates again only for a new page or source", async () => {
    await open();
    caption("first", { generation: 4 });
    const page = status();
    caption("first revised", { generation: 4 });
    expect(status()).toBe(page);
    caption("second", { generation: 5 });
    expect(status()).not.toBe(page);
  });

  it("applies every caption setting", async () => {
    await open();
    caption("styled", {
      style: {
        font_size_px: 32,
        text_color: "#f8fafc",
        background_color: "#ffffff",
        background_opacity: 68,
        animation: "dissolve",
        padding_horizontal_px: 22,
        padding_vertical_px: 11,
        border_width_px: 3,
        border_color: "#12abef",
        border_radius_px: 16,
        max_width_px: 840,
        min_height_px: 64,
        max_height_px: 640,
      },
    });
    const { style, dataset } = status() as HTMLElement;
    const applied = (name: string) =>
      style.getPropertyValue(`--overlay-caption-${name}`);
    expect(applied("font-size")).toBe("32px");
    expect(applied("text-color")).toBe("#f8fafc");
    expect(applied("background-rgb")).toBe("255 255 255");
    expect(applied("background-alpha")).toBe("0.68");
    expect(applied("padding-horizontal")).toBe("22px");
    expect(applied("padding-vertical")).toBe("11px");
    expect(applied("border-width")).toBe("3px");
    expect(applied("border-rgb")).toBe("18 171 239");
    expect(applied("border-radius")).toBe("16px");
    expect(applied("max-width")).toBe("840px");
    expect(applied("min-height")).toBe("64px");
    expect(applied("max-height")).toBe("640px");
    expect(dataset.animation).toBe("dissolve");
  });

  it("clamps settings, swaps inverted heights, and fills missing ones", async () => {
    await open();
    caption("clamped", {
      style: {
        font_size_px: 4,
        background_opacity: 140,
        border_width_px: 20,
        min_height_px: 300,
        max_height_px: 100,
      },
    });
    const { style } = status() as HTMLElement;
    const applied = (name: string) =>
      style.getPropertyValue(`--overlay-caption-${name}`);
    expect(applied("font-size")).toBe("10px");
    expect(applied("background-alpha")).toBe("1");
    expect(applied("border-width")).toBe("8px");
    expect(applied("min-height")).toBe("100px");
    expect(applied("max-height")).toBe("300px");
    expect(applied("max-width")).toBe("720px");
  });

  it.each([
    ["fade", 180],
    ["dissolve", 240],
  ] as const)("keeps a %s caption until it has left", async (animation, ms) => {
    await open();
    caption("bye", { style: { animation } });
    hideCaption();
    expect(status()?.dataset.visibility).toBe("exiting");
    advance(ms - 1);
    expect(status()?.textContent).toBe("bye");
    advance(1);
    expect(status()).toBeNull();
  });

  it("removes an instant caption at once", async () => {
    await open();
    caption("bye", { style: { animation: "instant" } });
    hideCaption();
    expect(status()).toBeNull();
  });

  it("keeps a caption that returns while the last one is leaving", async () => {
    await open();
    caption("one");
    hideCaption();
    caption("two", { generation: 2 });
    advance(1_000);
    expect(status()?.textContent).toBe("two");
  });
});

describe("dictation capsule", () => {
  it("counts from the first recording event, not from repeated ones", async () => {
    await open();
    dictation("recording", "Starting…");
    advance(3_000);
    dictation("recording", "Listening…");
    expect(status()?.textContent).toContain("0:03");
    advance(62_000);
    dictation("recording", "Listening…");
    expect(status()?.textContent).toContain("1:05");

    dictation("hidden");
    dictation("recording", "Listening…");
    expect(status()?.textContent).toContain("0:00");
  });

  it("says that a slow microphone is still starting", async () => {
    await open();
    dictation("recording", "Starting…");
    expect(screen.getByText("0:00")).toBeTruthy();
    advance(400);
    expect(status()?.textContent).toMatch(/Starting…$/);
    dictation("recording", "Listening…");
    expect(status()?.textContent).toMatch(/0:00$/);
  });

  it.each(["Primary", "Secondary"])(
    "names the only microphone left, %s, briefly next to the time",
    async (slot) => {
      await open();
      dictation("recording", `Listening · ${slot} mic only`);
      expect(screen.getByText(`${slot} only`)).toBeTruthy();
      expect(screen.getByText("0:00")).toBeTruthy();
      // A screen reader hears the whole message.
      expect(screen.getByText(`Listening · ${slot} mic only`).className).toBe(
        "overlay-sr-only",
      );
    },
  );

  it("stays one capsule from recording to the result", async () => {
    await open();
    dictation("recording", "Listening…");
    const capsule = status();
    dictation("transcribing", null);
    expect(screen.getByText("Transcribing…")).toBeTruthy();
    dictation("transcribing", "Polishing…");
    expect(screen.getByText("Polishing…")).toBeTruthy();
    expect(capsule?.getAttribute("aria-live")).toBe("polite");
    dictation("error", "No speech detected");
    expect(screen.getByText("No speech detected")).toBeTruthy();
    expect(capsule?.getAttribute("aria-live")).toBe("assertive");
    expect(status()).toBe(capsule);
  });

  it("names an error without a backend message", async () => {
    await open();
    dictation("error");
    expect(screen.getByText("Dictation failed")).toBeTruthy();
  });

  it("covers live captions, and gives way to dictated text only while transcribing", async () => {
    await open();
    caption("live");
    dictation("recording", "Listening…");
    expect(screen.queryByText("live")).toBeNull();
    dictation("transcribing", "Transcribing…");
    expect(screen.queryByText("live")).toBeNull();

    caption("dictated", { source: "dictation" });
    expect(status()?.textContent).toBe("dictated");
    dictation("error", "Dictation failed");
    expect(screen.queryByText("dictated")).toBeNull();
    dictation("recording", "Listening…");
    expect(screen.queryByText("dictated")).toBeNull();
  });

  it("fades out with its own colors and content, then stops everything", async () => {
    await open();
    dictation("recording", "Listening…", { background_color: "#ffffff" });
    advance(2_000);
    dictation("hidden");
    expect(status()?.dataset.leaving).toBe("true");
    expect(status()?.dataset.tone).toBe("light");
    expect(status()?.textContent).toContain("0:02");
    advance(160);
    expect(status()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not wait for a fade that the hidden window cannot show", async () => {
    await open();
    dictation("transcribing");
    dictation("hidden");
    emit("overlay-state", { state: "hidden", position: "off" });
    expect(status()).toBeNull();

    dictation("recording", "Listening…");
    emit("overlay-state", { state: "hidden", position: "off" });
    expect(status()?.dataset.state).toBe("recording");
  });

  it("leaves at once when a caption takes the window or already has it", async () => {
    await open();
    dictation("transcribing");
    dictation("hidden");
    caption("live again");
    expect(status()?.textContent).toBe("live again");

    caption("typed", { source: "dictation", style: { animation: "instant" } });
    dictation("transcribing");
    dictation("hidden");
    hideCaption();
    expect(status()).toBeNull();
  });

  it.each([
    ["#ffffff", 0, "255 255 255", "0"],
    ["#000000", 100, "0 0 0", "1"],
    ["#000000", 23, "0 0 0", "0.23"],
    ["#ff0000", 140, "0 0 0", "1"],
  ])("draws %s at %i%%", async (color, opacity, rgb, alpha) => {
    await open();
    dictation("transcribing", null, {
      background_color: color,
      background_opacity: opacity,
    });
    const { style } = status() as HTMLElement;
    expect(style.getPropertyValue("--dictation-background-rgb")).toBe(rgb);
    expect(style.getPropertyValue("--dictation-background-opacity")).toBe(
      alpha,
    );
  });

  it("treats an unknown state as hidden", async () => {
    await open();
    dictation("something new");
    expect(status()).toBeNull();
  });
});

describe("cleanup", () => {
  it("releases listeners and timers when it closes mid-recording", async () => {
    const { unmount } = await open();
    dictation("recording", "Starting…");
    expect(listenerCount()).toBe(5);
    unmount();
    expect(listenerCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("releases listeners that attach after it has closed", async () => {
    const { unmount } = render(<RecordingOverlay />);
    unmount();
    await act(async () => {});
    expect(tauri.listen).toHaveBeenCalledTimes(5);
    expect(listenerCount()).toBe(0);
    expect(tauri.invoke).not.toHaveBeenCalled();
  });
});
