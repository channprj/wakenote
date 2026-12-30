// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppSettings, DictionaryEntry } from "@/lib/types";
import { CorrectWordDialog } from "./CorrectWord";
import { selectedWord, selectWordAt } from "./selected-word";

const { success } = vi.hoisted(() => ({ success: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success } }));

const onPatch = vi.fn<(patch: Partial<AppSettings>) => Promise<void>>();
const onClose = vi.fn();
beforeEach(() => onPatch.mockReset().mockResolvedValue(undefined));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const entry = (
  term: string,
  aliases: string[],
  enabled = true,
): DictionaryEntry => ({ id: term, term, aliases, enabled });
const wakeNote = entry("WakeNote", ["wake note"]);

function open(
  heard: string,
  dictionary: DictionaryEntry[] = [wakeNote],
  dictionary_enabled = true,
) {
  render(
    <CorrectWordDialog
      heard={heard}
      settings={{ dictionary, dictionary_enabled }}
      onPatch={onPatch}
      onClose={onClose}
    />,
  );
  return userEvent.setup();
}
const spelling = () => screen.getByLabelText("Correct spelling");
const heardAs = () => screen.getByLabelText<HTMLInputElement>("Heard as");
const save = () =>
  screen.getByRole<HTMLButtonElement>("button", {
    name: "Save Dictionary entry",
  });

describe("correcting a word", () => {
  it("asks only for the right spelling and says old text stays", async () => {
    const user = open("graf ana");
    expect(document.activeElement).toBe(spelling());
    expect(heardAs().value).toBe("graf ana");
    expect(screen.getByText(/from now on.*stays as it is/)).toBeTruthy();
    await user.keyboard("Grafana{Enter}");
    expect(onPatch).toHaveBeenCalledExactlyOnceWith({
      dictionary: [
        wakeNote,
        {
          id: "dictionary-1",
          term: "Grafana",
          aliases: ["graf ana"],
          enabled: true,
        },
      ],
    });
    expect(onClose).toHaveBeenCalledOnce();
    expect(success).toHaveBeenCalledWith("Grafana is in the Dictionary");
  });

  it("adds the heard form to a spelling that exists, and turns it on", async () => {
    const user = open("week note", [entry("WakeNote", ["wake note"], false)]);
    await user.keyboard("wakenote");
    expect(screen.getByText(/in the Dictionary but off/)).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(onPatch).toHaveBeenCalledWith({
      dictionary: [entry("WakeNote", ["wake note", "week note"])],
    });
  });

  it("takes the heard form from the entry that corrects it now", async () => {
    const user = open("Wake Note", [
      wakeNote,
      entry("Note", ["wake note"], false),
    ]);
    await user.keyboard("Weekly Note");
    expect(
      screen.getByText(
        "“wake note” becomes WakeNote now. Saving changes that.",
      ),
    ).toBeTruthy();
    await user.keyboard("{Enter}");
    const { dictionary } = onPatch.mock.calls[0][0];
    expect(dictionary?.map(({ aliases }) => aliases)).toEqual([
      [],
      ["wake note"],
      ["Wake Note"],
    ]);
  });

  it("says so when new text is corrected already", async () => {
    const user = open("wake note");
    await user.keyboard("WakeNote{Enter}");
    expect(
      screen.getByText("The Dictionary already corrects this to WakeNote."),
    ).toBeTruthy();
    expect(save().disabled).toBe(true);
    expect(onPatch).not.toHaveBeenCalled();
  });

  it("needs the wrong form too when no word was selected", async () => {
    const user = open("");
    await user.keyboard("Grafana{Enter}");
    expect(onPatch).not.toHaveBeenCalled();
    await user.type(heardAs(), "graf ana{Enter}");
    expect(onPatch).toHaveBeenCalledOnce();
  });

  it("warns about what the Dictionary cannot match", async () => {
    const user = open("grafana");
    await user.keyboard("Grafana");
    expect(screen.getByText(/Only capital letters differ/)).toBeTruthy();
    await user.clear(heardAs());
    await user.type(heardAs(), "그라파나는");
    expect(
      screen.getByText("If 는 at the end is not part of the word, leave it out."),
    ).toBeTruthy();
    // The name itself ends like this.
    await user.clear(heardAs());
    await user.type(heardAs(), "김지은");
    await user.clear(spelling());
    await user.type(spelling(), "김치은");
    expect(screen.queryByText(/at the end is not part/)).toBeNull();
  });

  it("tells a spelling that exists from one that only gets a heard form", async () => {
    const user = open("");
    const help = () => screen.getByText(/is already in the Dictionary/);
    await user.keyboard("WakeNote");
    expect(help().textContent).toBe("WakeNote is already in the Dictionary.");
    await user.type(heardAs(), "week note");
    expect(help().textContent).toMatch(/This adds what was heard\.$/);
    await user.clear(heardAs());
    await user.clear(spelling());
    await user.type(spelling(), "Wakenote");
    expect(help().textContent).toMatch(/To change its capitals, edit it in/);
    expect(save().disabled).toBe(true);
  });

  it("keeps what was typed when saving fails", async () => {
    onPatch.mockRejectedValueOnce(new Error("Cannot save"));
    const user = open("graf ana");
    await user.keyboard("Grafana{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("Cannot save");
    expect(onClose).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
    await user.click(save());
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("with the Dictionary off", () => {
  it("says so and turns it on with the correction", async () => {
    const user = open("graf ana", [wakeNote], false);
    expect(screen.getByText(/The Dictionary is off/)).toBeTruthy();
    await user.keyboard("Grafana{Enter}");
    expect(onPatch.mock.calls[0][0].dictionary_enabled).toBe(true);
    expect(onPatch.mock.calls[0][0].dictionary).toHaveLength(2);
  });

  it("can save without turning it on", async () => {
    const user = open("graf ana", [wakeNote], false);
    await user.keyboard("Grafana");
    await user.click(screen.getByRole("button", { name: "Save only" }));
    expect(onPatch.mock.calls[0][0]).not.toHaveProperty("dictionary_enabled");
  });

  it("can turn it on for a correction it already has", async () => {
    const user = open("wake note", [wakeNote], false);
    await user.keyboard("WakeNote{Enter}");
    expect(onPatch).toHaveBeenCalledWith({
      dictionary: [wakeNote],
      dictionary_enabled: true,
    });
  });
});

describe("the selected word", () => {
  const word = (text: string) => {
    render(<p>{text}</p>);
    const node = screen.getByRole("paragraph");
    window.getSelection()!.selectAllChildren(node);
    return selectedWord(node);
  };

  it.each([
    [" “graf ana,” ", "graf ana"],
    ["C++", "C++"],
    ["one, two", ""],
    ["a".repeat(61), ""],
  ])("reads %j as %j", (text, expected) => {
    expect(word(text)).toBe(expected);
  });

  it("is the one at a click beside it, not one far from the click", () => {
    render(<p>graf</p>);
    const node = screen.getByRole("paragraph");
    const caret = document.createRange();
    caret.setStart(node.firstChild!, 4);
    // jsdom has no layout, so the word is 40 px wide here.
    document.caretRangeFromPoint = () => caret;
    const selection = window.getSelection()!;
    selection.modify = (action) => {
      if (action === "extend") selection.selectAllChildren(node);
    };
    Range.prototype.getClientRects = () =>
      [new DOMRect(0, 0, 40, 20)] as unknown as DOMRectList;
    expect(selectWordAt(node, 44, 10)).toBe("graf");
    expect(selectWordAt(node, 200, 10)).toBe("");
  });
});
