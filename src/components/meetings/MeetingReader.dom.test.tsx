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
import type { AudioPlayerProps } from "@/components/audio/AudioPlayer";
import { CorrectWordContext } from "@/components/dictionary/CorrectWord";
import { mockModels } from "@/lib/app-state";
import { primaryModifierEventInit, showInFileManagerLabel } from "@/lib/primary-modifier";
import type { MeetingRecord, MeetingSummary } from "@/lib/types";

const player = vi.hoisted(() => ({
  current: null as AudioPlayerProps | null,
}));
vi.mock("@/components/audio/AudioPlayer", () => ({
  AudioPlayer: (props: AudioPlayerProps) => {
    player.current = props;
    return <section aria-label={props.label} />;
  },
}));

import { MeetingReader, type MeetingReaderProps } from "./MeetingReader";
import { meetingDetailOf, meetingSummary } from "./test-meetings";

Object.defineProperties(HTMLElement.prototype, {
  hasPointerCapture: { configurable: true, value: () => false },
  scrollIntoView: { configurable: true, value: () => {} },
});

const scrollTo = vi.fn();
beforeEach(() => {
  scrollTo.mockReset();
  Object.defineProperty(HTMLElement.prototype, "scrollTo", {
    configurable: true,
    value: scrollTo,
  });
});
afterEach(cleanup);

function props(
  summary: Partial<MeetingSummary> = {},
  texts = ["The first part.", "The second part.", "Then a third part."],
  record: Parameters<typeof meetingDetailOf>[2] = {},
): MeetingReaderProps {
  return {
    detail: meetingDetailOf(
      meetingSummary({
        id: "m",
        title: "Weekly product review",
        status: "completed",
        ...summary,
      }),
      texts,
      record,
    ),
    live: undefined,
    canceling: false,
    hidden: false,
    models: mockModels(),
    onBack: vi.fn(),
    onTranscribe: vi.fn(),
    onResume: vi.fn(),
    onCancel: vi.fn(),
    onOpenFolder: vi.fn(),
    onRename: vi.fn(),
    onTrash: vi.fn(),
    onSetHidden: vi.fn(),
    onNameSpeaker: vi.fn(async () => {}),
  };
}

const playAt = (seconds: number) =>
  act(() => player.current?.onTimeChange?.(seconds));
const playing = () =>
  document.querySelector("[aria-current=true]")?.textContent ?? null;

describe("MeetingReader facts", () => {
  it("names the fallback model that stood in where the chosen one failed", () => {
    render(
      <MeetingReader
        {...props({}, undefined, { fallback_model_id: "tiny-asr" })}
      />,
    );
    expect(
      screen.getByText(/· Whisper Medium, or Tiny ASR where it failed$/),
    ).toBeTruthy();
  });
});

describe("MeetingReader progress", () => {
  const running = (
    segments_total: number,
    speaker_separation_enabled = true,
    canceling = false,
  ) => {
    const base = props(
      {
        status: "processing",
        model_id: "soniox-async-v5",
        progress: {
          phase: "transcribing",
          segments_done: 0,
          segments_total,
          processed_ms: 0,
          elapsed_ms: 65_000,
        },
      },
      [],
      {
        transcription_request: {
          model_id: "soniox-async-v5",
          language: "auto",
          streaming_enabled: false,
          speaker_separation_enabled,
        },
      },
    );
    render(
      <MeetingReader
        {...base}
        canceling={canceling}
        models={base.models.map((model) => ({
          ...model,
          capabilities: {
            ...model.capabilities,
            diarization: model.id === "soniox-async-v5",
          },
        }))}
      />,
    );
    return screen.getByRole("button", { name: "Cancel" }).parentElement
      ?.textContent;
  };

  it("counts nothing while Soniox has the whole recording", () => {
    expect(running(1)).toMatch(/^Transcribing[\d:]+ elapsedCancel$/);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(
      screen.getByText(
        "The transcript appears here when the whole meeting is done.",
      ),
    ).toBeTruthy();
  });

  it("does not wait for a part when the whole recording is canceled", () => {
    expect(running(1, true, true)).toBe("CancelingCancel");
  });

  it.each([
    ["a fallback took over in parts", 4, true],
    ["speaker labels are off", 1, false],
  ])("shows how far it has come when %s", (_, total, labels) => {
    expect(running(total, labels)).toContain("0%");
    expect(screen.getByRole("progressbar")).toBeTruthy();
  });
});

