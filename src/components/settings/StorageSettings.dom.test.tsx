// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "@/lib/app-state";
import type { AppSettings } from "@/lib/types";
import { StorageSettings } from "./StorageSettings";
import type { SettingsActions } from "./types";

afterEach(cleanup);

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
    expect(screen.queryByRole("button", { name: "Show in Finder" })).toBeNull();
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
