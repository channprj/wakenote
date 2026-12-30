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
import * as client from "@/lib/tauri-client";
import type { RecentTranscript } from "@/lib/types";
import { TranscriptsView } from "./TranscriptsView";
import {
  DAY,
  installDomStubs,
  transcript,
  viewProps,
} from "./transcripts/test-helpers";

const { toast } = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  }),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/tauri-client", async (original) => ({
  ...(await original<typeof client>()),
  searchTranscripts: vi
    .fn()
    .mockResolvedValue({ transcripts: [], total: 0, days: [], in_icloud: 0 }),
}));
const searchTranscripts = vi.mocked(client.searchTranscripts);

installDomStubs();
const writeText = vi.fn();
beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const at = (
  clock: string,
  text: string,
  overrides: Partial<RecentTranscript> = {},
) =>
  transcript({ text, recorded_at: `${DAY}T${clock}:00+09:00`, ...overrides });

const morning = at("09:00", "morning notes");
const noon = at("12:00", "noon notes", { source_label: "dictation" });
const evening = at("18:00", "evening notes");
const threeEntries = [noon, evening, morning];

const checkbox = (clock: string) =>
  screen.getByRole("checkbox", {
    name: `Select transcript ${DAY} ${clock}:00`,
  });
const row = (text: string) => {
  const item = screen.getByText(text).closest("li");
  if (!item) throw new Error(`No row for ${text}`);
  return item;
};
const shownTexts = () =>
  within(screen.getByRole("list", { name: "Transcripts" }))
    .getAllByRole("listitem")
    .map((item) => item.querySelector("p.prose-text")?.textContent);
const checked = () =>
  screen
    .getAllByRole("checkbox")
    .map((box) => box.getAttribute("aria-checked") === "true");
const openDayMenu = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole("button", { name: "More day actions" }));

describe("reading a day", () => {
  it("shows times without the date, newest first, and names other sources", () => {
    render(<TranscriptsView {...viewProps({ [DAY]: threeEntries })} />);
    expect(shownTexts()).toEqual([
      "evening notes",
      "noon notes",
      "morning notes",
    ]);
    expect(within(row("noon notes")).getByText("12:00")).toBeTruthy();
    expect(within(row("noon notes")).getByText("Dictation")).toBeTruthy();
    expect(within(row("morning notes")).queryByText("Mic")).toBeNull();
    expect(screen.getByText("3 transcripts")).toBeTruthy();
    expect(screen.queryByText(DAY)).toBeNull();
  });

  it("reverses the order from the day menu and remembers the choice", async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn();
    render(
      <TranscriptsView
        {...viewProps({ [DAY]: threeEntries })}
        onChoose={onChoose}
      />,
    );
    await openDayMenu(user);
    await user.click(screen.getByRole("menuitem", { name: /^Order/ }));
    fireEvent.click(
      await screen.findByRole("menuitemradio", { name: "Oldest first" }),
    );
    expect(shownTexts()[0]).toBe("morning notes");
    expect(onChoose).toHaveBeenCalledWith({ order: "oldest" });
  });

  it("opens with the choices it is given", () => {
    render(
      <TranscriptsView
        {...viewProps({ "2026-05-09": [morning, noon] })}
        initialChoice={{ day: "2026-05-09", source: "dictation" }}
      />,
    );
    expect(screen.getByRole("heading", { name: "Yesterday" })).toBeTruthy();
    expect(shownTexts()).toEqual(["noon notes"]);
    expect(
      screen.getByRole("combobox", { name: "Transcript source" }).textContent,
    ).toContain("Dictations (1)");
  });

  it("keeps the dictation filter on a day without dictations", async () => {
    const user = userEvent.setup();
    render(
      <TranscriptsView
        {...viewProps({ [DAY]: [morning, noon], "2026-05-09": [evening] })}
      />,
    );
    await user.click(
      screen.getByRole("combobox", { name: "Transcript source" }),
    );
    await user.click(screen.getByRole("option", { name: "Dictations (1)" }));
    expect(shownTexts()).toEqual(["noon notes"]);
    expect(screen.getByText("1 of 2")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Previous week" }));
    await user.click(
      screen.getByRole("button", { name: "Go to 2026-05-09 transcripts" }),
    );
    expect(screen.getByText("No dictations on this day")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show all sources" }));
    expect(shownTexts()).toEqual(["evening notes"]);
  });

  it("pages long days and starts over when the page size changes", async () => {
    const user = userEvent.setup();
    const entries = Array.from({ length: 51 }, (_, index) =>
      transcript({
        text: `Transcript ${index + 1}`,
        recorded_at: new Date(
          Date.parse(`${DAY}T01:00:00+09:00`) + index * 1000,
        ).toISOString(),
      }),
    );
    render(<TranscriptsView {...viewProps({ [DAY]: entries })} />);
    expect(shownTexts()).toHaveLength(50);
    expect(shownTexts()[0]).toBe("Transcript 51");
    expect(screen.getByText("1–50 of 51")).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Next Transcript page" }),
    );
    expect(shownTexts()).toEqual(["Transcript 1"]);

    await openDayMenu(user);
    await user.click(screen.getByRole("menuitem", { name: /^Per page/ }));
    const sizes = await screen.findAllByRole("menuitemradio");
    expect(sizes.map((size) => size.textContent)).toEqual([
      "30",
      "50",
      "100",
      "200",
    ]);
    fireEvent.click(sizes[2]);
    expect(shownTexts()).toHaveLength(51);
    expect(
      screen.queryByRole("navigation", { name: "Transcript pages" }),
    ).toBeNull();
  }, 20_000);
});