describe("MeetingReader playback", () => {
  it("plays from a timestamp and from the text itself", async () => {
    render(<MeetingReader {...props()} />);
    expect(player.current?.paused).toBe(true);

    await userEvent.click(
      screen.getByRole("button", { name: "Play from 1:00" }),
    );
    expect(player.current?.paused).toBe(false);
    expect(player.current?.seek?.seconds).toBe(60);
    const first = player.current?.seek?.key;

    // Clicking the same place again jumps back to it.
    await userEvent.click(screen.getByText("The second part."));
    expect(player.current?.seek?.seconds).toBe(60);
    expect(player.current?.seek?.key).not.toBe(first);
  });

  it("plays from about the clicked word, also between search matches", async () => {
    render(<MeetingReader {...props({ id: "clicked" })} />);
    fireEvent.keyDown(window, { code: "KeyF", ...primaryModifierEventInit() });
    await userEvent.type(screen.getByRole("textbox"), "second");
    const mark = await waitFor(() => document.querySelector("mark")!);
    const line = mark.closest("[data-line]")!;
    const rest = line.lastChild!;
    expect(rest.textContent).toBe(" part.");
    const caret = document.createRange();
    caret.setStart(rest, 6);
    Object.assign(document, { caretRangeFromPoint: () => caret.cloneRange() });
    try {
      // The end of the sentence, which ends at 2:00.
      fireEvent.click(line);
      expect(player.current?.seek?.seconds).toBe(117);
      expect(playing()).toBe("The second part.");
      // Its time still means its start.
      await userEvent.click(
        screen.getByRole("button", { name: "Pause passage from 1:00" }),
      );
      await userEvent.click(
        screen.getByRole("button", { name: "Play from 0:00" }),
      );
      expect(player.current?.seek?.seconds).toBe(0);
    } finally {
      Object.assign(document, { caretRangeFromPoint: undefined });
    }
  });

  it("leaves the page where the reader clicked, and follows from there", () => {
    const view = render(<MeetingReader {...props({ id: "held" })} />);
    const body = view.container.querySelector("[data-slot=page-body]")!;
    Object.defineProperty(body, "clientHeight", { value: 500 });
    // Long passages start above the page while their end is read.
    for (const line of view.container.querySelectorAll("[data-line]")) {
      line.getBoundingClientRect = () => ({ top: -400 }) as DOMRect;
    }
    fireEvent.click(screen.getByText("The second part."));
    playAt(65);
    expect(scrollTo).not.toHaveBeenCalled();
    playAt(121);
    expect(scrollTo).toHaveBeenCalledTimes(1);

    // Once the reader has left, the way back leads to it again.
    fireEvent.click(screen.getByText("The second part."));
    fireEvent.wheel(body);
    fireEvent.click(screen.getByRole("button", { name: "Back to now" }));
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it("has no passage to continue once the recording is over", async () => {
    render(<MeetingReader {...props({ id: "ended" })} />);
    act(() => player.current?.onPausedChange(false));
    playAt(130);
    expect(
      screen.getByRole("button", { name: "Pause passage from 2:00" }),
    ).toBeTruthy();

    act(() => player.current?.onEnded?.());
    expect(player.current?.paused).toBe(true);
    await userEvent.click(
      screen.getByRole("button", { name: "Play from 2:00" }),
    );
    expect(player.current?.seek?.seconds).toBe(120);
    expect(player.current?.paused).toBe(false);
  });

  it("pauses at the timestamp of the passage that is playing, and goes on", async () => {
    render(<MeetingReader {...props({ id: "toggle" })} />);
    const stamp = (name: string) => screen.getByRole("button", { name });
    stamp("Play from 1:00").focus();
    await userEvent.keyboard("{Enter}");
    playAt(75);
    const started = player.current?.seek;

    expect(document.activeElement).toBe(stamp("Pause passage from 1:00"));
    await userEvent.keyboard("{Enter}");
    expect(player.current?.paused).toBe(true);

    expect(document.activeElement).toBe(stamp("Continue passage from 1:00"));
    await userEvent.keyboard(" ");
    expect(player.current?.paused).toBe(false);
    // It goes on from 1:15 and does not start the passage over.
    expect(player.current?.seek).toBe(started);

    await userEvent.click(stamp("Play from 0:00"));
    expect(player.current?.paused).toBe(false);
    expect(player.current?.seek?.seconds).toBe(0);
  });

  it("plays and pauses with K outside text fields, menus, and dialogs", async () => {
    render(<MeetingReader {...props()} />);
    const paused = () => player.current?.paused;
    const press = (init: KeyboardEventInit = {}) =>
      fireEvent.keyDown(document.activeElement!, {
        // What a Korean keyboard layout reports.
        key: "ㅏ",
        code: "KeyK",
        ...init,
      });
    press();
    expect(paused()).toBe(false);
    press({ repeat: true });
    press({ metaKey: true });
    press({ isComposing: true });
    expect(paused()).toBe(false);
    press();
    expect(paused()).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: "More actions" }));
    press();
    await userEvent.click(
      screen.getByRole("menuitem", { name: /Find in transcript/ }),
    );
    await userEvent.keyboard("k");
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("k");
    expect(paused()).toBe(true);
  });

  it("lets Space scroll the transcript away from the line being played", () => {
    const view = render(<MeetingReader {...props({ id: "space" })} />);
    act(() => player.current?.onPausedChange(false));
    playAt(65);
    const back = () => screen.queryByRole("button", { name: "Back to now" });
    // On a button, Space presses it.
    const stamp = screen.getByRole("button", { name: "Play from 0:00" });
    fireEvent.keyDown(stamp, { key: " " });
    expect(back()).toBeNull();
    fireEvent.keyDown(view.container.querySelector("[data-passage]")!, {
      key: " ",
    });
    expect(back()).toBeTruthy();
  });

  it("plays from a timestamp while text is selected", async () => {
    render(<MeetingReader {...props({ id: "selected" })} />);
    window
      .getSelection()
      ?.selectAllChildren(screen.getByText("The first part."));
    fireEvent.click(screen.getByRole("button", { name: "Play from 1:00" }));
    expect(player.current?.seek?.seconds).toBe(60);
    window.getSelection()?.removeAllRanges();
  });

  it("does not start playing when the click ends a text selection", async () => {
    render(<MeetingReader {...props()} />);
    const text = screen.getByText("The first part.");
    window.getSelection()?.selectAllChildren(text);
    fireEvent.click(text);
    expect(player.current?.seek).toBeNull();
    window.getSelection()?.removeAllRanges();
  });

  it("marks the part being played", () => {
    render(<MeetingReader {...props()} />);
    expect(playing()).toBeNull();
    playAt(5);
    expect(playing()).toBe("The first part.");
    // A seek can land a few milliseconds before its target.
    playAt(119.98);
    expect(playing()).toBe("Then a third part.");
  });

  it("stops following when the user scrolls and returns on request", async () => {
    const view = render(<MeetingReader {...props()} />);
    const body = view.container.querySelector<HTMLElement>(
      "[data-slot=page-body]",
    )!;
    Object.defineProperty(body, "clientHeight", { value: 500 });
    const line = view.container.querySelector<HTMLElement>("[data-line='1']")!;
    line.getBoundingClientRect = () => ({ top: 2_000 }) as DOMRect;
    act(() => player.current?.onPausedChange(false));
    playAt(65);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Back to now" })).toBeNull();

    fireEvent.wheel(body);
    playAt(5);
    playAt(66);
    expect(scrollTo).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "Back to now" }));
    expect(scrollTo).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "Back to now" })).toBeNull();
  });
});

