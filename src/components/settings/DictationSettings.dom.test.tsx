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
import { describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import {
  installSettingsDom,
  makeActions,
  SettingsHarness as SettingsPage,
} from "@/test-fixtures/settings-harness";

installSettingsDom();

describe("Dictation settings", () => {
  it("keeps dictation controls unavailable until shortcut dictation is enabled", async () => {
    const user = userEvent.setup();
    const actions = makeActions();

    render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={mockSnapshot()}
        actions={actions}
      />,
    );

    expect(
      screen
        .getByRole("button", { name: "Hold-to-dictate hotkey" })
        .hasAttribute("disabled"),
    ).toBe(true);
    expect(
      screen
        .getByRole("combobox", { name: "Dictation language" })
        .hasAttribute("disabled"),
    ).toBe(true);
    for (const name of [
      "Dictation model",
      "Start sound",
      "Stop sound",
      "Cue volume",
      "Bubble position",
    ]) {
      expect(
        screen.getByRole("combobox", { name }).hasAttribute("disabled"),
      ).toBe(true);
    }
    for (const name of ["Copy result to clipboard", "Remove trailing space"]) {
      expect(
        screen.getByRole("switch", { name }).hasAttribute("disabled"),
      ).toBe(true);
    }

    await user.click(
      screen.getByRole("switch", { name: "Enable shortcut dictation" }),
    );

    expect(actions.onPatch).toHaveBeenCalledWith({ dictation_enabled: true });
  });

  it("shows the Audio microphone priority as read-only Dictation context", () => {
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.capture_microphones = [
      { id: "input-1-wired", label: "Wired" },
      { id: "input-2-wireless", label: "Wireless" },
    ];

    render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    const summary = screen.getByLabelText("Dictation microphone mode");
    expect(summary.textContent).toContain("Automatic priority");
    expect(summary.textContent).toContain("Wired + Wireless");
    expect(actions.onPatch).not.toHaveBeenCalled();
  });

  it("patches independent Dictation feedback and model preferences", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.dictation_enabled = true;
    const smallModel = snapshot.models.find(
      (model) => model.id === "whisper-small",
    );
    if (!smallModel) {
      throw new Error("whisper-small fixture missing");
    }
    smallModel.status = "ready";

    const view = render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    async function choose(name: string, option: string) {
      await user.click(screen.getByRole("combobox", { name }));
      await user.click(await screen.findByRole("option", { name: option }));
    }

    expect(screen.getAllByText("Ding")).toHaveLength(2);
    expect(screen.getByText("Stapling")).toBeTruthy();
    expect(screen.queryByText("Default")).toBeNull();
    expect(screen.queryByText("Original")).toBeNull();
    expect(screen.queryByText("Alternative")).toBeNull();

    await choose("Start sound", "Beep");
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_start_sound: "original",
    });

    await choose("Stop sound", "Beep");
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_stop_sound: "original",
    });

    await choose("End sound", "Beep");
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_end_sound: "original",
    });

    await choose("Cue volume", "Large");
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_cue_volume: "large",
    });

    await choose("Bubble position", "Bottom right");
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_bubble_position: "bottom_right",
    });

    await user.click(screen.getByRole("combobox", { name: "Dictation model" }));
    expect(screen.getByText("Local models")).toBeTruthy();
    expect(screen.getByText("API models")).toBeTruthy();
    await user.click(
      await screen.findByRole("option", { name: "Whisper Small" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_model: "whisper-small",
    });

    await user.click(
      screen.getByRole("switch", { name: "Copy result to clipboard" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_copy_to_clipboard: false,
    });

    await user.click(
      screen.getByRole("switch", { name: "Remove trailing space" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_remove_trailing_space: true,
    });

    snapshot.settings.dictation_model = "whisper-small";
    view.rerender(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    await choose("Dictation model", "Default transcription model");
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_model: "",
    });
  });

  it("suspends the active shortcut while capturing a physical key combination", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.dictation_enabled = true;

    render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    const shortcut = screen.getByRole("button", {
      name: "Hold-to-dictate hotkey",
    });
    await user.click(shortcut);
    expect(actions.onSuspendDictationShortcut).toHaveBeenCalledOnce();

    fireEvent.keyDown(shortcut, {
      code: "ControlLeft",
      key: "Control",
      ctrlKey: true,
    });
    fireEvent.keyDown(shortcut, {
      code: "ShiftLeft",
      key: "Shift",
      ctrlKey: true,
      shiftKey: true,
    });
    fireEvent.keyDown(shortcut, {
      code: "ShiftLeft",
      key: "Shift",
      ctrlKey: true,
      shiftKey: true,
      repeat: true,
    });

    expect(actions.onPatch).not.toHaveBeenCalled();
    fireEvent.keyUp(shortcut, {
      code: "ShiftLeft",
      key: "Shift",
      ctrlKey: true,
    });

    expect(actions.onPatch).toHaveBeenCalledOnce();
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_shortcut: "ctrl+shift",
    });
    await act(async () => {});
    expect(actions.onResumeDictationShortcut).toHaveBeenCalledOnce();
  });

  it("captures a modifier-only shortcut from native flags without DOM keydown", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    actions.onPressedModifierShortcut = vi
      .fn()
      .mockResolvedValueOnce("ctrl+shift")
      .mockResolvedValue(null);
    const snapshot = mockSnapshot();
    snapshot.settings.dictation_enabled = true;

    render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Hold-to-dictate hotkey" }),
    );

    await waitFor(() => {
      expect(actions.onPatch).toHaveBeenCalledWith({
        dictation_shortcut: "ctrl+shift",
      });
    });
    expect(actions.onResumeDictationShortcut).toHaveBeenCalledOnce();
  });

  it("waits for keyup before saving a single physical modifier", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.dictation_enabled = true;

    render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    const shortcut = screen.getByRole("button", {
      name: "Hold-to-dictate hotkey",
    });
    await user.click(shortcut);
    fireEvent.keyDown(shortcut, {
      code: "ControlLeft",
      key: "Control",
      ctrlKey: true,
    });
    expect(actions.onPatch).not.toHaveBeenCalled();

    fireEvent.keyUp(shortcut, {
      code: "ControlLeft",
      key: "Control",
      ctrlKey: false,
    });

    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_shortcut: "leftctrl",
    });
    await act(async () => {});
    expect(actions.onResumeDictationShortcut).toHaveBeenCalledOnce();
  });

  it("restores the active shortcut when key capture is cancelled", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.dictation_enabled = true;

    render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    const shortcut = screen.getByRole("button", {
      name: "Hold-to-dictate hotkey",
    });
    await user.click(shortcut);
    fireEvent.keyDown(shortcut, { code: "Escape", key: "Escape" });

    expect(actions.onPatch).not.toHaveBeenCalled();
    expect(actions.onResumeDictationShortcut).toHaveBeenCalledOnce();
  });

  it("restores the active shortcut when the dictation settings unmount", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.dictation_enabled = true;
    const view = render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Hold-to-dictate hotkey" }),
    );
    view.unmount();
    await act(async () => {});

    expect(actions.onResumeDictationShortcut).toHaveBeenCalledOnce();
  });

  it("captures and clears the toggle hotkey independently of the hold hotkey", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.dictation_enabled = true;
    const view = render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );
    const toggle = screen.getByRole("button", {
      name: "Toggle dictation hotkey",
    });
    expect(toggle.textContent).toBe("Not set");
    await user.click(toggle);
    fireEvent.keyDown(toggle, {
      code: "ControlLeft",
      key: "Control",
      ctrlKey: true,
    });
    fireEvent.keyDown(toggle, {
      code: "AltLeft",
      key: "Alt",
      ctrlKey: true,
      altKey: true,
    });
    expect(actions.onPatch).not.toHaveBeenCalled();
    fireEvent.keyDown(toggle, {
      code: "KeyD",
      key: "d",
      ctrlKey: true,
      altKey: true,
    });
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_toggle_shortcut: "ctrl+alt+d",
    });
    await waitFor(() =>
      expect(actions.onResumeDictationShortcut).toHaveBeenCalledOnce(),
    );
    expect(
      screen.getByRole("button", { name: "Hold-to-dictate hotkey" })
        .textContent,
    ).toBe("Control + Shift");
    snapshot.settings.dictation_toggle_shortcut = "ctrl+alt+d";
    view.rerender(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );
    await user.click(
      screen.getByRole("button", { name: "Clear toggle dictation hotkey" }),
    );
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      dictation_toggle_shortcut: "",
    });
  });

  it("keeps the saved toggle hotkey and restores listening when a collision is rejected", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    actions.onSavePatch = vi
      .fn()
      .mockRejectedValue(
        new Error("Toggle dictation hotkey overlaps Hold-to-dictate hotkey."),
      );
    const snapshot = mockSnapshot();
    snapshot.settings.dictation_enabled = true;
    snapshot.settings.dictation_toggle_shortcut = "ctrl+alt+d";
    render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );
    const toggle = screen.getByRole("button", {
      name: "Toggle dictation hotkey",
    });
    await user.click(toggle);
    fireEvent.keyDown(toggle, { code: "Space", key: " ", altKey: true });
    await waitFor(() =>
      expect(actions.onResumeDictationShortcut).toHaveBeenCalledOnce(),
    );
    expect(
      screen.getByText(
        "Toggle dictation hotkey overlaps Hold-to-dictate hotkey.",
      ),
    ).toBeTruthy();
    expect(toggle.textContent).toBe("Control + Option + D");
  });

  it("preserves the exact auto-type patch key", async () => {
    const actions = makeActions();
    render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={mockSnapshot()}
        actions={actions}
      />,
    );

    await userEvent.click(
      screen.getByRole("switch", { name: "Auto-type transcripts into cursor" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({
      auto_transcript_input_enabled: true,
    });
  });

  it("offers final-only typing with auto-type on and then sets the auto-type model aside", async () => {
    const snapshot = mockSnapshot();
    const actions = makeActions();
    const page = () => (
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />
    );
    const view = render(page());
    const finalOnly = () =>
      screen.getByRole("switch", { name: "Type final transcripts only" });
    const model = () =>
      screen.getByRole("combobox", { name: "Auto-type model" });
    expect(finalOnly().hasAttribute("disabled")).toBe(true);
    expect(model().hasAttribute("disabled")).toBe(false);

    snapshot.settings.auto_transcript_input_enabled = true;
    view.rerender(page());
    await userEvent.click(finalOnly());
    expect(actions.onPatch).toHaveBeenCalledWith({
      auto_transcript_input_final_only: true,
    });

    snapshot.settings.transcription_post_processing_enabled = true;
    view.rerender(page());
    expect(finalOnly().getAttribute("aria-checked")).toBe("true");
    expect(finalOnly().hasAttribute("disabled")).toBe(true);
    expect(model().hasAttribute("disabled")).toBe(true);
    snapshot.settings.transcription_post_processing_enabled = false;
    view.rerender(page());
    expect(finalOnly().getAttribute("aria-checked")).toBe("false");
    expect(model().hasAttribute("disabled")).toBe(false);

    snapshot.settings.auto_transcript_input_final_only = true;
    view.rerender(page());
    expect(model().hasAttribute("disabled")).toBe(true);
    expect(model().getAttribute("title")).toBe(
      "Final-only typing uses the transcription model, so this model is not used.",
    );
  });

  it("saves an independent realtime auto-type model", async () => {
    const snapshot = mockSnapshot();
    const model = snapshot.models.find(
      (model) => model.id === "whisper-small",
    )!;
    model.status = "ready";
    const actions = makeActions();
    render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );
    await userEvent.click(
      screen.getByRole("combobox", { name: "Auto-type model" }),
    );
    await userEvent.click(
      screen.getByRole("option", { name: model.display_name }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({
      auto_transcript_input_model: "whisper-small",
    });
    expect(snapshot.settings.selected_model).not.toBe("whisper-small");
  });

  it("saves Enhanced Prompt drafts explicitly and configures dictation translation independently", async () => {
    const snapshot = mockSnapshot();
    snapshot.settings.dictation_enabled = true;
    const actions = makeActions();
    render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );
    const editor = screen.getByRole("textbox", {
      name: "Enhanced Prompt system prompt",
    });
    fireEvent.change(editor, {
      target: { value: "Write a concise task prompt. Keep my constraints." },
    });
    expect(actions.onPatch).not.toHaveBeenCalledWith(
      expect.objectContaining({
        enhance_prompt_system_prompt: expect.anything(),
      }),
    );
    await userEvent.click(
      screen.getByRole("button", {
        name: "Save Enhanced Prompt system prompt",
      }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({
      enhance_prompt_system_prompt:
        "Write a concise task prompt. Keep my constraints.",
    });
    await userEvent.click(
      screen.getByRole("switch", { name: "Enhanced Prompt mode" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({
      enhance_prompt_enabled: true,
    });
    await userEvent.click(
      screen.getByRole("switch", { name: "Translate dictation" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_translation_enabled: true,
    });
    await userEvent.click(
      screen.getByRole("combobox", { name: "Dictation translation language" }),
    );
    await userEvent.click(screen.getByRole("option", { name: "English" }));
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_translation_language: "en",
    });
  });

  it("chooses a dictation writing style, edits custom instructions, and warns without a key", async () => {
    const snapshot = mockSnapshot();
    snapshot.settings.dictation_enabled = true;
    snapshot.openrouter_key_configured = false;
    const actions = makeActions();
    const page = () => (
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={{ ...snapshot }}
        actions={actions}
      />
    );
    const { rerender } = render(page());
    const missingKey = /natural wording need an OpenRouter API key/;
    expect(screen.queryByText(missingKey)).toBeNull();
    expect(
      screen.queryByRole("textbox", { name: "Custom instructions" }),
    ).toBeNull();

    await userEvent.click(
      screen.getByRole("combobox", { name: "Dictation writing style" }),
    );
    expect(
      screen.getAllByRole("option").map((option) => option.textContent),
    ).toEqual([
      "None",
      "Clean up",
      "Writing",
      "AI prompt",
      "Business",
      "Concise",
      "Casual",
      "Custom",
    ]);
    await userEvent.click(screen.getByRole("option", { name: "Custom" }));
    expect(actions.onPatch).toHaveBeenCalledWith({ dictation_style: "custom" });

    snapshot.settings.dictation_style = "custom";
    rerender(page());
    expect(screen.getByText(missingKey)).toBeTruthy();
    fireEvent.change(
      screen.getByRole("textbox", { name: "Custom instructions" }),
      { target: { value: "Use bullet points" } },
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Save Custom instructions" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_custom_instructions: "Use bullet points",
    });

    snapshot.openrouter_key_configured = true;
    rerender(page());
    expect(screen.queryByText(missingKey)).toBeNull();
  });

  it("saves natural wording with hotkeys off and warns without a key", async () => {
    const snapshot = mockSnapshot();
    snapshot.settings.dictation_enabled = false;
    snapshot.openrouter_key_configured = false;
    const actions = makeActions();
    const page = () => (
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={{ ...snapshot }}
        actions={actions}
      />
    );
    const { rerender } = render(page());
    const missingKey = /natural wording need an OpenRouter API key/;
    expect(
      screen
        .getByRole("combobox", { name: "Dictation writing style" })
        .hasAttribute("disabled"),
    ).toBe(false);
    const toggle = screen.getByRole("switch", { name: "Natural wording" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByText(missingKey)).toBeNull();

    await userEvent.click(toggle);
    expect(actions.onPatch).toHaveBeenCalledExactlyOnceWith({
      dictation_natural_wording: true,
    });

    snapshot.settings.dictation_natural_wording = true;
    rerender(page());
    expect(screen.getByText(missingKey)).toBeTruthy();
    expect(screen.getByText(/No writing style\. Natural wording/)).toBeTruthy();
  });

  it("toggles Auto-process dictation without touching the saved style", async () => {
    const snapshot = mockSnapshot();
    snapshot.openrouter_key_configured = false;
    snapshot.settings.dictation_style = "formal";
    const actions = makeActions();
    const page = () => (
      <SettingsPage
        section="dictation"
        snapshot={{ ...snapshot, settings: { ...snapshot.settings } }}
        actions={actions}
      />
    );
    const { rerender } = render(page());
    const toggle = () =>
      screen.getByRole("switch", { name: "Auto-process dictation" });
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByText(/Automatic editing is on/)).toBeNull();

    await userEvent.click(toggle());
    expect(actions.onPatch).toHaveBeenCalledExactlyOnceWith({
      dictation_post_processing_enabled: true,
    });

    snapshot.settings.dictation_post_processing_enabled = true;
    rerender(page());
    expect(toggle().getAttribute("aria-checked")).toBe("true");

    await userEvent.click(toggle());
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      dictation_post_processing_enabled: false,
    });
    expect(snapshot.settings.dictation_style).toBe("formal");
  });

  it("keeps the compact Dictionary editor in Dictation instead of Models", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.dictionary = [
      {
        id: "wake-note",
        term: "WakeNote",
        aliases: ["wake note"],
        enabled: true,
      },
    ];

    render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    await user.click(
      screen.getByRole("switch", { name: "Enable shared Dictionary" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({ dictionary_enabled: false });

    await user.click(
      screen.getByRole("button", { name: "Edit Dictionary entry WakeNote" }),
    );
    fireEvent.change(screen.getByLabelText("Aliases"), {
      target: { value: "wake-note, WakeNote, wake-note, 웨이크노트" },
    });
    await user.click(
      screen.getByRole("button", { name: "Save Dictionary entry" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictionary: [
        {
          id: "wake-note",
          term: "WakeNote",
          aliases: ["wake-note", "웨이크노트"],
          enabled: true,
        },
      ],
    });

    await user.click(
      screen.getByRole("button", { name: "Delete Dictionary entry WakeNote" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({ dictionary: [] });

    cleanup();
    render(
      <SettingsPage
        section="models"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );
    expect(screen.queryByText("Dictionary")).toBeNull();
  });

  it("warns about a missing chat server, not a missing OpenRouter key", () => {
    const snapshot = mockSnapshot();
    snapshot.openrouter_key_configured = true;
    snapshot.settings.text_transform_provider = "custom";
    snapshot.settings.dictation_enabled = true;
    snapshot.settings.dictation_style = "clean";
    snapshot.settings.enhance_prompt_enabled = true;
    render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={makeActions()}
      />,
    );

    expect(screen.getByText(/natural wording need a chat server/)).toBeTruthy();
    expect(
      screen.getByText(/Enhanced Prompt is on but cannot run/),
    ).toBeTruthy();
    expect(screen.queryByText(/OpenRouter API key/)).toBeNull();
  });

  it("only emits solid Dictation colors and both opacity boundaries", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();

    const view = render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    await user.click(
      screen.getByRole("combobox", { name: "Bubble background" }),
    );
    await user.click(await screen.findByRole("option", { name: "White" }));
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_bubble_background_color: "#ffffff",
    });

    snapshot.settings.dictation_bubble_background_color = "#ffffff";
    view.rerender(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );
    await user.click(
      screen.getByRole("combobox", { name: "Bubble background" }),
    );
    await user.click(await screen.findByRole("option", { name: "Black" }));
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_bubble_background_color: "#000000",
    });

    const opacity = screen.getByRole("slider", {
      name: "Bubble background opacity",
    });
    fireEvent.keyDown(opacity, { key: "Home" });
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_bubble_background_opacity: 0,
    });
    fireEvent.keyDown(opacity, { key: "End" });
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_bubble_background_opacity: 100,
    });
  });
});
