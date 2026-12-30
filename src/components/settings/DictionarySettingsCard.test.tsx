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
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "@/lib/app-state";
import type { AppSettings, DictionaryFileStatus } from "@/lib/types";
import { DictionarySettingsCard } from "./DictionarySettingsCard";

globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as typeof ResizeObserver;
afterEach(cleanup);

const syncedStatus: DictionaryFileStatus = {
  path: "/Users/test/Library/Application Support/WakeNote/dictionary.txt",
  revision: "abc123",
  error: null,
  error_line: null,
  in_sync: true,
};

function dictionarySettings() {
  return {
    ...defaultSettings(),
    dictionary: [
      {
        id: "wake-note",
        term: "WakeNote",
        aliases: ["wake note", "wake-note"],
        enabled: true,
      },
      {
        id: "qwen",
        term: "Qwen3 ASR",
        aliases: ["qwen 3 asr", "큐원 ASR"],
        enabled: false,
      },
    ],
  };
}

describe("DictionarySettingsCard", () => {
  it("preserves the open dictionary draft after persistence fails", async () => {
    const user = userEvent.setup();
    const onPatch = vi
      .fn()
      .mockRejectedValueOnce(new Error("Cannot save dictionary"))
      .mockResolvedValueOnce(undefined);
    render(
      <DictionarySettingsCard
        settings={dictionarySettings()}
        status={syncedStatus}
        onPatch={onPatch}
        onOpenFile={vi.fn()}
        onReloadFile={vi.fn()}
      />,
    );
    await user.click(
      screen.getByRole("button", { name: "Add Dictionary entry" }),
    );
    await user.type(screen.getByLabelText("Correct spelling"), "Codex");
    await user.click(
      screen.getByRole("button", { name: "Save Dictionary entry" }),
    );
    expect(await screen.findByText("Cannot save dictionary")).toBeTruthy();
    expect(
      (screen.getByLabelText("Correct spelling") as HTMLInputElement).value,
    ).toBe("Codex");
    await user.click(
      screen.getByRole("button", { name: "Save Dictionary entry" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lists terms with their aliases and saves dialog edits as one patch", async () => {
    const user = userEvent.setup();
    const onPatch = vi.fn();
    render(
      <DictionarySettingsCard
        settings={dictionarySettings()}
        status={syncedStatus}
        onPatch={onPatch}
        onOpenFile={vi.fn()}
        onReloadFile={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Edit Dictionary entry WakeNote" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Edit Dictionary entry Qwen3 ASR" }),
    ).toBeTruthy();
    expect(screen.getByText("wake note, wake-note")).toBeTruthy();
    expect(screen.getByText("Off")).toBeTruthy();

    await user.click(
      screen.getByRole("button", { name: "Edit Dictionary entry WakeNote" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Edit Dictionary entry" }),
    ).toBeTruthy();
    expect(
      (screen.getByLabelText("Correct spelling") as HTMLInputElement).value,
    ).toBe("WakeNote");
    expect((screen.getByLabelText("Heard as") as HTMLInputElement).value).toBe(
      "wake note, wake-note",
    );

    fireEvent.change(screen.getByLabelText("Correct spelling"), {
      target: { value: "WakeNote Pro" },
    });
    fireEvent.change(screen.getByLabelText("Heard as"), {
      target: { value: "wake note pro, WakeNote Pro" },
    });
    await user.click(
      screen.getByRole("button", { name: "Save Dictionary entry" }),
    );

    expect(onPatch).toHaveBeenCalledWith({
      dictionary: [
        {
          id: "wake-note",
          term: "WakeNote Pro",
          aliases: ["wake note pro"],
          enabled: true,
        },
        dictionarySettings().dictionary[1],
      ],
    });
  });

  it("names the entry before deleting it, and adds a new one through an empty dialog", async () => {
    const user = userEvent.setup();
    const onPatch = vi.fn();
    render(
      <DictionarySettingsCard
        settings={dictionarySettings()}
        status={syncedStatus}
        onPatch={onPatch}
        onOpenFile={vi.fn()}
        onReloadFile={vi.fn()}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Delete Dictionary entry WakeNote" }),
    );
    expect(
      screen.getByRole("alertdialog", { name: "Delete “WakeNote”?" }),
    ).toBeTruthy();
    expect(onPatch).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Delete entry" }));
    expect(onPatch).toHaveBeenCalledWith({
      dictionary: [dictionarySettings().dictionary[1]],
    });

    await user.click(
      screen.getByRole("button", { name: "Add Dictionary entry" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Add Dictionary entry" }),
    ).toBeTruthy();
    expect(
      (screen.getByLabelText("Correct spelling") as HTMLInputElement).value,
    ).toBe("");
    fireEvent.change(screen.getByLabelText("Correct spelling"), {
      target: { value: "Codex" },
    });
    fireEvent.change(screen.getByLabelText("Heard as"), {
      target: { value: "code x, Codex, code x" },
    });
    await user.click(
      screen.getByRole("button", { name: "Save Dictionary entry" }),
    );

    expect(onPatch).toHaveBeenLastCalledWith({
      dictionary: [
        ...dictionarySettings().dictionary,
        {
          id: "dictionary-1",
          term: "Codex",
          aliases: ["code x"],
          enabled: true,
        },
      ],
    });
  });

  it("opens dictionary.txt, shows the exact example, and exposes line errors", async () => {
    const user = userEvent.setup();
    const onOpenFile = vi.fn();
    const onReloadFile = vi.fn();
    render(
      <DictionarySettingsCard
        settings={dictionarySettings()}
        status={{
          ...syncedStatus,
          error: "line 4: alias cannot be empty",
          error_line: 4,
          in_sync: false,
        }}
        onPatch={vi.fn()}
        onOpenFile={onOpenFile}
        onReloadFile={onReloadFile}
      />,
    );

    const example = screen.getByRole("region", {
      name: "Dictionary file format example",
    });
    expect(example.textContent).toContain("WakeNote = wake note, wake-note");
    expect(example.textContent).toContain("Qwen3 ASR = qwen 3 asr, 큐원 ASR");
    expect(screen.getByRole("alert").textContent).toContain("line 4");

    await user.click(
      screen.getByRole("button", { name: "Open dictionary.txt" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Reload dictionary.txt" }),
    );
    expect(onOpenFile).toHaveBeenCalledOnce();
    expect(onReloadFile).toHaveBeenCalledOnce();
  });

  it("adds what was heard to a term that is already listed", async () => {
    const user = userEvent.setup();
    const onPatch = vi.fn();
    const [wakeNote, qwen] = dictionarySettings().dictionary;
    render(
      <DictionarySettingsCard
        settings={dictionarySettings()}
        status={syncedStatus}
        onPatch={onPatch}
        onOpenFile={vi.fn()}
        onReloadFile={vi.fn()}
      />,
    );
    await user.click(
      screen.getByRole("button", { name: "Add Dictionary entry" }),
    );
    await user.type(
      screen.getByLabelText("Correct spelling"),
      "wakenote{Enter}",
    );
    expect(onPatch).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Heard as"), "week note{Enter}");
    expect(onPatch).toHaveBeenCalledExactlyOnceWith({
      dictionary: [
        { ...wakeNote, aliases: ["wake note", "wake-note", "week note"] },
        qwen,
      ],
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("refuses to rename an entry to a term that is already listed", async () => {
    const user = userEvent.setup();
    const onPatch = vi.fn();
    render(
      <DictionarySettingsCard
        settings={dictionarySettings()}
        status={syncedStatus}
        onPatch={onPatch}
        onOpenFile={vi.fn()}
        onReloadFile={vi.fn()}
      />,
    );
    await user.click(
      screen.getByRole("button", { name: "Edit Dictionary entry Qwen3 ASR" }),
    );
    const term = screen.getByLabelText("Correct spelling");
    await user.clear(term);
    await user.type(term, "wakenote{Enter}");
    expect(
      screen.getByText("This term is already in the Dictionary."),
    ).toBeTruthy();
    expect(onPatch).not.toHaveBeenCalled();
  });

  it("shows a long dictionary on request", async () => {
    const user = userEvent.setup();
    const settings = dictionarySettings();
    settings.dictionary = Array.from({ length: 9 }, (_, index) => ({
      id: `dictionary-${index}`,
      term: `Term ${index}`,
      aliases: [],
      enabled: true,
    }));
    render(
      <DictionarySettingsCard
        settings={settings}
        status={syncedStatus}
        onPatch={vi.fn()}
        onOpenFile={vi.fn()}
        onReloadFile={vi.fn()}
      />,
    );
    expect(screen.queryByText("Term 8")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Show all 9" }));
    expect(screen.getByText("Term 8")).toBeTruthy();
  });

  it("opens a long list and shows the entry just added at its end", async () => {
    const user = userEvent.setup();
    const reveal = vi.fn();
    HTMLElement.prototype.scrollIntoView = function () {
      reveal(this.textContent);
    };
    function Card() {
      const [settings, setSettings] = useState<AppSettings>(() => ({
        ...dictionarySettings(),
        dictionary: Array.from({ length: 8 }, (_, index) => ({
          id: `dictionary-${index}`,
          term: `Term ${index}`,
          aliases: [],
          enabled: true,
        })),
      }));
      return (
        <DictionarySettingsCard
          settings={settings}
          status={syncedStatus}
          onPatch={async (patch) => {
            await Promise.resolve();
            setSettings((current) => ({ ...current, ...patch }));
          }}
          onOpenFile={vi.fn()}
          onReloadFile={vi.fn()}
        />
      );
    }
    render(<Card />);
    await user.click(
      screen.getByRole("button", { name: "Add Dictionary entry" }),
    );
    await user.type(
      screen.getByLabelText("Correct spelling"),
      "Grafana{Enter}",
    );

    const rows = within(
      await screen.findByRole("list", { name: "Dictionary entries" }),
    );
    const added = (await rows.findByText("Grafana")).closest("li")!;
    expect(rows.getAllByRole("listitem").indexOf(added)).toBe(8);
    expect(reveal).toHaveBeenCalledExactlyOnceWith("Grafana");
    expect(added.dataset.flash).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("Grafana added");
    fireEvent.animationEnd(added);

    // Folding and opening the list again is not a new entry.
    await user.click(screen.getByRole("button", { name: "Show fewer" }));
    await user.click(screen.getByRole("button", { name: "Show all 9" }));
    expect(reveal).toHaveBeenCalledOnce();
  });

  describe("after deleting an entry", () => {
    function renderEntries(count: number, saves = true) {
      function Card() {
        const [settings, setSettings] = useState<AppSettings>(() => ({
          ...dictionarySettings(),
          dictionary: Array.from({ length: count }, (_, index) => ({
            id: `dictionary-${index + 1}`,
            term: `Term ${index + 1}`,
            aliases: [],
            enabled: true,
          })),
        }));
        return (
          <DictionarySettingsCard
            settings={settings}
            status={syncedStatus}
            onPatch={(patch) => {
              if (saves) setSettings((current) => ({ ...current, ...patch }));
            }}
            onOpenFile={vi.fn()}
            onReloadFile={vi.fn()}
          />
        );
      }
      render(<Card />);
      const user = userEvent.setup();
      return {
        user,
        remove: async (term: string) => {
          await user.click(
            screen.getByRole("button", {
              name: `Delete Dictionary entry ${term}`,
            }),
          );
          await user.click(
            screen.getByRole("button", { name: "Delete entry" }),
          );
        },
      };
    }
    const focused = (name: string) =>
      waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole("button", { name }),
        ),
      );

    it("focuses the row that took its place, without scrolling", async () => {
      const { user, remove } = renderEntries(9);
      await user.click(screen.getByRole("button", { name: "Show all 9" }));
      const focus = vi.spyOn(HTMLElement.prototype, "focus");
      await remove("Term 7");
      await focused("Edit Dictionary entry Term 8");
      expect(focus.mock.lastCall).toEqual([{ preventScroll: true }]);
      focus.mockRestore();

      await remove("Term 9");
      await focused("Edit Dictionary entry Term 8");
    });

    it("focuses the row a short list brings in", async () => {
      const { remove } = renderEntries(8);
      await remove("Term 6");
      await focused("Edit Dictionary entry Term 7");
    });

    it("skips the deleted row while it is still being saved", async () => {
      const { remove } = renderEntries(3, false);
      await remove("Term 2");
      await focused("Edit Dictionary entry Term 3");
    });

    it("offers a new entry when none is left", async () => {
      const { remove } = renderEntries(1);
      await remove("Term 1");
      await focused("Add Dictionary entry");
    });
  });

  it("forgets the entry just added once it is deleted", async () => {
    const user = userEvent.setup();
    const reveal = vi.fn();
    HTMLElement.prototype.scrollIntoView = reveal;
    let fromFile = () => {};
    function Card() {
      const [settings, setSettings] = useState<AppSettings>(() => ({
        ...dictionarySettings(),
        dictionary: [],
      }));
      const patch = (next: Partial<AppSettings>) =>
        setSettings((current) => ({ ...current, ...next }));
      // The file gives a new term the lowest free id.
      fromFile = () =>
        patch({
          dictionary: settings.dictionary.concat({
            id: added,
            term: "Loki",
            aliases: [],
            enabled: true,
          }),
        });
      return (
        <DictionarySettingsCard
          settings={settings}
          status={syncedStatus}
          onPatch={async (next) => {
            if (next.dictionary?.[0]) added = next.dictionary[0].id;
            patch(next);
          }}
          onOpenFile={vi.fn()}
          onReloadFile={vi.fn()}
        />
      );
    }
    let added = "";
    render(<Card />);
    await user.click(
      screen.getByRole("button", { name: "Add Dictionary entry" }),
    );
    await user.type(
      screen.getByLabelText("Correct spelling"),
      "Grafana{Enter}",
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Delete Dictionary entry Grafana",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Delete entry" }));
    expect(screen.getByRole("status").textContent).toBe("");
    act(() => fromFile());
    expect(await screen.findByText("Loki")).toBeTruthy();
    expect(reveal).toHaveBeenCalledOnce();
  });
});