describe("MeetingReader coming back", () => {
  it("keeps where the recording was, without playing it", () => {
    const view = render(<MeetingReader {...props({ id: "heard" })} />);
    expect(player.current?.seek).toBeNull();
    act(() => player.current?.onPausedChange(false));
    playAt(62);
    view.unmount();

    render(<MeetingReader {...props({ id: "heard" })} />);
    expect(player.current?.paused).toBe(true);
    expect(player.current?.seek?.seconds).toBe(62);

    cleanup();
    render(<MeetingReader {...props({ id: "another" })} />);
    expect(player.current?.seek).toBeNull();
  });

  it("starts the keyboard at the text in view", async () => {
    const first = render(<MeetingReader {...props({ id: "read" })} />);
    const body = () => document.querySelector("[data-slot=page-body]")!;
    body().scrollTop = 500;
    first.unmount();

    const rects = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        const at = ["Play from 0:00", "Play from 1:00", "Play from 2:00"];
        const label = this.querySelector("[data-start]")?.ariaLabel ?? "";
        const top = this.matches("[data-slot=page-body]")
          ? 0
          : at.indexOf(label) * 400 - 500;
        return { top, bottom: top + 400 } as DOMRect;
      });
    render(<MeetingReader {...props({ id: "read" })} />);
    rects.mockRestore();
    expect(body().scrollTop).toBe(500);
    await userEvent.tab();
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Play from 2:00",
    );
  });
});

