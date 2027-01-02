// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/components/ui/sonner";
import { defaultSettings } from "@/lib/app-state";
import { showInFileManagerLabel } from "@/lib/primary-modifier";
import type { AppSettings } from "@/lib/types";
import { installSettingsDom } from "@/test-fixtures/settings-harness";
import { StorageSettings } from "./StorageSettings";
import type { SettingsActions } from "./types";
import { useSaveFolderNotice } from "./use-save-folder-notice";

installSettingsDom();
afterEach(() => void toast.dismiss());

function renderStorage(patch: Partial<AppSettings> = {}) {
  const onPatch = vi.fn();
  const actions = { onPatch } as unknown as SettingsActions;
  render(
    <StorageSettings
      settings={{ ...defaultSettings(), save_root: "/Archive", ...patch }}
      actions={actions}
    />,
  );
  return onPatch;
}

describe("StorageSettings", () => {
  it("turns diagnostic logs on and names today's log file", async () => {
    const onPatch = renderStorage();

    expect(
      screen.getByText(/^\/Archive\/logs\/\d{4}\/\d{2}\/\d{6}\.log$/),
    ).toBeTruthy();
    await userEvent
      .setup()
      .click(screen.getByRole("switch", { name: "Diagnostic logs" }));

    expect(onPatch).toHaveBeenCalledWith({ diagnostic_logging_enabled: true });
  });

  it("saves the folder once on blur or Enter, never per keystroke, and Escape reverts", async () => {
    const user = userEvent.setup();
    const onPatch = renderStorage();
    const input = screen.getByLabelText("Save folder") as HTMLInputElement;

    await user.clear(input);
    await user.type(input, "/Volumes/Notes");
    expect(onPatch).not.toHaveBeenCalled();
    await user.type(input, "{Enter}");
    expect(onPatch).toHaveBeenCalledExactlyOnceWith({
      save_root: "/Volumes/Notes",
    });

    onPatch.mockClear();
    await user.type(input, "/draft{Escape}");
    expect(onPatch).not.toHaveBeenCalled();
    expect(input.value).toBe("/Archive");

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "/Elsewhere" } });
    fireEvent.blur(input);
    expect(onPatch).toHaveBeenCalledExactlyOnceWith({
      save_root: "/Elsewhere",
    });
  });

  it("offers to stop keeping audio files, off by default", async () => {
    const onPatch = renderStorage();
    const toggle = screen.getByRole("switch", {
      name: "Don't keep audio files",
    });

    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await userEvent.setup().click(toggle);

    expect(onPatch).toHaveBeenCalledWith({ discard_transcript_audio: true });
  });

  it("asks to keep the picked folder until it is confirmed", async () => {
    const onPatch = renderStorage();
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Use this folder" }));
    expect(onPatch).toHaveBeenCalledWith({ save_root: "/Archive" });

    cleanup();
    renderStorage({ save_root_confirmed: true });
    expect(
      screen.queryByRole("button", { name: "Use this folder" }),
    ).toBeNull();
  });

  it("asks for a folder when none is set", () => {
    renderStorage({ save_root: "" });
    expect(screen.getByText(/Choose a folder first/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: showInFileManagerLabel() })).toBeNull();
  });

  it("shows the size of an hour for the chosen quality", async () => {
    const onPatch = renderStorage();
    expect(screen.getByText(/About 43 MB for an hour/)).toBeTruthy();
    await userEvent
      .setup()
      .click(screen.getByRole("radio", { name: "128 kbps" }));
    expect(onPatch).toHaveBeenCalledWith({ audio_bitrate_kbps: 128 });

    cleanup();
    renderStorage({ audio_format: "wav" });
    expect(
      screen.getByText("WAV files are not compressed, so this has no effect."),
    ).toBeTruthy();
  });
});

