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
import { primaryModifierKeyboard, shortcutHint, showInFileManagerLabel, usesMetaModifier } from "@/lib/primary-modifier";
import * as client from "@/lib/tauri-client";
import type { RecentTranscript } from "@/lib/types";
import { CorrectWordContext } from "./dictionary/CorrectWord";
import { TranscriptsView, type TranscriptsViewProps } from "./TranscriptsView";
import {
  DAY,
  installDomStubs,
  installFocusVisible,
  installRowLayout,
  pageBody,
  scrollPageTo,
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

/** `count` transcripts, a second apart, named "Line 1" and up. */
const lines = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    transcript({
      text: `Line ${index + 1}`,
      recorded_at: new Date(
        Date.parse(`${DAY}T01:00:00+09:00`) + index * 1000,
      ).toISOString(),
    }),
  );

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
  // An open menu hides the list from assistive technology.
  within(screen.getByRole("list", { name: "Transcripts", hidden: true }))
    .getAllByRole("listitem", { hidden: true })
    .map((item) => item.querySelector("p.prose-text")?.textContent);
const selectAll = () => screen.getByRole("checkbox", { name: "Select all" });
const checked = () =>
  within(screen.getByRole("list", { name: "Transcripts" }))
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
    const onLeave = vi.fn();
    const view = render(
      <TranscriptsView
        {...viewProps({ [DAY]: threeEntries })}
        onLeave={onLeave}
      />,
    );
    await openDayMenu(user);
    await user.click(screen.getByRole("menuitem", { name: /^Order/ }));
    fireEvent.click(
      await screen.findByRole("menuitemradio", { name: "Oldest first" }),
    );
    expect(shownTexts()[0]).toBe("morning notes");
    view.unmount();
    expect(onLeave).toHaveBeenLastCalledWith(
      expect.objectContaining({ day: null, order: "oldest" }),
    );
  });

  it("opens with the choices it is given", () => {
    render(
      <TranscriptsView
        {...viewProps({ "2026-05-09": [morning, noon] })}
        initialPlace={{ day: "2026-05-09", source: "dictation" }}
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

  it("leads back to today from another day or another week", async () => {
    const user = userEvent.setup();
    const props = viewProps({ [DAY]: [morning], "2026-05-06": [transcript()] });
    render(<TranscriptsView {...props} />);
    const today = () => screen.queryByRole("button", { name: "Today" });
    const thisDay = () =>
      screen.getByRole("button", { name: `Go to ${DAY} transcripts` });
    expect(today()).toBeNull();

    await user.click(screen.getByRole("button", { name: "Previous week" }));
    expect(screen.getByText("morning notes")).toBeTruthy();
    await user.click(today()!);
    expect(thisDay().getAttribute("aria-current")).toBe("page");
    expect(today()).toBeNull();

    await user.click(screen.getByRole("button", { name: "Previous week" }));
    await user.click(
      screen.getByRole("button", { name: "Go to 2026-05-06 transcripts" }),
    );
    expect(screen.queryByText("morning notes")).toBeNull();
    await user.click(today()!);
    expect(screen.getByText("morning notes")).toBeTruthy();
    expect(document.activeElement).toBe(pageBody());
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

describe("while sentences arrive", () => {
  const show = (count: number, props: Partial<TranscriptsViewProps> = {}) => {
    const all = lines(count + 200);
    const page = (shown: number) => (
      <TranscriptsView
        {...viewProps({ [DAY]: all.slice(0, shown) })}
        {...props}
      />
    );
    const view = render(page(count));
    return { arrive: (total: number) => view.rerender(page(total)) };
  };
  const top = (text: string) => row(text).getBoundingClientRect().top;
  const turn = (direction: string) =>
    fireEvent.click(
      screen.getByRole("button", { name: `${direction} Transcript page` }),
    );

  it("leaves the text being read where it is, also at the end of a full page", () => {
    installRowLayout();
    const { arrive } = show(120);
    scrollPageTo(1600);
    const [first, last] = [top("Line 80"), top("Line 71")];
    for (const total of [121, 122, 135]) {
      arrive(total);
      expect(top("Line 80")).toBe(first);
      expect(top("Line 71")).toBe(last);
    }
    expect(shownTexts()[0]).toBe("Line 135");

    // Back at the top the page has its own length again.
    scrollPageTo(0);
    arrive(136);
    expect(shownTexts()).toHaveLength(50);
  }, 20_000);

  it("holds the row under the pointer when one above it is taken away", () => {
    installRowLayout();
    const all = lines(60);
    const page = (entries: RecentTranscript[]) => (
      <TranscriptsView {...viewProps({ [DAY]: entries })} />
    );
    const { rerender } = render(page(all));
    scrollPageTo(800);
    fireEvent.pointerOver(screen.getByText("Line 35"));
    const before = top("Line 35");
    rerender(page(all.filter(({ text }) => text !== "Line 38")));
    expect(top("Line 35")).toBe(before);
  });

  it("always begins with the newest one, however long someone reads", () => {
    installRowLayout();
    const { arrive } = show(120);
    scrollPageTo(1600);
    const before = top("Line 80");
    for (let total = 140; total <= 300; total += 20) arrive(total);
    expect(top("Line 80")).toBe(before);
    expect(shownTexts()[0]).toBe("Line 300");
    // Rows below the reader are given back.
    expect(shownTexts().at(-1)).toBe("Line 56");
    scrollPageTo(0);
    arrive(301);
    expect(shownTexts()[0]).toBe("Line 301");
    expect(shownTexts()).toHaveLength(50);
  }, 20_000);

  it("keeps the other rows of a grown page when its last one is taken away", () => {
    installRowLayout();
    const all = lines(140);
    const page = (entries: RecentTranscript[]) => (
      <TranscriptsView {...viewProps({ [DAY]: entries })} />
    );
    const { rerender } = render(page(all.slice(0, 120)));
    scrollPageTo(1600);
    rerender(page(all));
    expect(shownTexts().at(-1)).toBe("Line 71");
    const before = top("Line 75");
    rerender(page(all.filter(({ text }) => text !== "Line 71")));
    expect(top("Line 75")).toBe(before);
    expect(shownTexts().slice(-2)).toEqual(["Line 72", "Line 70"]);
  }, 20_000);

  it("shows them at the top, but not under an open menu", async () => {
    installRowLayout();
    installFocusVisible(false);
    const user = userEvent.setup();
    const { arrive } = show(20);
    arrive(21);
    expect(shownTexts()[0]).toBe("Line 21");
    expect(pageBody().scrollTop).toBe(0);

    fireEvent.contextMenu(screen.getByText("Line 15"));
    arrive(22);
    expect(shownTexts()[0]).toBe("Line 21");
    await user.keyboard("{Escape}");
    expect(shownTexts()[0]).toBe("Line 22");

    const menu = within(row("Line 15")).getByRole("button", { name: /^More/ });
    await user.click(menu);
    // user-event leaves this out when the pointer goes to the menu.
    fireEvent.pointerLeave(pageBody());
    arrive(23);
    expect(shownTexts()[0]).toBe("Line 22");
    await user.click(screen.getByRole("menuitem", { name: "Move to Trash…" }));
    arrive(24);
    expect(shownTexts()[0]).toBe("Line 22");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(shownTexts()[0]).toBe("Line 24");
    expect(pageBody().scrollTop).toBe(0);

    // Too many arrived to keep the row on screen from the top.
    const before = top("Line 15");
    fireEvent.contextMenu(screen.getByText("Line 15"));
    arrive(60);
    await user.keyboard("{Escape}");
    expect(top("Line 15")).toBe(before);
  }, 20_000);

  describe("at the top", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());
    const copy = (text: string) =>
      within(row(text)).getByRole("button", { name: /^Copy/ });
    const waits = () => act(() => void vi.advanceTimersByTime(1000));

    it("holds the rows while the pointer is on a control of one", () => {
      installRowLayout();
      const { arrive } = show(20);
      const before = top("Line 15");
      fireEvent.pointerOver(copy("Line 15"));
      arrive(21);
      waits();
      arrive(23);
      expect(top("Line 15")).toBe(before);
      expect(shownTexts()[0]).toBe("Line 23");

      // From one button to the next the pointer crosses the row.
      fireEvent.pointerOver(row("Line 15"));
      act(() => void vi.advanceTimersByTime(100));
      fireEvent.pointerOver(copy("Line 15"));
      waits();
      expect(top("Line 15")).toBe(before);

      fireEvent.pointerOver(screen.getByText("Line 15"));
      waits();
      expect(pageBody().scrollTop).toBe(0);
      arrive(24);
      expect(pageBody().scrollTop).toBe(0);
    });

    it("holds them while the keyboard is on a control of one", () => {
      installRowLayout();
      installFocusVisible(true);
      const { arrive } = show(20);
      const before = top("Line 15");
      act(() => copy("Line 15").focus());
      arrive(21);
      waits();
      expect(top("Line 15")).toBe(before);
      act(() => copy("Line 15").blur());
      waits();
      expect(pageBody().scrollTop).toBe(0);
    });

    it("stays where the reader scrolls to meanwhile", () => {
      installRowLayout();
      const { arrive } = show(20);
      fireEvent.pointerOver(copy("Line 15"));
      arrive(21);
      scrollPageTo(120);
      fireEvent.pointerOver(screen.getByText("Line 15"));
      waits();
      expect(pageBody().scrollTop).toBe(120);
      const before = top("Line 15");
      arrive(22);
      expect(top("Line 15")).toBe(before);
    });

    it("opens at the top again after it was left while held", () => {
      installRowLayout();
      const onLeave = vi.fn();
      const { arrive } = show(20, { onLeave });
      fireEvent.pointerOver(copy("Line 15"));
      arrive(21);
      cleanup();
      const [{ place }] = onLeave.mock.lastCall!;
      show(22, { initialPlace: { place } });
      expect(pageBody().scrollTop).toBe(0);
    });
  });

  it("turns pages without skipping or repeating a row", () => {
    const { arrive } = show(120, {
      hiddenByDay: new Map([[DAY, [transcript()]]]),
    });
    turn("Next");
    expect(shownTexts()[0]).toBe("Line 70");
    arrive(123);
    expect(shownTexts()[0]).toBe("Line 70");
    expect(shownTexts()).toHaveLength(50);
    expect(screen.getByText("54–103 of 123")).toBeTruthy();
    expect(screen.getByText("Page 2 of 3")).toBeTruthy();
    turn("Next");
    expect(shownTexts()[0]).toBe("Line 20");
    expect(screen.getByText("Page 3 of 3")).toBeTruthy();
    turn("Previous");
    expect(shownTexts()[0]).toBe("Line 70");
    turn("Previous");
    expect(shownTexts().at(-1)).toBe("Line 71");
    expect(shownTexts()[0]).toBe("Line 123");

    // Another list and back is a new start.
    turn("Next");
    fireEvent.click(screen.getByRole("button", { name: /^Hidden/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Hidden/ }));
    expect(shownTexts()[0]).toBe("Line 123");
  });

  it("keeps selected rows that moved to the next page", () => {
    const onSetHidden = vi.fn().mockResolvedValue(true);
    const { arrive } = show(60, { onSetHidden });
    const box = (text: string) => within(row(text)).getByRole("checkbox");
    fireEvent.click(box("Line 11"));
    fireEvent.click(box("Line 30"));
    arrive(62);
    expect(screen.queryByText("Line 11")).toBeNull();
    expect(screen.getByText("2 selected")).toBeTruthy();

    // Everything between, although the first row pressed is off the page.
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    fireEvent.click(box("Line 13"));
    arrive(64);
    fireEvent.pointerDown(row("Line 16").querySelector("time")!, {
      button: 0,
      shiftKey: true,
    });
    expect(screen.getByText("4 selected")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByText("64 selected")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Select all" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Hide selected" }));
    expect(onSetHidden.mock.calls[0][0]).toHaveLength(64);
  });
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
  it("leaves full screen and the cursor keys of macOS alone", () => {
    render(<TranscriptsView {...viewProps({ [DAY]: threeEntries })} />);
    for (const init of [
      usesMetaModifier()
        ? { ctrlKey: true, code: "KeyF" }
        : { metaKey: true, code: "KeyF" },
      { ctrlKey: true, metaKey: true, code: "KeyF" },
      usesMetaModifier()
        ? { ctrlKey: true, code: "KeyA" }
        : { metaKey: true, code: "KeyA" },
    ]) {
      expect(fireEvent.keyDown(document.body, init)).toBe(true);
    }
    expect(document.activeElement).toBe(pageBody());
    expect(checked()).toEqual([false, false, false]);
  });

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
    await user.keyboard(primaryModifierKeyboard("f"));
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

describe("from a found sentence to its row", () => {
  const field = () => screen.getByRole("textbox", { name: "Find in this day" });
  const matchedRow = () =>
    document.querySelector("mark[data-current='true']")?.closest("li");
  const focusedLabel = () => document.activeElement?.getAttribute("aria-label");
  const find = {
    query: "notes",
    path: morning.transcript_path,
    start: morning.text.indexOf("notes"),
  };

  it("gives the keyboard to the row that a search opened", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <TranscriptsView {...viewProps({})} initialFind={find} />,
    );
    rerender(
      <TranscriptsView
        {...viewProps({ [DAY]: threeEntries })}
        initialFind={find}
      />,
    );
    expect(document.activeElement).toBe(checkbox("09:00").closest("li"));
    const stops = [];
    for (let index = 0; index < 3; index += 1) {
      await user.tab();
      stops.push(focusedLabel());
    }
    expect(stops).toEqual([
      `Select transcript ${DAY} 09:00:00`,
      "Play recording from 09:00",
      "Copy text from 09:00",
    ]);
  });

  it("does not take the keyboard from someone who types already", () => {
    const { rerender } = render(
      <TranscriptsView {...viewProps({})} initialFind={find} />,
    );
    field().focus();
    rerender(
      <TranscriptsView
        {...viewProps({ [DAY]: threeEntries })}
        initialFind={find}
      />,
    );
    expect(document.activeElement).toBe(field());
  });

  it("leaves the find field for the match with Escape, and clears it with the next", async () => {
    const user = userEvent.setup();
    render(<TranscriptsView {...viewProps({ [DAY]: threeEntries })} />);
    await user.type(field(), "notes{Enter}");
    expect(screen.getByText("2 of 3")).toBeTruthy();
    expect(document.activeElement).toBe(field());
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(checkbox("12:00").closest("li"));
    expect(matchedRow()).toBe(document.activeElement);
    await user.keyboard("{Escape}");
    expect((field() as HTMLInputElement).value).toBe("");
    expect(document.activeElement).toBe(checkbox("12:00").closest("li"));
  });

  it("turns back to the page of the match", async () => {
    const user = userEvent.setup();
    render(<TranscriptsView {...viewProps({ [DAY]: lines(51) })} />);
    await user.type(field(), "line 51");
    await user.click(
      screen.getByRole("button", { name: "Next Transcript page" }),
    );
    field().focus();
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(matchedRow());
  });

  it("goes on from the rows in view when nothing was typed", async () => {
    const user = userEvent.setup();
    render(<TranscriptsView {...viewProps({ [DAY]: threeEntries })} />);
    field().focus();
    await user.keyboard("{Escape}");
    await user.tab();
    expect(focusedLabel()).toBe(`Select transcript ${DAY} 18:00:00`);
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
        initialPlace={{ source: "dictation" }}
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

  it("selects a row by a click on its text, but not while words are selected", async () => {
    const user = userEvent.setup();
    render(<TranscriptsView {...viewProps({ [DAY]: threeEntries })} />);
    const select = (text: string) =>
      window.getSelection()?.selectAllChildren(screen.getByText(text));

    await user.click(screen.getByText("evening notes"));
    expect(checked()).toEqual([true, false, false]);
    await user.keyboard("{Shift>}");
    await user.click(screen.getByText("morning notes"));
    await user.keyboard("{/Shift}");
    expect(checked()).toEqual([true, true, true]);
    await user.click(screen.getByText("noon notes"));
    expect(checked()).toEqual([true, false, true]);

    // A double click takes a word and leaves the row as it was.
    await user.dblClick(screen.getByText("noon notes"));
    expect(checked()).toEqual([true, false, true]);

    // The end of a drag over words, and the click that lets go of them.
    window.getSelection()?.removeAllRanges();
    fireEvent.pointerDown(screen.getByText("noon notes"));
    select("noon notes");
    fireEvent.click(screen.getByText("noon notes"), { detail: 1 });
    fireEvent.pointerDown(screen.getByText("noon notes"));
    window.getSelection()?.removeAllRanges();
    fireEvent.click(screen.getByText("noon notes"), { detail: 1 });
    expect(checked()).toEqual([true, false, true]);

    // Buttons keep their own job.
    await user.click(screen.getByRole("button", { name: "Copy text from 12:00" }));
    expect(checked()).toEqual([true, false, true]);
  });

  it("leaves the row alone when a press on its margin or a button ends on the text", () => {
    render(<TranscriptsView {...viewProps({ [DAY]: threeEntries })} />);
    // The browser sends such a click to the row, which holds both.
    const slideOntoText = (from: Element) => {
      fireEvent.pointerDown(from, { button: 0 });
      fireEvent.pointerUp(window);
      fireEvent.click(row("noon notes"), { detail: 1 });
    };
    slideOntoText(row("noon notes").querySelector("time") as HTMLElement);
    expect(checked()).toEqual([false, true, false]);
    slideOntoText(screen.getByRole("button", { name: "Copy text from 12:00" }));
    expect(checked()).toEqual([false, true, false]);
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
    await user.keyboard(primaryModifierKeyboard("a"));
    expect(checked()).toEqual([true, true, true]);
  });

  it("selects and clears the whole day from the fixed header, also on other pages", async () => {
    const user = userEvent.setup();
    render(<TranscriptsView {...viewProps({ [DAY]: lines(53) })} />);
    expect(selectAll().closest('[data-slot="page-body"]')).toBeNull();
    expect(selectAll().getAttribute("aria-checked")).toBe("false");
    await user.click(screen.getByText("Line 53"));
    expect(selectAll().getAttribute("aria-checked")).toBe("mixed");
    await user.click(selectAll());
    expect(screen.getByText("53 selected")).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Next Transcript page" }),
    );
    expect(checked()).toEqual([true, true, true]);
    await user.click(screen.getByText("Line 1"));
    expect(screen.getByText("52 selected")).toBeTruthy();
    await user.click(selectAll());
    await user.click(selectAll());
    expect(checked()).toEqual([false, false, false]);
    expect(screen.queryByRole("toolbar")).toBeNull();
  }, 20_000);

  it("clears the selection when another list is shown", async () => {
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
    await user.keyboard(primaryModifierKeyboard("c"));
    expect(writeText).not.toHaveBeenCalled();
    await user.click(checkbox("09:00"));
    await user.click(checkbox("12:00"));
    await user.keyboard(primaryModifierKeyboard("c"));
    expect(writeText).toHaveBeenCalledWith(
      `${DAY} 12:00:00 [Dict] - noon notes\n${DAY} 09:00:00 [Mic] - morning notes`,
    );
    expect(await screen.findByText("Copied")).toBeTruthy();
    expect(screen.getByText("2 selected")).toBeTruthy();

    writeText.mockClear();
    screen.getByRole("textbox", { name: "Find in this day" }).focus();
    await user.keyboard(primaryModifierKeyboard("c"));
    expect(writeText).not.toHaveBeenCalled();
  });

  it("offers a merge once two recordings can be merged", async () => {
    const user = userEvent.setup();
    const props = viewProps({ [DAY]: threeEntries });
    render(<TranscriptsView {...props} />);
    const openMenu = () =>
      user.click(
        screen.getByRole("button", { name: "More actions for the selection" }),
      );
    await user.click(checkbox("18:00"));
    await openMenu();
    expect(screen.queryByRole("menuitem", { name: /^Merge audio/ })).toBeNull();
    await user.keyboard("{Escape}");
    await user.click(checkbox("09:00"));
    await openMenu();
    await user.click(
      screen.getByRole("menuitem", { name: "Merge audio of 2 recordings" }),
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
    await user.click(screen.getByRole("menuitem", { name: showInFileManagerLabel() }));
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

  it("hands the selected word to the dialog that corrects it", async () => {
    const user = userEvent.setup();
    const correct = vi.fn();
    render(
      <CorrectWordContext value={correct}>
        <TranscriptsView {...viewProps({ [DAY]: threeEntries })} />
      </CorrectWordContext>,
    );
    const select = (text: string, start: number, end: number) =>
      window
        .getSelection()!
        .setBaseAndExtent(
          screen.getByText(text).firstChild!,
          start,
          screen.getByText(text).firstChild!,
          end,
        );
    const choose = async () => {
      const [item] = screen.getAllByRole("menuitem", {
        name: "Correct a word…",
      });
      await user.click(item);
      return correct.mock.lastCall;
    };
    const more = (clock: string) =>
      fireEvent.pointerDown(
        screen.getByRole("button", { name: `More actions for ${clock}` }),
        { button: 0, pointerType: "mouse" },
      );

    select("noon notes", 0, 5);
    more("12:00");
    expect(await choose()).toEqual(["noon"]);

    // A word of another row is not what this menu is about.
    select("noon notes", 0, 5);
    more("18:00");
    expect(await choose()).toEqual([""]);

    // A right click selects the word under the pointer by itself.
    fireEvent.pointerDown(screen.getByText("evening notes"), { button: 2 });
    select("evening notes", 8, 13);
    fireEvent.contextMenu(screen.getByText("evening notes"));
    expect(await choose()).toEqual(["notes"]);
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

  it("says why an export must wait", async () => {
    const user = userEvent.setup();
    render(
      <TranscriptsView
        {...viewProps({ [DAY]: threeEntries })}
        reportBlockers={{ summary: null, detailed_report: null }}
        exportRunning
        reloadingDay={DAY}
      />,
    );
    await openDayMenu(user);
    const reason = (name: RegExp) =>
      screen.getByRole("menuitem", { name }).textContent;
    expect(reason(/^Export day/)).toContain("Another export is running");
    expect(reason(/^Export all/)).toContain("Another export is running");
    expect(reason(/^Reload/)).toContain("Reloading now");
    expect(reason(/^Summarize/)).toBe("Summarize");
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
    expect(screen.getByText(/everything else WakeNote saved for/)).toBeTruthy();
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

  it("follows one of two separate microphones and names it", () => {
    const heard = (
      clock: string,
      text: string,
      microphone_slot: "primary" | "secondary",
      device_name: string,
    ) =>
      at(clock, text, {
        microphone_slot,
        source_label: `mic-${microphone_slot}-${device_name}`,
        device_name,
      });
    const meet = { source: "system", source_label: "meet" } as const;
    render(
      <TranscriptsView
        {...viewProps({
          [DAY]: [
            heard("09:00", "first, desk", "primary", "Desk"),
            heard("09:01", "first, lapel", "secondary", "Lapel"),
            at("09:02", "from the call", meet),
            heard("09:03", "second, desk", "primary", "Desk"),
            heard("09:04", "second, lapel", "secondary", "Lapel"),
          ],
        })}
        initialPlace={{ order: "oldest" }}
        autoPlayNext
      />,
    );
    expect(within(row("first, desk")).getByText("Desk")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Play recording from 09:01" }),
    );
    const plays = (text: string, title: string) => {
      expect(within(player()).getByText(text)).toBeTruthy();
      expect(within(player()).getByText(title)).toBeTruthy();
    };
    const end = () =>
      act(() => {
        fireEvent.ended(player().querySelector("audio") as HTMLAudioElement);
      });
    plays("first, lapel", "09:01 · Lapel");
    end();
    plays("from the call", "09:02 · Meet");
    end();
    plays("second, lapel", "09:04 · Lapel");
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

it("moves to the new day at midnight, but not under a reader", () => {
  const props = viewProps({ [DAY]: threeEntries });
  const tomorrow = new Date(props.today!.getTime() + 24 * 60 * 60_000);
  const reading = () => screen.queryByText("noon notes") !== null;
  for (const scrollTop of [120, 0]) {
    const view = render(<TranscriptsView {...props} />);
    document.querySelector('[data-slot="page-body"]')!.scrollTop = scrollTop;
    view.rerender(<TranscriptsView {...props} today={tomorrow} />);
    expect(reading(), `scrolled by ${scrollTop}`).toBe(scrollTop > 0);
    view.unmount();
  }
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