describe("MeetingReader find", () => {
  const press = (code: string, shiftKey = false) =>
    fireEvent.keyDown(window, { code, ...primaryModifierEventInit(), shiftKey });
  const current = () =>
    document
      .querySelector("[data-current-match]")
      ?.closest("[data-line]")
      ?.getAttribute("data-line");

  it("highlights every match and moves between them from the keyboard", async () => {
    const view = render(<MeetingReader {...props()} />);
    press("KeyF");
    const field = screen.getByRole("textbox", { name: "Find in transcript" });
    expect(document.activeElement).toBe(field);

    await userEvent.type(field, "part");
    await waitFor(() => expect(screen.getByText("1 of 3")).toBeTruthy());
    expect(document.querySelectorAll("mark")).toHaveLength(3);
    expect(current()).toBe("0");

    await userEvent.keyboard("{Enter}");
    expect(current()).toBe("1");
    press("KeyG");
    expect(current()).toBe("2");
    press("KeyG");
    expect(current()).toBe("0");
    press("KeyG", true);
    expect(screen.getByText("3 of 3")).toBeTruthy();

    await userEvent.type(field, "y");
    await waitFor(() => expect(screen.getByText("No results")).toBeTruthy());

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("search")).toBeNull();
    expect(document.querySelectorAll("mark")).toHaveLength(0);
    // The keys scroll the text again.
    expect(
      view.container
        .querySelector("[data-slot=page-body]")!
        .contains(document.activeElement),
    ).toBe(true);
  });

  it("returns to the only match after the page has left it", async () => {
    const view = render(<MeetingReader {...props()} />);
    press("KeyF");
    const field = screen.getByRole("textbox", { name: "Find in transcript" });
    await userEvent.type(field, "second");
    await waitFor(() => expect(screen.getByText("1 of 1")).toBeTruthy());
    const body = view.container.querySelector("[data-slot=page-body]")!;
    Object.defineProperty(body, "clientHeight", { value: 500 });
    document.querySelector("mark")!.getBoundingClientRect = () =>
      ({ top: 2_000 }) as DOMRect;
    scrollTo.mockClear();
    await userEvent.keyboard("{Enter}");
    expect(scrollTo).toHaveBeenCalledTimes(1);
    press("KeyG");
    expect(scrollTo).toHaveBeenCalledTimes(2);

    // In view, but an older scroll may still be carrying it away.
    body.scrollTop = 700;
    document.querySelector("mark")!.getBoundingClientRect = () =>
      ({ top: 100 }) as DOMRect;
    press("KeyG");
    expect(scrollTo).toHaveBeenLastCalledWith({
      top: 700,
      behavior: "instant",
    });
  });

  it("replaces the last search when find opens again", async () => {
    render(<MeetingReader {...props()} />);
    press("KeyF");
    await userEvent.keyboard("first{Escape}");
    press("KeyF");
    await userEvent.keyboard("second");
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("second");
  });

  it("goes on from the match with Tab, with or without closing find", async () => {
    render(<MeetingReader {...props()} />);
    const timestamp = screen.getByRole("button", { name: "Play from 1:00" });
    press("KeyF");
    await userEvent.type(
      screen.getByRole("textbox", { name: "Find in transcript" }),
      "second",
    );
    await waitFor(() => expect(screen.getByText("1 of 1")).toBeTruthy());

    screen.getByRole("button", { name: "Close find" }).focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(timestamp);
    expect(screen.getByRole("search")).toBeTruthy();

    screen.getByRole("textbox", { name: "Find in transcript" }).focus();
    await userEvent.keyboard("{Escape}");
    // Not the button itself: Space has to scroll the page.
    expect(document.activeElement).toBe(timestamp.parentElement);
    await userEvent.tab();
    expect(document.activeElement).toBe(timestamp);
  });

  it("leaves Enter to the input method while a word is being composed", async () => {
    render(<MeetingReader {...props()} />);
    press("KeyF");
    const field = screen.getByRole("textbox", { name: "Find in transcript" });
    await userEvent.type(field, "part");
    await waitFor(() => expect(screen.getByText("1 of 3")).toBeTruthy());
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    expect(screen.getByText("1 of 3")).toBeTruthy();
  });

  it("releases its shortcuts and listeners when it closes", () => {
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    const view = render(<MeetingReader {...props()} />);
    const mine = added.mock.calls.filter(([type]) => type === "keydown");
    expect(mine.length).toBeGreaterThan(0);
    view.unmount();
    for (const [type, handler] of mine) {
      expect(removed).toHaveBeenCalledWith(type, handler);
    }
    added.mockRestore();
    removed.mockRestore();
  });
});

