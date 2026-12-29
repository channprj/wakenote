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
import { describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import type { AppSettings } from "@/lib/types";
import {
  installSettingsDom,
  makeActions,
  SettingsHarness as SettingsPage,
} from "@/test-fixtures/settings-harness";

const cues = vi.hoisted(() => ({
  play: vi.fn().mockResolvedValue(undefined),
  stop: vi.fn(),
}));
vi.mock("@/lib/dictation-cues", () => ({ createCuePlayer: () => cues }));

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

    for (const name of [
      "Change Hold-to-dictate hotkey",
      "Set Toggle dictation hotkey",
      "Change Enhanced Prompt shortcut",
    ]) {
      expect(
        screen.getByRole("button", { name }).hasAttribute("disabled"),
      ).toBe(true);
    }
    expect(
      screen
        .getByRole("combobox", { name: "Dictation language" })
        .hasAttribute("disabled"),
    ).toBe(true);
    for (const name of ["Dictation model", "Dictation translation language"]) {
      expect(
        screen.getByRole("combobox", { name }).hasAttribute("disabled"),
      ).toBe(true);
    }
    for (const name of ["Ding", "Beep", "Medium", "Bottom right", "Black"]) {
      for (const choice of screen.getAllByRole("radio", { name })) {
        expect(choice.hasAttribute("disabled")).toBe(true);
      }
    }
    for (const name of [
      "Copy result to clipboard",
      "Remove trailing space",
      "Auto-process dictation",
      "Translate dictation",
      "Enhanced Prompt mode",
    ]) {
      expect(
        screen.getByRole("switch", { name }).hasAttribute("disabled"),
      ).toBe(true);
    }

    await user.click(
      screen.getByRole("switch", { name: "Dictate with a shortcut" }),
    );

    expect(actions.onPatch).toHaveBeenCalledWith({ dictation_enabled: true });
  });

  it("shows the microphones from Audio and goes there to change them", async () => {
    const onSectionChange = vi.fn();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.capture_microphones = [
      { id: "input-1-wired", label: "Wired" },
      { id: "input-2-wireless", label: "Wireless" },
    ];

    render(
      <SettingsPage
        section="dictation"
        onSectionChange={onSectionChange}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    expect(
      screen.getByText("Wired + Wireless · Automatic priority"),
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "Change in Audio" }),
    );
    expect(onSectionChange).toHaveBeenCalledExactlyOnceWith("audio");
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

    const pick = (group: string, name: string) =>
      user.click(
        within(screen.getByRole("radiogroup", { name: group })).getByRole(
          "radio",
          { name },
        ),
      );

    // Choosing a sound saves it and plays it. The chosen one only plays again.
    await pick("Start sound", "Beep");
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      dictation_start_sound: "original",
    });
    expect(cues.play).toHaveBeenLastCalledWith("start", "original", "medium");
    await pick("Stop sound", "Beep");
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      dictation_stop_sound: "original",
    });
    await pick("End sound", "Beep");
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      dictation_end_sound: "original",
    });
    expect(actions.onPatch).toHaveBeenCalledTimes(3);
    await pick("End sound", "Stapling");
    expect(cues.play).toHaveBeenLastCalledWith("end", "alternative", "medium");
    expect(actions.onPatch).toHaveBeenCalledTimes(3);

    await user.click(screen.getByRole("radio", { name: "Large" }));
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      dictation_cue_volume: "large",
    });
    expect(cues.play).toHaveBeenLastCalledWith("start", "alternative", "large");

    await pick("Bubble position", "Bottom right");
    expect(actions.onPatch).toHaveBeenLastCalledWith({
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
    view.unmount();
    expect(cues.stop).toHaveBeenCalled();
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
      name: "Change Hold-to-dictate hotkey",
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
      screen.getByRole("button", { name: "Change Hold-to-dictate hotkey" }),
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
      name: "Change Hold-to-dictate hotkey",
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
      name: "Change Hold-to-dictate hotkey",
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
      screen.getByRole("button", { name: "Change Hold-to-dictate hotkey" }),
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
      name: "Set Toggle dictation hotkey",
    });
    expect(screen.getByText("Not set")).toBeTruthy();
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
    expect(screen.getByRole("img", { name: "Control + Shift" })).toBeTruthy();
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
      screen.getByRole("button", { name: "Clear Toggle dictation hotkey" }),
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
      name: "Change Toggle dictation hotkey",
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
    expect(
      screen.getByRole("img", { name: "Control + Option + D" }),
    ).toBeTruthy();
  });

  const recorderPage = (
    actions = makeActions(),
    settings: Partial<AppSettings> = {},
  ) => {
    const snapshot = mockSnapshot();
    Object.assign(snapshot.settings, { dictation_enabled: true, ...settings });
    render(
      <SettingsPage
        section="dictation"
        snapshot={snapshot}
        actions={actions}
      />,
    );
    return { actions, user: userEvent.setup() };
  };
  const press = (type: "keyDown" | "keyUp", init: KeyboardEventInit) =>
    fireEvent[type](document.activeElement!, init);

  it("refuses keys needed for typing and does not save the modifier held with them", async () => {
    const { actions, user } = recorderPage();
    await user.click(
      screen.getByRole("button", { name: "Change Hold-to-dictate hotkey" }),
    );
    press("keyDown", { code: "ShiftLeft", key: "Shift", shiftKey: true });
    press("keyDown", { code: "KeyA", key: "A", shiftKey: true });
    expect(screen.getByRole("alert").textContent).toContain(
      "Shift + A is needed for typing.",
    );
    press("keyUp", { code: "KeyA", key: "A", shiftKey: true });
    press("keyUp", { code: "ShiftLeft", key: "Shift" });
    expect(actions.onPatch).not.toHaveBeenCalled();

    press("keyDown", { code: "F5", key: "F5" });
    expect(actions.onPatch).toHaveBeenCalledExactlyOnceWith({
      dictation_shortcut: "f5",
    });
  });

  it("cancels on Tab and when focus leaves, and listens again", async () => {
    const { actions, user } = recorderPage();
    const change = screen.getByRole("button", {
      name: "Change Hold-to-dictate hotkey",
    });
    await user.click(change);
    await user.tab();
    await waitFor(() =>
      expect(actions.onResumeDictationShortcut).toHaveBeenCalledOnce(),
    );
    await user.click(change);
    act(() => change.blur());
    await waitFor(() =>
      expect(actions.onResumeDictationShortcut).toHaveBeenCalledTimes(2),
    );
    expect(actions.onPatch).not.toHaveBeenCalled();
  });

  it("does not record when the saved hotkeys cannot stop listening", async () => {
    const actions = makeActions();
    actions.onSuspendDictationShortcut = vi
      .fn()
      .mockRejectedValue(new Error("Hotkey is busy"));
    const { user } = recorderPage(actions);
    await user.click(
      screen.getByRole("button", { name: "Change Hold-to-dictate hotkey" }),
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Hotkey is busy",
    );
    expect(actions.onResumeDictationShortcut).toHaveBeenCalledOnce();
    expect(screen.queryByText("Press keys")).toBeNull();
  });

  it("records the Enhanced Prompt shortcut, which needs a main key, and resets it", async () => {
    const { actions, user } = recorderPage(makeActions(), {
      enhance_prompt_shortcut: "ctrl+alt+p",
    });
    await user.click(
      screen.getByRole("button", { name: "Change Enhanced Prompt shortcut" }),
    );
    press("keyDown", { code: "ControlLeft", key: "Control", ctrlKey: true });
    press("keyUp", { code: "ControlLeft", key: "Control" });
    expect(screen.getByRole("alert").textContent).toContain("Add a main key");
    expect(actions.onPatch).not.toHaveBeenCalled();
    press("keyDown", { code: "KeyJ", key: "j", ctrlKey: true, altKey: true });
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      enhance_prompt_shortcut: "ctrl+alt+j",
    });
    await waitFor(() =>
      expect(actions.onResumeDictationShortcut).toHaveBeenCalledOnce(),
    );
    await user.click(
      screen.getByRole("button", {
        name: "Reset Enhanced Prompt shortcut to default",
      }),
    );
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      enhance_prompt_shortcut: "ctrl+alt+space",
    });
  });

  it("offers to allow the access dictation needs", async () => {
    const snapshot = mockSnapshot();
    snapshot.settings.dictation_enabled = true;
    snapshot.permissions.accessibility.status = "denied";
    const actions = makeActions();
    render(
      <SettingsPage
        section="dictation"
        snapshot={snapshot}
        actions={actions}
      />,
    );
    expect(screen.getByText(/cannot type for you/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Allow access" }));
    expect(actions.onRequestAccessibilityPermission).toHaveBeenCalledOnce();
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
    expect(model().hasAttribute("disabled")).toBe(true);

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
    expect(
      screen.getByText(
        "Not used. Final-only typing uses the transcription model.",
      ),
    ).toBeTruthy();
  });

  it("saves an independent realtime auto-type model", async () => {
    const snapshot = mockSnapshot();
    const model = snapshot.models.find(
      (model) => model.id === "whisper-small",
    )!;
    model.status = "ready";
    snapshot.settings.auto_transcript_input_enabled = true;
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

  it("chooses a writing style, edits custom instructions, and warns when editing cannot run", async () => {
    const snapshot = mockSnapshot();
    snapshot.settings.dictation_enabled = true;
    snapshot.openrouter_key_configured = false;
    const actions = makeActions();
    const onSectionChange = vi.fn();
    const page = () => (
      <SettingsPage
        section="dictation"
        onSectionChange={onSectionChange}
        snapshot={{ ...snapshot }}
        actions={actions}
      />
    );
    const { rerender } = render(page());
    const missingKey = /Automatic editing is on but cannot run/;
    const chosen = () =>
      within(
        screen.getByRole("radiogroup", { name: "Dictation writing style" }),
      )
        .getAllByRole("radio")
        .filter((style) => style.getAttribute("aria-checked") === "true")
        .map((style) => style.textContent);
    expect(
      screen.queryByRole("textbox", { name: "Custom instructions" }),
    ).toBeNull();
    // Without a chosen style, editing cleans up. Clicking it saves that choice.
    expect(chosen()).toEqual([expect.stringMatching(/^Clean up/)]);
    await userEvent.click(screen.getByRole("radio", { name: "Clean up" }));
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      dictation_style: "clean",
    });
    for (const [name, dictation_style] of [
      ["Writing", "writing"],
      ["Business", "formal"],
      ["Casual", "casual"],
      ["Concise", "concise"],
      ["AI prompt", "prompt"],
      ["Custom", "custom"],
    ]) {
      await userEvent.click(screen.getByRole("radio", { name }));
      expect(actions.onPatch).toHaveBeenLastCalledWith({ dictation_style });
    }

    snapshot.settings.dictation_style = "custom";
    rerender(page());
    expect(screen.queryByText(missingKey)).toBeNull();
    fireEvent.change(
      screen.getByRole("textbox", { name: "Custom instructions" }),
      { target: { value: "Use bullet points" } },
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Save Custom instructions" }),
    );
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      dictation_custom_instructions: "Use bullet points",
    });

    snapshot.settings.dictation_post_processing_enabled = true;
    rerender(page());
    expect(screen.getByText(missingKey).textContent).toContain(
      "Add an OpenRouter API key",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Open Integrations" }),
    );
    expect(onSectionChange).toHaveBeenCalledExactlyOnceWith("integrations");

    snapshot.openrouter_key_configured = true;
    rerender(page());
    expect(screen.queryByText(missingKey)).toBeNull();
  });

  it("saves natural wording while dictation is off, because transcripts use it", async () => {
    const actions = makeActions();
    render(
      <SettingsPage
        section="dictation"
        snapshot={mockSnapshot()}
        actions={actions}
      />,
    );
    await userEvent.click(
      screen.getByRole("switch", { name: "Natural wording" }),
    );
    expect(actions.onPatch).toHaveBeenCalledExactlyOnceWith({
      dictation_natural_wording: true,
    });
  });

  it("toggles Auto-process dictation without touching the saved style", async () => {
    const snapshot = mockSnapshot();
    snapshot.openrouter_key_configured = false;
    snapshot.settings.dictation_enabled = true;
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
    const styles = screen.getByRole("button", { name: /^Writing style/ });
    expect(styles.getAttribute("aria-expanded")).toBe("false");

    await userEvent.click(toggle());
    expect(styles.getAttribute("aria-expanded")).toBe("true");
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
    expect(actions.onPatch).not.toHaveBeenCalledWith({ dictionary: [] });
    await user.click(screen.getByRole("button", { name: "Delete entry" }));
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
    snapshot.settings.dictation_post_processing_enabled = true;
    snapshot.settings.dictation_translation_enabled = true;
    snapshot.settings.enhance_prompt_enabled = true;
    render(
      <SettingsPage
        section="dictation"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={makeActions()}
      />,
    );

    for (const feature of [
      "Automatic editing",
      "Translation",
      "Enhanced Prompt",
    ]) {
      expect(
        screen.getByText(
          new RegExp(`${feature} is on but cannot run.*chat server`),
        ),
      ).toBeTruthy();
    }
    expect(screen.queryByText(/OpenRouter API key/)).toBeNull();
  });

  it("only emits solid Dictation colors and both opacity boundaries", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();

    snapshot.settings.dictation_enabled = true;
    const page = () => (
      <SettingsPage
        section="dictation"
        snapshot={{ ...snapshot }}
        actions={actions}
      />
    );
    const view = render(page());

    await user.click(screen.getByRole("radio", { name: "White" }));
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_bubble_background_color: "#ffffff",
    });

    snapshot.settings.dictation_bubble_background_color = "#ffffff";
    view.rerender(page());
    await user.click(screen.getByRole("radio", { name: "Black" }));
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