describe("changing the save folder", () => {
  /** Keeps the settings the way the app does; `choose` is the folder window. */
  function renderFolder(
    initial: Partial<AppSettings>,
    choose: () => string | null = () => null,
  ) {
    let change!: (save_root: string) => void;
    function Page() {
      const [settings, setSettings] = useState<AppSettings>({
        ...defaultSettings(),
        save_root: "~/Notes",
        save_root_confirmed: true,
        ...initial,
      });
      change = (save_root) =>
        setSettings((current) => ({
          ...current,
          save_root,
          save_root_confirmed: save_root !== "",
        }));
      const actions = {
        onPatch: (patch: Partial<AppSettings>) => change(patch.save_root!),
        onChooseSaveRoot: () => {
          const chosen = choose();
          if (chosen !== null) change(chosen);
        },
      } as unknown as SettingsActions;
      useSaveFolderNotice(settings, actions.onPatch);
      return (
        <>
          <StorageSettings settings={settings} actions={actions} />
          <Toaster />
        </>
      );
    }
    render(<Page />);
    return {
      user: userEvent.setup(),
      input: screen.getByLabelText("Save folder") as HTMLInputElement,
      change: (save_root: string) => act(() => change(save_root)),
    };
  }
  const notice = () => screen.queryByText(/Earlier recordings stay in/);

  it("says before the change what the folder decides", () => {
    renderFolder({});
    expect(
      screen.getByText(
        "WakeNote saves here and shows only what is in this folder. Files already saved are not moved.",
      ),
    ).toBeTruthy();
  });

  it.each(["typed", "chosen"])(
    "names where earlier recordings stay after a %s path, and undoes it",
    async (route) => {
      const { user, input } = renderFolder({}, () => "/Volumes/Archive");
      if (route === "typed") {
        await user.clear(input);
        await user.type(input, "/Volumes/Archive{Enter}");
      } else {
        await user.click(screen.getByRole("button", { name: "Change…" }));
      }
      expect(input.value).toBe("/Volumes/Archive");
      expect(
        await screen.findByText("Earlier recordings stay in ~/Notes."),
      ).toBeTruthy();

      await user.click(screen.getByRole("button", { name: "Undo" }));
      expect(input.value).toBe("~/Notes");
      await waitFor(() => expect(notice()).toBeNull());
    },
  );

  it.each(["/Users/Shared/Notes", "/Volumes/Archive"])(
    "still names the last folder after the field was emptied for %s",
    async (next) => {
      const { user, input } = renderFolder({}, () => next);
      await user.clear(input);
      await user.click(screen.getByRole("button", { name: "Change…" }));
      expect(input.value).toBe(next);
      expect(
        await screen.findByText("Earlier recordings stay in ~/Notes."),
      ).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Undo" }));
      expect(input.value).toBe("~/Notes");
      await waitFor(() => expect(notice()).toBeNull());
    },
  );

  it("takes the notice back when the change could not be saved", async () => {
    const { change } = renderFolder({});
    change("/Volumes/Gone");
    expect(await screen.findByText(/stay in ~\/Notes/)).toBeTruthy();
    change("~/Notes");
    await waitFor(() => expect(notice()).toBeNull());
  });

  it.each([
    ["the folder WakeNote picked", { save_root_confirmed: false }, "/Other"],
    ["no folder", { save_root: "" }, "/Other"],
    ["the same folder", {}, "~/Notes/"],
    ["the same folder, spelled out", {}, "/Users/me/Notes"],
    ["a closed folder window", {}, null],
  ] as const)("says nothing after %s", async (_, initial, chosen) => {
    const { user } = renderFolder(initial, () => chosen);
    await user.click(screen.getByRole("button", { name: "Change…" }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(notice()).toBeNull();
  });

  it("says nothing when the picked folder is kept", async () => {
    const { user } = renderFolder({ save_root_confirmed: false });
    await user.click(screen.getByRole("button", { name: "Use this folder" }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(notice()).toBeNull();
  });
});