describe("MeetingReader leaving", () => {
  it("returns to the list with Escape after find, a menu, and a word in progress", async () => {
    const reader = props();
    render(<MeetingReader {...reader} />);
    fireEvent.keyDown(window, { code: "KeyF", ...primaryModifierEventInit() });
    // Find closes first, also when the focus has left its field.
    document.querySelector<HTMLElement>("[data-start]")!.focus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("search")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "More actions" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();

    fireEvent.keyDown(document.body, { key: "Escape", isComposing: true });
    expect(reader.onBack).not.toHaveBeenCalled();

    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(reader.onBack).toHaveBeenCalledOnce();
  });
});

describe("MeetingReader speakers", () => {
  /** One turn of each speaker, all in one part unless `parts` says otherwise. */
  function spoken(
    speakers: string[],
    {
      parts = speakers.map(() => 0),
      ...record
    }: { parts?: number[] } & Partial<MeetingRecord> = {},
    summary: Partial<MeetingSummary> = {},
  ) {
    const reader = props(summary, ["One.", "Two."], {
      ...record,
      speaker_turns: speakers.map((speaker_id, index) => ({
        speaker_id,
        part_index: parts[index],
        start_ms: index * 1_000,
        end_ms: index * 1_000 + 900,
        text: `Turn ${index}.`,
      })),
    });
    reader.detail.transcript = "";
    return reader;
  }
  const names = () => screen.queryAllByRole("button", { name: /^Speaker/ });
  const restarts = () => screen.queryByText(/^Speaker letters start over/);

  it("offers names only while a letter is one person", () => {
    const view = render(<MeetingReader {...spoken(["A", "B", "A"])} />);
    expect(names()).toHaveLength(3);
    expect(screen.getByText(/^Click a speaker/)).toBeTruthy();
    expect(restarts()).toBeNull();

    view.rerender(<MeetingReader {...spoken(["A", "A"], { parts: [0, 1] })} />);
    expect(names()).toHaveLength(0);
    expect(screen.getAllByText("Speaker A")).toHaveLength(2);
    expect(restarts()).toBeTruthy();
    expect(screen.queryByText(/^Click a speaker/)).toBeNull();

    // The next part can give the same letter to someone else.
    view.rerender(
      <MeetingReader {...spoken(["A"], {}, { status: "processing" })} />,
    );
    expect(names()).toHaveLength(0);
  });

  it("names a speaker everywhere from the keyboard", async () => {
    const reader = spoken(["A", "B", "A"]);
    const view = render(<MeetingReader {...reader} />);
    names()[2].focus();
    await userEvent.keyboard("{Enter}");
    const field = await screen.findByRole<HTMLInputElement>("textbox", {
      name: "Name",
    });
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe("Speaker A");
    expect(screen.getByText("Changes 2 passages")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Reset/ })).toBeNull();

    // The old name is selected, so typing replaces it.
    await userEvent.keyboard("  Minji {Enter}");
    expect(reader.onNameSpeaker).toHaveBeenCalledExactlyOnceWith("A", "Minji");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(names()[2]);

    reader.detail = {
      ...reader.detail,
      record: { ...reader.detail.record, speaker_names: { A: "Minji" } },
    };
    view.rerender(<MeetingReader {...reader} />);
    expect(screen.getAllByRole("button", { name: "Minji" })).toHaveLength(2);
    // The text below must not move up under the reader.
    expect(screen.getByText(/^Click a speaker/)).toBeTruthy();

    await userEvent.click(screen.getAllByRole("button", { name: "Minji" })[0]);
    await userEvent.click(
      await screen.findByRole("button", { name: "Reset to Speaker A" }),
    );
    expect(reader.onNameSpeaker).toHaveBeenLastCalledWith("A", "");
  });

  it("closes with Escape and changes nothing without a new name", async () => {
    const reader = spoken(["A"]);
    render(<MeetingReader {...reader} />);
    await userEvent.click(names()[0]);
    await screen.findByRole("dialog");
    await userEvent.keyboard("Minji{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(names()[0]);
    expect(reader.onBack).not.toHaveBeenCalled();

    await userEvent.click(names()[0]);
    await screen.findByRole("dialog");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(reader.onNameSpeaker).not.toHaveBeenCalled();
  });

  it("keeps the typed name when it could not be saved", async () => {
    const reader = spoken(["A"]);
    reader.onNameSpeaker = vi.fn().mockRejectedValue("The disk is full.");
    render(<MeetingReader {...reader} />);
    await userEvent.click(names()[0]);
    await screen.findByRole("dialog");
    await userEvent.keyboard("Minji{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The disk is full.",
    );
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("Minji");
  });

  it("stops following the playback while a name is typed", async () => {
    render(<MeetingReader {...spoken(["A", "B"])} />);
    act(() => player.current?.onPausedChange(false));
    playAt(0.5);
    await userEvent.click(names()[0]);
    await screen.findByRole("dialog");
    scrollTo.mockClear();
    playAt(1.5);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(player.current?.paused).toBe(false);
  });
});

