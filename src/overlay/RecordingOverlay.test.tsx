// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DICTATION_LIMIT_SECONDS,
  type OverlayCaptionSnapshot,
  type OverlayCaptionStyle,
} from "./overlay-state";

const tauri = vi.hoisted(() => ({
  handlers: new Map<string, Set<(event: { payload: unknown }) => void>>(),
  listen: vi.fn(),
  invoke: vi.fn(),
}));

vi.mock("@tauri-apps/api/event", () => ({ listen: tauri.listen }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: tauri.invoke }));

import backend from "../../src-tauri/src/dictation.rs?raw";
import { setLanguage } from "@/i18n";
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

  it("keeps one plate through the pages of a source", async () => {
    await open();
    caption("first", { generation: 4 });
    const plate = status();
    caption("first revised", { generation: 4 });
    caption("second page", { generation: 5 });
    expect(status()).toBe(plate);
    expect(status()?.textContent).toBe("second page");

    caption("typed", { generation: 6, source: "dictation" });
    expect(status()).not.toBe(plate);
  });

  it("fades in again after it was hidden", async () => {
    await open();
    caption("one", { chunk_id: 1 });
    const plate = status();
    hideCaption();
    advance(180);
    caption("two", { generation: 2, chunk_id: 2 });
    expect(status()).not.toBe(plate);
    expect(status()?.dataset.visibility).toBe("visible");
  });

  it("holds the plate still from the first words to the final text", async () => {
    const growing = () => status()?.dataset.growing !== undefined;
    await open();
    for (const phase of ["partial", "partial", "refining", "final"] as const) {
      caption(`words ${phase}`, { phase, chunk_id: 1 });
      expect(growing()).toBe(true);
    }
    caption("only a result", { phase: "final", chunk_id: 2 });
    expect(growing()).toBe(false);

    caption("words", { chunk_id: 3 });
    hideCaption();
    advance(180);
    caption("late result", { phase: "final", chunk_id: 3 });
    expect(growing()).toBe(false);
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
    expect(style.fontSize).toBe("32px");
    expect(style.color).toBe("rgb(248, 250, 252)");
    expect(style.backgroundColor).toBe("rgba(255, 255, 255, 0.68)");
    expect(style.padding).toBe("11px 22px");
    expect(style.borderWidth).toBe("3px");
    expect(style.borderColor).toBe("rgba(18, 171, 239, 0.16)");
    expect(style.borderRadius).toBe("16px");
    // The caption never outgrows the window it is drawn in.
    expect(style.maxWidth).toBe("min(840px, calc(100vw - 24px))");
    expect(style.minHeight).toBe("min(64px, calc(100vh - 16px))");
    expect(style.maxHeight).toBe("min(640px, calc(100vh - 16px))");
    expect(dataset.animation).toBe("dissolve");
  });

  it("covers, shows, or bends what is behind the caption", async () => {
    await open();
    const look = (style: Partial<OverlayCaptionStyle>) => {
      caption("box", { style: { background_opacity: 20, ...style } });
      const box = status() as HTMLElement;
      const glass = box.querySelector<HTMLElement>(".overlay-glass");
      return [box.style.backgroundColor, glass?.style.backgroundColor];
    };
    expect(look({})).toEqual(["rgba(0, 0, 0, 0.2)", undefined]);
    expect(look({ background_style: "opaque" })).toEqual([
      "rgb(0, 0, 0)",
      undefined,
    ]);
    // The tint of glass does not follow the opacity setting.
    expect(look({ background_style: "glass" })).toEqual([
      "",
      "rgba(0, 0, 0, 0.35)",
    ]);
  });

  it("outlines the letters without moving them", async () => {
    await open();
    caption("plain");
    const text = () => screen.getByText(/plain|outlined/);
    expect(text().getAttribute("style")).toBeNull();
    caption("outlined", {
      style: { text_outline_width_px: 3, text_outline_color: "#12abef" },
    });
    expect(text().style.webkitTextStroke).toBe("6px #12abef");
    expect(text().style.margin).toBe("-3px");
    expect(text().style.padding).toBe("3px");

    // Small lines are too close to each other for a wide outline.
    caption("outlined", {
      style: { font_size_px: 12, text_outline_width_px: 6 },
    });
    expect(text().style.webkitTextStroke).toBe("6px #000000");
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
    expect(style.fontSize).toBe("10px");
    expect(style.backgroundColor).toBe("rgb(0, 0, 0)");
    expect(style.borderWidth).toBe("8px");
    expect(style.minHeight).toContain("100px");
    expect(style.maxHeight).toContain("300px");
    expect(style.maxWidth).toContain("720px");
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

  it("counts down the last minute before the limit, and says so once", async () => {
    await open();
    dictation("recording", "Listening · Business");
    advance(9 * 60_000 - 1);
    expect(screen.getByText("8:59")).toBeTruthy();
    expect(screen.queryByText("1 minute left")).toBeNull();
    advance(1);
    expect(screen.getByText("1:00 left")).toBeTruthy();
    expect(screen.getByText("Business")).toBeTruthy();
    // A screen reader hears the warning, not every second.
    expect(screen.getByText("1 minute left").closest("[aria-hidden]")).toBe(
      null,
    );
    advance(1_000);
    const time = screen.getByText("0:59 left");
    expect(time.closest("[aria-hidden]")).toBeTruthy();
    advance(62_000);
    expect(screen.getByText("0:00 left")).toBeTruthy();
  });

  it("counts down to the limit at which the backend stops", () => {
    const [, minutes] =
      /DICTATION_MAX_RECORDING_DURATION: .*from_secs\((\d+) \* 60\)/.exec(
        backend,
      ) ?? [];
    expect(Number(minutes) * 60).toBe(DICTATION_LIMIT_SECONDS);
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

  it("names the output mode while recording and when it changes", async () => {
    await open();
    dictation("notice", "Business");
    expect(status()?.textContent).toBe("Business");
    expect(status()?.getAttribute("aria-live")).toBe("polite");
    dictation("recording", "Listening · Writing");
    expect(screen.getByText("Writing")).toBeTruthy();
    expect(screen.getByText("0:00")).toBeTruthy();
    advance(2_000);
    dictation("recording", "Listening · Robot");
    expect(screen.getByText("Robot")).toBeTruthy();
    expect(status()?.textContent).toContain("0:02");
  });

  it.each([
    ["recording", "Listening · To English", ["To English"]],
    [
      "recording",
      "Listening · Weekly status update, to Japanese",
      ["Weekly status update", "to Japanese"],
    ],
    [
      "recording",
      "Listening · Secondary mic only · Business",
      ["Secondary only", "Business"],
    ],
    [
      "recording",
      "Listening · Primary mic only · As spoken, to English",
      ["Primary only", "As spoken", ", to English"],
    ],
    [
      "recording",
      "Listening · Secondary mic only, to English",
      ["Secondary only", "to English"],
    ],
    [
      "recording",
      "Listening · No sound from MacBook Pro Microphone",
      ["No sound", "MacBook Pro"],
    ],
    ["transcribing", "Translating to English…", ["Translating", "to English…"]],
    [
      "transcribing",
      "Rewriting · Business, to English",
      ["Rewriting · Business", "to English"],
    ],
  ])(
    "keeps the microphone, the mode, and the language apart, %s, %s",
    async (state, message, lines) => {
      await open();
      dictation(state, message);
      for (const line of lines) expect(screen.getByText(line)).toBeTruthy();
      // A screen reader hears the message once, whole.
      const spoken = status()?.cloneNode(true) as HTMLElement;
      for (const hidden of spoken.querySelectorAll('[aria-hidden="true"]')) {
        hidden.remove();
      }
      expect(spoken.textContent).toBe(message);
    },
  );

  it("stays one capsule from recording to the result", async () => {
    await open();
    dictation("recording", "Listening…");
    const capsule = status();
    dictation("transcribing", null);
    expect(screen.getByText("Transcribing…")).toBeTruthy();
    dictation("transcribing", "Rewriting · Business");
    expect(screen.getByText("Rewriting · Business")).toBeTruthy();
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

    dictation("transcribing");
    caption("typed", { source: "dictation", style: { animation: "instant" } });
    dictation("hidden");
    hideCaption();
    expect(status()).toBeNull();
  });

  it("takes the window back from the subtitle of a dictation", async () => {
    await open();
    dictation("transcribing", "Transcribing…");
    caption("partial words", { source: "dictation", phase: "partial" });
    expect(status()?.textContent).toBe("partial words");
    dictation("transcribing", "Rewriting · Business");
    expect(status()?.textContent).toContain("Business");
    caption("Final words.", { source: "dictation" });
    dictation("hidden");
    expect(status()?.textContent).toBe("Final words.");
    // The next dictation starts while that text is still up.
    dictation("recording", "Listening…");
    dictation("transcribing", "Transcribing…");
    expect(status()?.textContent).toContain("Transcribing…");
  });

  it.each([
    ["#ffffff", 0, "light", "rgba(255, 255, 255, 0)"],
    ["#000000", 100, "dark", "rgb(0, 0, 0)"],
    ["#000000", 23, "dark", "rgba(0, 0, 0, 0.23)"],
    ["#ff0000", 140, "dark", "rgb(0, 0, 0)"],
  ])("draws %s at %i%%", async (color, opacity, tone, background) => {
    await open();
    dictation("transcribing", null, {
      background_color: color,
      background_opacity: opacity,
    });
    const capsule = status() as HTMLElement;
    expect(capsule.dataset.tone).toBe(tone);
    const pills = capsule.querySelectorAll<HTMLElement>(
      ".overlay-dictation__pill",
    );
    expect([...pills].map((pill) => pill.style.backgroundColor)).toEqual([
      background,
      background,
    ]);
  });

  it("fills the capsule, or is one piece of glass in it", async () => {
    await open();
    const look = (style: Record<string, unknown>) => {
      dictation("recording", "Listening…", {
        background_opacity: 20,
        ...style,
      });
      return [
        ...(status() as HTMLElement).querySelectorAll<HTMLElement>(
          ".overlay-dictation__pill",
        ),
      ].map((pill) => [
        pill.style.backgroundColor,
        pill.classList.contains("overlay-glass"),
      ]);
    };
    expect(look({ background_style: "opaque" })).toEqual([
      ["rgb(0, 0, 0)", false],
      ["rgb(0, 0, 0)", false],
    ]);
    expect(look({ background_style: "glass" })).toEqual([
      ["rgba(0, 0, 0, 0.35)", true],
    ]);
    expect(look({})).toHaveLength(2);
  });

  it("outlines its text in every state", async () => {
    await open();
    for (const [state, message, text] of [
      ["recording", "Listening · Business", "Business"],
      ["transcribing", "Transcribing…", "Transcribing…"],
      ["error", "Dictation failed", "Dictation failed"],
      ["notice", "Business", "Business"],
    ]) {
      dictation(state, message, {
        text_outline_width_px: 1,
        text_outline_color: "#12abef",
      });
      const labels = screen
        .getAllByText(text)[0]
        .closest<HTMLElement>(".overlay-dictation__labels");
      expect(labels?.style.webkitTextStroke).toBe("2px #12abef");
    }
  });

  it("slides its halves apart to the width of the content", async () => {
    let resized = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    const width = vi
      .spyOn(HTMLElement.prototype, "offsetWidth", "get")
      .mockReturnValue(101);
    await open();
    dictation("recording");
    const capsule = status() as HTMLElement;
    const shifts = () =>
      [
        ...capsule.querySelectorAll<HTMLElement>(
          ".overlay-dictation__pill, .overlay-dictation__content",
        ),
      ].map((element) => element.style.transform);

    resized();
    expect(shifts()).toEqual([
      "translateX(-51px)",
      "translateX(51px)",
      "translateX(-51px)",
    ]);
    // Only a change of width slides; the first one is where it appears.
    expect(capsule.dataset.morph).toBeUndefined();
    width.mockReturnValue(140);
    resized();
    expect(shifts()[1]).toBe("translateX(70px)");
    expect(capsule.dataset.morph).toBe("");

    // Another style starts at its width instead of sliding to it.
    dictation("recording", null, { background_style: "glass" });
    expect(capsule.dataset.morph).toBeUndefined();
    resized();
    expect(
      capsule.querySelector<HTMLElement>(".overlay-glass")?.style.width,
    ).toBe("140px");
    width.mockRestore();
  });

  it("sets no variables inline, which WebKit would keep for each capsule", async () => {
    await open();
    caption("words");
    expect(status()?.outerHTML).not.toContain("--");
    hideCaption();
    dictation("recording");
    expect(status()?.outerHTML).not.toContain("--");
  });

  it("treats an unknown state as hidden", async () => {
    await open();
    dictation("something new");
    expect(status()).toBeNull();
  });
});

describe("dictation capsule in Korean", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => (key === "wakenote.language" ? "ko" : null),
      setItem: () => {},
    });
  });
  afterEach(() => act(() => setLanguage("en")));

  it.each([
    [
      "recording",
      "Listening · Weekly status update, to Japanese",
      ["Weekly status update", "일본어로"],
      "듣는 중 · Weekly status update · 일본어로",
    ],
    [
      "recording",
      "Listening · Primary mic only · Weekly status update, to English",
      ["기본 마이크만", "Weekly status update", "· 영어로"],
      "듣는 중 · 기본 마이크만 · Weekly status update · 영어로",
    ],
    [
      "recording",
      "Listening · Secondary mic only, to English",
      ["보조 마이크만", "영어로"],
      "듣는 중 · 보조 마이크만 · 영어로",
    ],
    [
      "recording",
      "Listening · No sound from Desk Mic Microphone",
      ["소리 없음", "Desk Mic"],
      "듣는 중 · 소리 없음: Desk Mic Microphone",
    ],
    [
      "transcribing",
      "Translating to English…",
      ["번역 중", "영어로…"],
      "영어로 번역 중…",
    ],
    ["transcribing", "Rewriting…", ["다듬는 중…"], "다듬는 중…"],
    [
      "transcribing",
      "Rewriting · To English",
      ["다듬는 중 · 영어로"],
      "다듬는 중 · 영어로",
    ],
    [
      "error",
      "Dictation failed",
      ["받아쓰기에 실패했어요"],
      "받아쓰기에 실패했어요",
    ],
  ])(
    "splits the English message and draws it in Korean, %s, %s",
    async (state, message, lines, heard) => {
      await open();
      dictation(state, message);
      for (const line of lines) expect(screen.getByText(line)).toBeTruthy();
      const spoken = status()?.cloneNode(true) as HTMLElement;
      for (const hidden of spoken.querySelectorAll('[aria-hidden="true"]')) {
        hidden.remove();
      }
      expect(spoken.textContent?.trim()).toBe(heard);
    },
  );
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

  it("asks WebKit to collect once the bubble has left", async () => {
    await open();
    const construct = vi.spyOn(Reflect, "construct");
    const requests = () =>
      construct.mock.calls.filter(([target]) => target === ArrayBuffer).length;
    dictation("recording", "Listening…");
    dictation("transcribing", "Transcribing…");
    expect(requests()).toBe(0);
    dictation("hidden");
    advance(1_000);
    expect(requests()).toBe(1);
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