describe("days that show no text", () => {
  it("tells an unread day, a failed one, and an empty one apart", async () => {
    const user = userEvent.setup();
    const props = viewProps({});
    const view = render(<TranscriptsView {...props} />);
    expect(screen.getByText("Loading transcripts")).toBeTruthy();

    view.rerender(
      <TranscriptsView
        {...props}
        errorByDay={new Map([[DAY, "Folder is offline"]])}
      />,
    );
    expect(screen.getByText("Could not read this day")).toBeTruthy();
    expect(screen.getByText("Folder is offline")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(props.onReloadDay).toHaveBeenCalledWith(DAY);

    const onOpenCapture = vi.fn();
    view.rerender(
      <TranscriptsView
        {...viewProps({ [DAY]: [] })}
        onOpenCapture={onOpenCapture}
      />,
    );
    expect(screen.getByText("No transcripts on this day")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open Capture" }));
    expect(onOpenCapture).toHaveBeenCalledOnce();
  });

  it("offers what iCloud still keeps, without counting hidden items", async () => {
    const user = userEvent.setup();
    const props = viewProps({ [DAY]: [morning] }, { [DAY]: [noon] });
    const view = render(<TranscriptsView {...props} />);
    expect(screen.queryByText(/iCloud/)).toBeNull();

    view.rerender(
      <TranscriptsView {...props} days={[{ day: DAY, count: 4 }]} />,
    );
    await user.click(
      screen.getByRole("button", { name: "Download 2 more from iCloud" }),
    );
    expect(props.onReloadDay).toHaveBeenCalledWith(DAY);

    view.rerender(
      <TranscriptsView
        {...viewProps({ [DAY]: [] })}
        days={[{ day: DAY, count: 5 }]}
      />,
    );
    expect(screen.getByText("5 transcripts are in iCloud")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download" })).toBeTruthy();
  });

  it("explains the hidden list and leads out of it", async () => {
    const user = userEvent.setup();
    const props = viewProps({ [DAY]: [] }, { [DAY]: [noon] });
    const view = render(<TranscriptsView {...props} />);
    await user.click(screen.getByRole("button", { name: "Show 1 hidden" }));
    expect(shownTexts()).toEqual(["noon notes"]);
    view.rerender(<TranscriptsView {...viewProps({ [DAY]: [] })} />);
    expect(screen.getByText("No hidden transcripts on this day")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Back to the list" }));
    expect(screen.getByText("No transcripts on this day")).toBeTruthy();
  });
});

describe("find in the day", () => {
  it("marks matches and steps through them across pages", async () => {
    const user = userEvent.setup();
    const entries = Array.from({ length: 51 }, (_, index) =>
      transcript({
        text: index % 50 === 0 ? `Needle ${index}` : `Hay ${index}`,
        recorded_at: new Date(
          Date.parse(`${DAY}T01:00:00+09:00`) + index * 1000,
        ).toISOString(),
      }),
    );
    render(<TranscriptsView {...viewProps({ [DAY]: entries })} />);
    await user.keyboard("{Meta>}f{/Meta}");
    const field = screen.getByRole("textbox", { name: "Find in this day" });
    expect(document.activeElement).toBe(field);
    await user.type(field, "needle");
    const current = () =>
      document.querySelector("mark[data-current='true']")?.closest("li")
        ?.textContent;
    expect(screen.getByText("1 of 2")).toBeTruthy();
    expect(current()).toContain("Needle 50");

    await user.keyboard("{Enter}");
    expect(screen.getByText("2 of 2")).toBeTruthy();
    expect(current()).toContain("Needle 0");
    expect(screen.getByText("Page 2 of 2")).toBeTruthy();
    await user.keyboard("{Shift>}{Enter}{/Shift}");
    expect(current()).toContain("Needle 50");

    await user.keyboard("zzz");
    expect(screen.getByText("Not on this day")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect((field as HTMLInputElement).value).toBe("");
    expect(document.querySelector("mark")).toBeNull();
  });
});

describe("find on other days", () => {
  const yesterday = transcript({
    text: "budget and roadmap",
    recorded_at: "2026-05-09T10:00:00+09:00",
    transcript_path: "/WakeNote/20260509/100000.txt",
  });
  const scrolledTo = () =>
    vi
      .mocked(HTMLElement.prototype.scrollIntoView)
      .mock.contexts.map((element) => (element as HTMLElement).textContent);

  it("leads from a day without the words to one that has them", async () => {
    const user = userEvent.setup();
    searchTranscripts.mockResolvedValue({
      transcripts: [],
      total: 1,
      days: [{ day: "2026-05-09", count: 1 }],
      in_icloud: 0,
    });
    render(
      <TranscriptsView
        {...viewProps({ [DAY]: threeEntries, "2026-05-09": [yesterday] })}
        initialChoice={{ source: "dictation" }}
      />,
    );
    await user.type(
      screen.getByRole("textbox", { name: "Find in this day" }),
      "roadmap",
    );
    expect(screen.getByText("Not on this day")).toBeTruthy();
    await user.click(
      await screen.findByRole("button", { name: "Yesterday 1" }),
    );

    expect(screen.getByRole("heading", { name: "Yesterday" })).toBeTruthy();
    expect(shownTexts()).toEqual(["budget and roadmap"]);
    expect(screen.getByText("1 of 1")).toBeTruthy();
    expect(await screen.findByText("Only on this day")).toBeTruthy();
  });

  it("shows the transcript a search opened once its day is read", () => {
    HTMLElement.prototype.scrollIntoView = vi.fn();
    const find = {
      query: "notes",
      path: morning.transcript_path,
      start: morning.text.indexOf("notes"),
    };
    const { rerender } = render(
      <TranscriptsView {...viewProps({})} initialFind={find} />,
    );
    expect(scrolledTo()).toEqual([]);
    rerender(
      <TranscriptsView
        {...viewProps({ [DAY]: threeEntries })}
        initialFind={find}
      />,
    );
    expect(screen.getByText("3 of 3")).toBeTruthy();
    expect(scrolledTo()).toEqual(["notes"]);
    expect(
      document.querySelector("mark[data-current='true']")?.closest("p")
        ?.textContent,
    ).toBe("morning notes");
  });
});

describe("selecting", () => {
  it("paints over rows from the margin and leaves the text selectable", () => {
    render(<TranscriptsView {...viewProps({ [DAY]: threeEntries })} />);
    const margin = (text: string) =>
      row(text).querySelector("time") as HTMLElement;

    fireEvent.pointerDown(screen.getByText("noon notes"), { button: 0 });
    expect(checked()).toEqual([false, false, false]);

    fireEvent.pointerDown(margin("evening notes"), { button: 0 });
    fireEvent.pointerEnter(row("noon notes"));
    fireEvent.pointerUp(window);
    fireEvent.pointerEnter(row("morning notes"));
    expect(checked()).toEqual([true, true, false]);
    expect(screen.getByText("2 selected")).toBeTruthy();

    fireEvent.pointerDown(margin("evening notes"), { button: 0 });
    fireEvent.pointerUp(window);
    expect(checked()).toEqual([false, true, false]);
    fireEvent.pointerDown(margin("morning notes"), {
      button: 0,
      shiftKey: true,
    });
    expect(checked()).toEqual([true, true, true]);
  });

  it("selects with the mouse and with the keyboard, and Escape clears", async () => {
    const user = userEvent.setup();
    render(<TranscriptsView {...viewProps({ [DAY]: threeEntries })} />);
    await user.click(checkbox("09:00"));
    expect(checked()).toEqual([false, false, true]);
    checkbox("18:00").focus();
    await user.keyboard(" ");
    expect(checked()).toEqual([true, false, true]);
    await user.click(screen.getByRole("button", { name: "Select all" }));
    expect(checked()).toEqual([true, true, true]);
    await user.keyboard("{Escape}");
    expect(checked()).toEqual([false, false, false]);
    await user.keyboard("{Meta>}a{/Meta}");
    expect(checked()).toEqual([true, true, true]);
  });

  it("clears the selection when another page of rows is shown", async () => {
    const user = userEvent.setup();
    render(
      <TranscriptsView
        {...viewProps({ [DAY]: threeEntries }, { [DAY]: [transcript()] })}
      />,
    );
    await user.click(checkbox("09:00"));
    await user.click(screen.getByRole("button", { name: /^Hidden/ }));
    await user.click(screen.getByRole("button", { name: /^Hidden/ }));
    expect(checked()).toEqual([false, false, false]);
  });

  it("copies the selection with Cmd+C and keeps it, but not over a field", async () => {
    const user = userEvent.setup({ writeToClipboard: false });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(<TranscriptsView {...viewProps({ [DAY]: threeEntries })} />);
    await user.keyboard("{Meta>}c{/Meta}");
    expect(writeText).not.toHaveBeenCalled();
    await user.click(checkbox("09:00"));
    await user.click(checkbox("12:00"));
    await user.keyboard("{Meta>}c{/Meta}");
    expect(writeText).toHaveBeenCalledWith(
      `${DAY} 12:00:00 [Dict] - noon notes\n${DAY} 09:00:00 [Mic] - morning notes`,
    );
    expect(await screen.findByText("Copied")).toBeTruthy();
    expect(screen.getByText("2 selected")).toBeTruthy();

    writeText.mockClear();
    screen.getByRole("textbox", { name: "Find in this day" }).focus();
    await user.keyboard("{Meta>}c{/Meta}");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("offers a merge once two recordings can be merged", async () => {
    const user = userEvent.setup();
    const props = viewProps({ [DAY]: threeEntries });
    render(<TranscriptsView {...props} />);
    await user.click(checkbox("18:00"));
    expect(screen.queryByRole("button", { name: /^Merge audio/ })).toBeNull();
    await user.click(checkbox("09:00"));
    await user.click(
      screen.getByRole("button", { name: "Merge audio of 2 recordings" }),
    );
    expect(props.onMergeAudio).toHaveBeenCalledWith([morning, evening]);
    expect(screen.getByText("2 selected")).toBeTruthy();
  });
});

describe("hiding", () => {
  it("hides the selection as one batch and offers to undo it", async () => {
    const user = userEvent.setup();
    const props = viewProps({ [DAY]: threeEntries });
    render(<TranscriptsView {...props} />);
    await user.click(checkbox("18:00"));
    await user.click(checkbox("09:00"));
    await user.click(screen.getByRole("button", { name: "Hide selected" }));
    expect(props.onSetHidden).toHaveBeenCalledWith([evening, morning], true);
    expect(screen.queryByText("2 selected")).toBeNull();
    const [message, options] = toast.mock.calls[0];
    expect(message).toBe("2 transcripts hidden");
    options.action.onClick();
    expect(props.onSetHidden).toHaveBeenLastCalledWith(
      [evening, morning],
      false,
    );
  });

  it("takes the Undo offer away with the page", async () => {
    const user = userEvent.setup();
    const view = render(
      <TranscriptsView {...viewProps({ [DAY]: threeEntries })} />,
    );
    await user.click(checkbox("18:00"));
    await user.click(screen.getByRole("button", { name: "Hide selected" }));
    const { id } = toast.mock.calls[0][1];
    expect(toast.dismiss).not.toHaveBeenCalled();
    view.unmount();
    expect(toast.dismiss).toHaveBeenCalledWith(id);
  });

  it("keeps the selection when hiding fails", async () => {
    const user = userEvent.setup();
    const props = viewProps({ [DAY]: threeEntries });
    props.onSetHidden.mockResolvedValue(false);
    render(<TranscriptsView {...props} />);
    await user.click(checkbox("18:00"));
    await user.click(screen.getByRole("button", { name: "Hide selected" }));
    expect(checked()).toEqual([true, false, false]);
    expect(toast).not.toHaveBeenCalled();
  });

  it("restores from the hidden list", async () => {
    const user = userEvent.setup();
    const props = viewProps({ [DAY]: [morning] }, { [DAY]: [noon] });
    render(<TranscriptsView {...props} />);
    await user.click(screen.getByRole("button", { name: /^Hidden/ }));
    expect(screen.getByText("1 hidden")).toBeTruthy();
    await user.click(checkbox("12:00"));
    await user.click(screen.getByRole("button", { name: "Restore selected" }));
    expect(props.onSetHidden).toHaveBeenCalledWith([noon], false);
  });
});

describe("menus", () => {
  const models = [
    { id: "small", display_name: "Whisper Small", status: "installed" },
    { id: "medium", display_name: "Whisper Medium", status: "ready" },
    { id: "large", display_name: "Whisper Large", status: "missing" },
  ] as const;

  it("acts on one row from its menu button", async () => {
    const user = userEvent.setup();
    const props = viewProps({ [DAY]: threeEntries });
    render(
      <TranscriptsView {...props} models={models} selectedModelId="medium" />,
    );
    await user.click(
      screen.getByRole("button", { name: "More actions for 18:00" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Show in Finder" }));
    expect(props.onOpenFolder).toHaveBeenCalledWith(evening.audio_path);

    await user.click(
      screen.getByRole("button", { name: "More actions for 18:00" }),
    );
    await user.click(
      screen.getByRole("menuitem", { name: "Transcribe again with" }),
    );
    const small = await screen.findByRole("menuitem", {
      name: "Whisper Small",
    });
    expect(
      within(small.parentElement as HTMLElement)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["Whisper Medium", "Whisper Small"]);
    fireEvent.click(small);
    expect(props.onRegenerate).toHaveBeenCalledWith(
      [evening],
      "small",
      "Whisper Small",
    );
  });

  it("targets the selection only when the row is part of it", async () => {
    const user = userEvent.setup();
    const props = viewProps({ [DAY]: threeEntries });
    render(<TranscriptsView {...props} />);
    await user.click(checkbox("18:00"));
    await user.click(checkbox("12:00"));

    fireEvent.contextMenu(screen.getByText("morning notes"));
    await user.click(screen.getByRole("menuitem", { name: "Hide from list" }));
    expect(props.onSetHidden).toHaveBeenLastCalledWith([morning], true);
    expect(checked()).toEqual([true, true, false]);

    fireEvent.contextMenu(screen.getByText("noon notes"));
    expect(
      screen.getByRole("menuitem", { name: "Copy 2 transcripts" }),
    ).toBeTruthy();
    await user.click(screen.getByRole("menuitem", { name: "Hide from list" }));
    expect(props.onSetHidden).toHaveBeenLastCalledWith([evening, noon], true);
  });

  it("leaves the menu to the system only over the selected text", () => {
    render(<TranscriptsView {...viewProps({ [DAY]: threeEntries })} />);
    const selected = screen.getByText("noon notes");
    window.getSelection()?.selectAllChildren(selected);
    const rightClick = (target: HTMLElement) => {
      fireEvent.pointerDown(target, { button: 2 });
      fireEvent.contextMenu(target);
    };

    rightClick(selected);
    expect(screen.queryByRole("menu")).toBeNull();
    rightClick(screen.getByText("evening notes"));
    expect(screen.getByRole("menuitem", { name: "Copy text" })).toBeTruthy();
    expect(window.getSelection()?.isCollapsed).toBe(true);
  });

  it("offers the day's exports, reload, and reports with reasons", async () => {
    const user = userEvent.setup();
    const props = viewProps({ [DAY]: threeEntries });
    render(
      <TranscriptsView
        {...props}
        reportBlockers={{ summary: null, detailed_report: "Add a chat server" }}
      />,
    );
    const choose = async (name: string) => {
      await openDayMenu(user);
      await user.click(screen.getByRole("menuitem", { name }));
    };
    await choose("Export day…");
    await choose("Export all days…");
    expect(props.onExport.mock.calls).toEqual([[DAY], [null]]);
    await choose("Reload from iCloud");
    expect(props.onReloadDay).toHaveBeenCalledWith(DAY);
    await choose("Summarize");
    expect(props.onReport).toHaveBeenCalledWith(
      [evening, noon, morning],
      "summary",
    );
    await choose("Merge audio of 3 recordings");
    expect(props.onMergeAudio).toHaveBeenCalledWith([morning, noon, evening]);
    await openDayMenu(user);
    const report = screen.getByRole("menuitem", {
      name: /Create detailed report/,
    });
    expect(report.getAttribute("aria-disabled")).toBe("true");
    expect(report.textContent).toContain("Add a chat server");
  });

  it("says why an export or a second report must wait", async () => {
    const user = userEvent.setup();
    render(
      <TranscriptsView
        {...viewProps({ [DAY]: threeEntries })}
        reportBlockers={{ summary: null, detailed_report: null }}
        exportRunning
        reportRunning
        reloadingDay={DAY}
      />,
    );
    await openDayMenu(user);
    const reason = (name: RegExp) =>
      screen.getByRole("menuitem", { name }).textContent;
    expect(reason(/^Export day/)).toContain("Another export is running");
    expect(reason(/^Export all/)).toContain("Another export is running");
    expect(reason(/^Reload/)).toContain("Reloading now");
    expect(reason(/^Summarize/)).toContain("A report is already running");
  });

  it("copies the shown transcripts of the day from the header", async () => {
    render(<TranscriptsView {...viewProps({ [DAY]: threeEntries })} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy day" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    expect(writeText.mock.calls[0][0].split("\n")).toHaveLength(3);
  });
});

describe("moving to the Trash", () => {
  const confirm = async () => {
    const user = userEvent.setup();
    await user.click(checkbox("18:00"));
    await user.click(
      screen.getByRole("button", {
        name: "Move selected transcripts to Trash",
      }),
    );
    expect(screen.getByText("Move 1 transcript to Trash?")).toBeTruthy();
    expect(screen.getByText(/audio, transcript text, metadata/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Move to Trash" }));
  };

  it("asks first, then clears and stops what was moved", async () => {
    const props = viewProps({ [DAY]: threeEntries });
    props.onTrash.mockResolvedValue(new Set([evening.transcript_path]));
    render(<TranscriptsView {...props} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Play recording from 18:00" }),
    );
    await confirm();
    expect(props.onTrash).toHaveBeenCalledWith([evening]);
    await waitFor(() => expect(checked()).toEqual([false, false, false]));
    expect(
      screen.queryByRole("region", { name: "Transcript player" }),
    ).toBeNull();
  });

  it("keeps the selection of what could not be moved", async () => {
    render(<TranscriptsView {...viewProps({ [DAY]: threeEntries })} />);
    await confirm();
    expect(checked()).toEqual([true, false, false]);
  });
});

describe("playing", () => {
  const player = () =>
    screen.getByRole("region", { name: "Transcript player" });

  it("plays one row at a time and keeps row and player in step", () => {
    const silent = at("08:00", "no audio", { audio_path: null });
    render(
      <TranscriptsView {...viewProps({ [DAY]: [...threeEntries, silent] })} />,
    );
    expect(
      screen.queryByRole("button", { name: "Play recording from 08:00" }),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Play recording from 18:00" }),
    );
    expect(within(player()).getByText("evening notes")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Play recording from 09:00" }),
    );
    expect(within(player()).getByText("morning notes")).toBeTruthy();
    fireEvent.click(
      within(player()).getByRole("button", { name: "Pause recording" }),
    );
    expect(
      screen
        .getByRole("button", { name: "Play recording from 09:00" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(
      within(player()).getByRole("button", { name: "Close player" }),
    );
    expect(
      screen.queryByRole("region", { name: "Transcript player" }),
    ).toBeNull();
  });

  it("goes on with the next recording only when autoplay is on", () => {
    const props = viewProps({ [DAY]: threeEntries });
    const view = render(<TranscriptsView {...props} autoPlayNext />);
    fireEvent.click(
      screen.getByRole("button", { name: "Play recording from 18:00" }),
    );
    expect(within(player()).getByText("Autoplay next is on")).toBeTruthy();
    const end = () =>
      act(() => {
        fireEvent.ended(player().querySelector("audio") as HTMLAudioElement);
      });
    end();
    expect(within(player()).getByText("noon notes")).toBeTruthy();
    view.rerender(<TranscriptsView {...props} />);
    end();
    expect(within(player()).getByText("noon notes")).toBeTruthy();
    expect(
      within(player()).getByRole("button", { name: "Play recording" }),
    ).toBeTruthy();
  });

  it("keeps playing while the hidden list is shown", async () => {
    const user = userEvent.setup();
    render(
      <TranscriptsView
        {...viewProps({ [DAY]: [morning] }, { [DAY]: [noon] })}
      />,
    );
    await user.click(
      screen.getByRole("button", { name: "Play recording from 09:00" }),
    );
    await user.click(screen.getByRole("button", { name: /^Hidden/ }));
    expect(within(player()).getByText("morning notes")).toBeTruthy();
  });
});

it("does not touch window listeners when it renders again", () => {
  const props = viewProps({ [DAY]: threeEntries });
  const view = render(<TranscriptsView {...props} />);
  const add = vi.spyOn(window, "addEventListener");
  for (let index = 0; index < 5; index += 1) {
    view.rerender(<TranscriptsView {...props} />);
  }
  expect(add).not.toHaveBeenCalled();
  add.mockRestore();
});