describe("MeetingReader states", () => {
  it("shows the whole title above the facts, with one heading", () => {
    const title = "Quarterly planning with design, research, and engineering";
    render(<MeetingReader {...props({ title })} />);
    const body = document.querySelector<HTMLElement>("[data-slot=page-body]")!;
    const shown = within(body).getByText(title);
    const facts = within(body).getByText(/· Whisper Medium$/);
    expect(
      shown.compareDocumentPosition(facts) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getAllByRole("heading", { name: title })).toHaveLength(1);
  });

  it("shows readable facts about a finished meeting", () => {
    render(
      <MeetingReader {...props({ language: "ko", duration_ms: 4_080_000 })} />,
    );
    expect(
      screen.getByText(/August 12.* · 1 hr 8 min · Korean · Whisper Medium$/),
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
  });

  it("copies what the page shows, with times on request", async () => {
    const user = userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue();
    const view = render(<MeetingReader {...props({}, ["One.", "Two."])} />);
    await user.click(screen.getByRole("button", { name: "Copy transcript" }));
    expect(writeText).toHaveBeenLastCalledWith("One.\n\nTwo.");
    expect(await screen.findByText("Copied")).toBeTruthy();

    const menu = () =>
      user.click(screen.getByRole("button", { name: "More actions" }));
    await menu();
    await user.click(screen.getByRole("menuitem", { name: "Copy with times" }));
    expect(writeText).toHaveBeenLastCalledWith("[0:00] One.\n\n[1:00] Two.");

    // A transcript corrected by hand has no times.
    const edited = props({}, ["One.", "Two."]);
    edited.detail.transcript = "One, by hand.";
    view.rerender(<MeetingReader {...edited} />);
    await menu();
    expect(screen.getByRole("menuitem", { name: "Rename…" })).toBeTruthy();
    expect(
      screen.queryByRole("menuitem", { name: "Copy with times" }),
    ).toBeNull();
  });

  it("offers to transcribe a recording that has no text yet", async () => {
    const reader = props(
      {
        status: "recorded",
        capture_warning: "Microphone audio was unavailable",
      },
      [],
    );
    render(<MeetingReader {...reader} />);
    expect(screen.getByText("Partial audio")).toBeTruthy();
    expect(screen.getByText("Microphone audio was unavailable")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Copy transcript" }),
    ).toBeNull();
    // The default model is not a fact about this recording yet.
    expect(screen.queryByText(/Whisper/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Transcribe" }));
    expect(reader.onTranscribe).toHaveBeenCalledOnce();
  });

  it("explains a failure and offers to resume or start over", async () => {
    const reader = props(
      {
        status: "failed",
        error: "Segment 4 transcription failed: timeout",
        progress: {
          segments_total: 5,
          segments_done: 3,
          processed_ms: 1,
          elapsed_ms: 1,
        },
      },
      undefined,
      { failed_segments: 2, failed_phase: "transcribing" },
    );
    render(<MeetingReader {...reader} />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("2 parts could not be transcribed");
    expect(alert.textContent).toContain(
      "Segment 4 transcription failed: timeout",
    );
    expect(alert.textContent).toContain("3 of 5 parts are saved.");
    // What was transcribed stays readable.
    expect(screen.getByText("The first part.")).toBeTruthy();
    await userEvent.click(
      within(alert).getByRole("button", { name: "Resume" }),
    );
    await userEvent.click(
      within(alert).getByRole("button", { name: "Start over" }),
    );
    expect(reader.onResume).toHaveBeenCalledOnce();
    expect(reader.onTranscribe).toHaveBeenCalledOnce();
  });

  it("names the stage a transcription stopped in", () => {
    render(
      <MeetingReader
        {...props({ status: "failed", error: "model file not found" }, [], {
          failed_phase: "preparing_audio",
        })}
      />,
    );
    expect(screen.getByText("Stopped while preparing audio")).toBeTruthy();
  });

  it("treats a canceled transcription as a choice, not as an error", () => {
    render(<MeetingReader {...props({ status: "canceled" })} />);
    expect(screen.getByText("You canceled this transcription")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Resume" })).toBeTruthy();
  });

  it("shows progress, the text so far, and Cancel while it runs", async () => {
    const reader = props({ status: "processing" });
    render(
      <MeetingReader
        {...reader}
        live={{
          progress: {
            receivedAtMs: Date.now(),
            payload: {
              id: "m",
              status: "processing",
              phase: "transcribing",
              segments_total: 12,
              segments_done: 3,
              processed_ms: 450_000,
              duration_ms: 1_800_000,
              elapsed_ms: 300_000,
              eta_ms: 900_000,
            },
          },
        }}
      />,
    );
    expect(screen.getByText("Transcribing")).toBeTruthy();
    expect(screen.getByText("part 4 of 12 · about 15 min left")).toBeTruthy();
    expect(screen.getByText("25%")).toBeTruthy();
    expect(
      screen.getByRole("log", { name: "Live transcript" }).textContent,
    ).toContain("The first part.");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(reader.onCancel).toHaveBeenCalledOnce();
  });

  it("does not offer Resume for a meeting that is only waiting", () => {
    render(<MeetingReader {...props({ status: "pending" }, [])} />);
    expect(screen.getByText("Waiting")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("names each speaker once per paragraph", () => {
    const reader = props({}, ["a b c"], {
      speaker_turns: ["A", "A", "B"].map((speaker_id, index) => ({
        speaker_id,
        part_index: 0,
        start_ms: index * 1_000,
        end_ms: index * 1_000 + 900,
        text: `Turn ${index}.`,
      })),
    });
    reader.detail.transcript = "";
    render(<MeetingReader {...reader} />);
    expect(screen.getAllByText("Speaker A")).toHaveLength(1);
    expect(screen.getAllByText("Speaker B")).toHaveLength(1);
    playAt(1.2);
    expect(playing()).toBe("Turn 1.");
  });

  it("hands the selected word to the dialog that corrects it", async () => {
    const correct = vi.fn();
    render(
      <CorrectWordContext value={correct}>
        <MeetingReader {...props()} />
      </CorrectWordContext>,
    );
    const choose = async () => {
      await userEvent.click(
        screen.getByRole("button", { name: "More actions" }),
      );
      await userEvent.click(
        screen.getByRole("menuitem", { name: "Correct a word…" }),
      );
      return correct.mock.lastCall;
    };
    const text = screen.getByText("The second part.").firstChild!;
    window.getSelection()!.setBaseAndExtent(text, 4, text, 10);
    expect(await choose()).toEqual(["second"]);
    window.getSelection()!.removeAllRanges();
    expect(await choose()).toEqual([""]);
  });

  it("keeps folder and visibility actions in the menu", async () => {
    const reader = props();
    render(<MeetingReader {...reader} />);
    for (const [item, spy] of [
      [showInFileManagerLabel(), reader.onOpenFolder],
      ["Hide from list", reader.onSetHidden],
    ] as const) {
      await userEvent.click(
        screen.getByRole("button", { name: "More actions" }),
      );
      await userEvent.click(screen.getByRole("menuitem", { name: item }));
      expect(spy, item).toHaveBeenCalledOnce();
    }
    expect(screen.queryByText(/Delete/)).toBeNull();
  });
});
