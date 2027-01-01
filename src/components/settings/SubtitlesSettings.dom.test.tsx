// @vitest-environment jsdom

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { settingId } from "@/components/settings/setting-id";
import { defaultSettings, mockSnapshot } from "@/lib/app-state";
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

  it("puts the style back to its defaults only after confirmation", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    const page = () => (
      <SettingsPage section="subtitles" snapshot={snapshot} actions={actions} />
    );
    const { rerender } = render(page());
    const reset = () =>
      screen.getByRole<HTMLButtonElement>("button", { name: "Reset" });
    expect(reset().disabled).toBe(true);

    snapshot.settings = {
      ...snapshot.settings,
      floating_overlay_font_size_px: 40,
      floating_overlay_position: "bottom_right",
      subtitle_max_width_px: 900,
    };
    rerender(page());
    await user.click(reset());
    expect(actions.onPatch).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Reset values" }));

    const defaults = defaultSettings();
    expect(actions.onPatch).toHaveBeenCalledExactlyOnceWith({
      floating_overlay_font_size_px: defaults.floating_overlay_font_size_px,
      subtitle_background_style: defaults.subtitle_background_style,
      floating_overlay_background_color:
        defaults.floating_overlay_background_color,
      floating_overlay_background_opacity:
        defaults.floating_overlay_background_opacity,
      floating_overlay_text_color: defaults.floating_overlay_text_color,
      subtitle_text_outline_width_px: defaults.subtitle_text_outline_width_px,
      subtitle_text_outline_color: defaults.subtitle_text_outline_color,
      subtitle_animation: defaults.subtitle_animation,
      subtitle_padding_horizontal_px: defaults.subtitle_padding_horizontal_px,
      subtitle_padding_vertical_px: defaults.subtitle_padding_vertical_px,
      subtitle_border_width_px: defaults.subtitle_border_width_px,
      subtitle_border_radius_px: defaults.subtitle_border_radius_px,
      subtitle_max_width_px: defaults.subtitle_max_width_px,
      subtitle_min_height_px: defaults.subtitle_min_height_px,
      subtitle_max_height_px: defaults.subtitle_max_height_px,
      subtitle_border_color: defaults.subtitle_border_color,
    });
    await waitFor(() => expect(actions.onPreviewSubtitle).toHaveBeenCalled());
    // The button is off at the defaults. The row keeps the keyboard's place.
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-setting")).toBe(
        settingId("Reset subtitle style"),
      ),
    );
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

    await user.click(screen.getByRole("radio", { name: "White" }));
    expect(actions.onPatch).toHaveBeenCalledWith({
      floating_overlay_background_color: "#ffffff",
      floating_overlay_text_color: "#000000",
      subtitle_text_outline_color: "#ffffff",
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
    await user.click(screen.getByRole("radio", { name: "Black" }));
    expect(actions.onPatch).toHaveBeenCalledWith({
      floating_overlay_background_color: "#000000",
      floating_overlay_text_color: "#ffffff",
      subtitle_text_outline_color: "#000000",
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

  it("chooses the box style and the text outline, and shows both in the example", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    const page = () => (
      <SettingsPage section="subtitles" snapshot={snapshot} actions={actions} />
    );
    const { container, rerender } = render(page());
    const sample = () =>
      container.querySelector<HTMLElement>('[data-slot="subtitle-sample"]')!;
    const disabled = (role: string, name: string) =>
      screen.getByRole(role, { name }).getAttribute("aria-disabled") === "true";
    const outlineColor = () =>
      screen.getByLabelText<HTMLInputElement>("Subtitle outline color");
    expect(disabled("slider", "Subtitle background opacity")).toBe(false);
    expect(outlineColor().disabled).toBe(true);

    await user.click(screen.getByRole("radio", { name: "Liquid Glass" }));
    expect(actions.onPatch).toHaveBeenCalledWith({
      subtitle_background_style: "glass",
    });
    fireEvent.keyDown(
      screen.getByRole("slider", { name: "Subtitle text outline" }),
      { key: "End" },
    );
    expect(actions.onPatch).toHaveBeenCalledWith({
      subtitle_text_outline_width_px: 6,
    });

    snapshot.settings = {
      ...snapshot.settings,
      subtitle_background_style: "glass",
      subtitle_text_outline_width_px: 2,
      subtitle_text_outline_color: "#12abef",
    };
    rerender(page());
    await waitFor(() =>
      expect(sample().style.background).toContain("rgb(0, 0, 0) 35%"),
    );
    expect(
      screen.getByText("Subtitle preview · 자막 미리보기").style
        .webkitTextStroke,
    ).toBe("4px #12abef");
    expect(disabled("slider", "Subtitle background opacity")).toBe(true);
    expect(outlineColor().disabled).toBe(false);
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

    for (const option of [
      "Top left",
      "Top center",
      "Top right",
      "Bottom left",
      "Bottom center",
      "Bottom right",
    ]) {
      expect(screen.getByRole("radio", { name: option })).toBeTruthy();
    }
    await user.click(screen.getByRole("radio", { name: "Bottom right" }));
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
        "Longer text stays until it can be read, up to 30 seconds.",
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

    await user.click(screen.getByRole("radio", { name: "Dissolve" }));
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

    for (const option of ["Live transcription", "Dictation", "Both"]) {
      expect(screen.getByRole("radio", { name: option })).toBeTruthy();
    }
    await user.click(screen.getByRole("radio", { name: "Dictation" }));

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

    await user.click(screen.getByRole("button", { name: /Layout and border/ }));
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
    await waitFor(() =>
      expect(actions.onPreviewSubtitle).toHaveBeenCalledWith({
        subtitle_border_color: "#12abef",
      }),
    );
  });

  it("turns subtitles on in a visible place when the saved position is off", async () => {
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.show_floating_overlay = true;
    snapshot.settings.floating_overlay_position = "off";
    render(
      <SettingsPage
        section="subtitles"
        snapshot={snapshot}
        actions={actions}
      />,
    );
    const toggle = screen.getByRole("switch", { name: "Show subtitles" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await userEvent.click(toggle);
    expect(actions.onPatch).toHaveBeenCalledWith({
      show_floating_overlay: true,
      floating_overlay_position: "top",
    });
    expect(actions.onPreviewSubtitle).not.toHaveBeenCalled();
  });

  it("shows the example on the screen on request", async () => {
    const actions = makeActions();
    actions.onPreviewSubtitle = vi
      .fn()
      .mockRejectedValue(new Error("No screen"));
    render(
      <SettingsPage
        section="subtitles"
        snapshot={mockSnapshot()}
        actions={actions}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Show on screen" }),
    );
    expect(actions.onPreviewSubtitle).toHaveBeenCalledWith({});
    expect((await screen.findByRole("alert")).textContent).toBe("No screen");
  });

  it("shows a picked color at once and saves only where it rests", async () => {
    vi.useFakeTimers();
    const actions = makeActions();
    const { unmount } = render(
      <SettingsPage
        section="subtitles"
        snapshot={mockSnapshot()}
        actions={actions}
      />,
    );
    const color = screen.getByLabelText("Subtitle text color");
    for (const value of ["#110000", "#220000", "#330000"]) {
      fireEvent.change(color, { target: { value } });
    }
    expect(
      screen.getByText("Subtitle preview · 자막 미리보기").style.color,
    ).toBe("rgb(51, 0, 0)");
    expect(actions.onPatch).not.toHaveBeenCalled();
    await act(async () => void vi.advanceTimersByTime(300));
    expect(actions.onPatch).toHaveBeenCalledExactlyOnceWith({
      floating_overlay_text_color: "#330000",
    });

    fireEvent.change(color, { target: { value: "#440000" } });
    unmount();
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      floating_overlay_text_color: "#440000",
    });
    vi.useRealTimers();
  });

  it("returns to the saved look when saving fails", async () => {
    const actions = makeActions();
    actions.onSavePatch = vi.fn().mockRejectedValue(new Error("Disk full"));
    render(
      <SettingsPage
        section="subtitles"
        snapshot={mockSnapshot()}
        actions={actions}
      />,
    );
    await userEvent.click(screen.getByRole("radio", { name: "White" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Disk full");
    expect(
      screen.getByRole("radio", { name: "Black" }).getAttribute("aria-checked"),
    ).toBe("true");
  });
});
