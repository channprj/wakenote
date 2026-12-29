// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import {
  installSettingsDom,
  makeActions,
  SettingsHarness as SettingsPage,
} from "@/test-fixtures/settings-harness";

installSettingsDom();

describe("Subtitles settings", () => {
  it("does not preview subtitle settings when saving fails", async () => {
    const actions = makeActions();
    actions.onSavePatch = vi
      .fn()
      .mockRejectedValue(new Error("Settings disk full"));
    render(
      <SettingsPage
        section="subtitles"
        onSectionChange={() => {}}
        snapshot={mockSnapshot()}
        actions={actions}
      />,
    );
    fireEvent.keyDown(
      screen.getByRole("slider", { name: "Subtitle font size" }),
      { key: "Home" },
    );
    expect(await screen.findByText("Settings disk full")).toBeTruthy();
    expect(actions.onPreviewSubtitle).not.toHaveBeenCalled();
  });

  it("configures subtitle translation without changing source recognition", async () => {
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.transcription_translation_language = "ko";
    render(
      <SettingsPage
        section="subtitles"
        snapshot={snapshot}
        actions={actions}
        onSectionChange={() => {}}
      />,
    );
    await userEvent.click(
      screen.getByRole("switch", { name: "Translate subtitles" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({
      subtitle_translation_enabled: true,
    });
    await userEvent.click(
      screen.getByRole("combobox", { name: "Subtitles translation language" }),
    );
    await userEvent.click(screen.getByRole("option", { name: "Japanese" }));
    expect(actions.onPatch).toHaveBeenCalledWith({
      subtitle_translation_language: "ja",
    });
  });

  it("only emits solid caption colors and both opacity boundaries", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();

    const view = render(
      <SettingsPage
        section="subtitles"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    await user.click(
      screen.getByRole("combobox", { name: "Subtitle background" }),
    );
    await user.click(await screen.findByRole("option", { name: "White" }));
    expect(actions.onPatch).toHaveBeenCalledWith({
      floating_overlay_background_color: "#ffffff",
      floating_overlay_text_color: "#000000",
    });

    snapshot.settings.floating_overlay_background_color = "#ffffff";
    view.rerender(
      <SettingsPage
        section="subtitles"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );
    await user.click(
      screen.getByRole("combobox", { name: "Subtitle background" }),
    );
    await user.click(await screen.findByRole("option", { name: "Black" }));
    expect(actions.onPatch).toHaveBeenCalledWith({
      floating_overlay_background_color: "#000000",
      floating_overlay_text_color: "#ffffff",
    });

    const opacity = screen.getByRole("slider", {
      name: "Subtitle background opacity",
    });
    fireEvent.keyDown(opacity, { key: "Home" });
    expect(actions.onPatch).toHaveBeenCalledWith({
      floating_overlay_background_opacity: 0,
    });
    fireEvent.keyDown(opacity, { key: "End" });
    expect(actions.onPatch).toHaveBeenCalledWith({
      floating_overlay_background_opacity: 100,
    });
    await waitFor(() =>
      expect(actions.onPreviewSubtitle).toHaveBeenCalledWith({
        floating_overlay_background_opacity: 100,
      }),
    );
  });

  it("configures all subtitle positions, 10px type, duration, animation, and live preview", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.show_floating_overlay = true;

    render(
      <SettingsPage
        section="subtitles"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    const fontSize = screen.getByRole("slider", {
      name: "Subtitle font size",
    });
    fireEvent.keyDown(fontSize, { key: "Home" });
    expect(actions.onPatch).toHaveBeenCalledWith({
      floating_overlay_font_size_px: 10,
    });
    await waitFor(() =>
      expect(actions.onPreviewSubtitle).toHaveBeenCalledWith({
        floating_overlay_font_size_px: 10,
      }),
    );

    await user.click(
      screen.getByRole("combobox", { name: "Subtitle position" }),
    );
    for (const option of [
      "Top left",
      "Top center",
      "Top right",
      "Bottom left",
      "Bottom center",
      "Bottom right",
    ]) {
      expect(await screen.findByRole("option", { name: option })).toBeTruthy();
    }
    await user.click(screen.getByRole("option", { name: "Bottom right" }));
    await waitFor(() =>
      expect(actions.onPreviewSubtitle).toHaveBeenCalledWith({
        floating_overlay_position: "bottom_right",
      }),
    );

    const duration = screen.getByRole("slider", {
      name: "Minimum subtitle duration",
    });
    expect(
      screen.getByText(
        "Short subtitles use this duration. Longer subtitles stay visible for their estimated reading time, up to 30 seconds.",
      ),
    ).toBeTruthy();
    fireEvent.keyDown(duration, { key: "Home" });
    expect(actions.onPatch).toHaveBeenCalledWith({
      subtitle_duration_seconds: 1,
    });
    fireEvent.keyDown(duration, { key: "End" });
    expect(actions.onPatch).toHaveBeenCalledWith({
      subtitle_duration_seconds: 10,
    });
    await waitFor(() =>
      expect(actions.onPreviewSubtitle).toHaveBeenCalledWith({
        subtitle_duration_seconds: 10,
      }),
    );

    await user.click(
      screen.getByRole("combobox", { name: "Subtitle animation" }),
    );
    await user.click(screen.getByRole("option", { name: "Dissolve" }));
    await waitFor(() =>
      expect(actions.onPreviewSubtitle).toHaveBeenCalledWith({
        subtitle_animation: "dissolve",
      }),
    );
  });

  it("selects Live transcription, Dictation, or Both as subtitle sources", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.show_floating_overlay = true;

    render(
      <SettingsPage
        section="subtitles"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    await user.click(screen.getByRole("combobox", { name: "Subtitle source" }));
    for (const option of ["Live transcription", "Dictation", "Both"]) {
      expect(await screen.findByRole("option", { name: option })).toBeTruthy();
    }
    await user.click(screen.getByRole("option", { name: "Dictation" }));

    expect(actions.onPatch).toHaveBeenCalledWith({
      subtitle_source_mode: "dictation",
    });
  });

  it("edits subtitle layout and border values as labelled pixel inputs", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();

    render(
      <SettingsPage
        section="subtitles"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    for (const name of [
      "Subtitle horizontal padding",
      "Subtitle vertical padding",
      "Subtitle border width",
      "Subtitle corner radius",
      "Subtitle maximum width",
      "Subtitle minimum height",
      "Subtitle maximum height",
    ]) {
      expect(screen.getByRole("spinbutton", { name })).toBeTruthy();
    }
    expect(
      screen.queryByRole("spinbutton", { name: "Subtitle minimum width" }),
    ).toBeNull();

    const horizontalPadding = screen.getByRole("spinbutton", {
      name: "Subtitle horizontal padding",
    });
    await user.clear(horizontalPadding);
    await user.type(horizontalPadding, "32");
    await user.tab();
    expect(actions.onPatch).toHaveBeenCalledWith({
      subtitle_padding_horizontal_px: 32,
    });
    await waitFor(() =>
      expect(actions.onPreviewSubtitle).toHaveBeenCalledWith({
        subtitle_padding_horizontal_px: 32,
      }),
    );

    fireEvent.change(screen.getByLabelText("Subtitle border color"), {
      target: { value: "#12abef" },
    });
    expect(actions.onPatch).toHaveBeenCalledWith({
      subtitle_border_color: "#12abef",
    });
    await waitFor(() =>
      expect(actions.onPreviewSubtitle).toHaveBeenCalledWith({
        subtitle_border_color: "#12abef",
      }),
    );
  });

  it("disables the subtitle source and position when subtitles are hidden", () => {
    const snapshot = mockSnapshot();
    snapshot.settings.show_floating_overlay = false;

    render(
      <SettingsPage
        section="subtitles"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={makeActions()}
      />,
    );

    const position = screen.getByRole("combobox", {
      name: "Subtitle position",
    });
    const source = screen.getByRole("combobox", {
      name: "Subtitle source",
    });
    expect((position as HTMLButtonElement).disabled).toBe(true);
    expect((source as HTMLButtonElement).disabled).toBe(true);
  });
});
