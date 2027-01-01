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
import { defaultModePrompt } from "@/lib/output-modes";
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
        snapshot={mockSnapshot()}
        actions={actions}
      />,
    );

    for (const name of [
      "Change Hold-to-dictate shortcut",
      "Set Toggle dictation shortcut",
      "Change Enhanced Prompt shortcut",
      "Change Next mode shortcut",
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
    for (const choice of within(
      screen.getByRole("radiogroup", { name: "Output mode" }),
    ).getAllByRole("radio")) {
      expect(choice.hasAttribute("disabled")).toBe(true);
    }
    for (const name of ["Ding", "Beep", "Medium", "Bottom right", "Black"]) {
      for (const choice of screen.getAllByRole("radio", { name })) {
        expect(choice.hasAttribute("disabled")).toBe(true);
      }
    }
    for (const name of [
      "Copy result to clipboard",
      "Remove trailing space",
      "Translate dictation",
      "Use the Enhanced Prompt shortcut",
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
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.capture_microphones = [
      { id: "input-1-wired", label: "Wired" },
      { id: "input-2-wireless", label: "Wireless" },
    ];

    render(
      <SettingsPage
        section="dictation"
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
    expect(actions.onOpenSetting).toHaveBeenCalledExactlyOnceWith(
      "audio",
      "Primary microphone",
    );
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
    expect(screen.getByText("On this Mac")).toBeTruthy();
    expect(screen.getByText("Cloud")).toBeTruthy();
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
        snapshot={snapshot}
        actions={actions}
      />,
    );

    await choose("Dictation model", "Same as transcription");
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
        snapshot={snapshot}
        actions={actions}
      />,
    );

    const shortcut = screen.getByRole("button", {
      name: "Change Hold-to-dictate shortcut",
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
        snapshot={snapshot}
        actions={actions}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Change Hold-to-dictate shortcut" }),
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
        snapshot={snapshot}
        actions={actions}
      />,
    );

    const shortcut = screen.getByRole("button", {
      name: "Change Hold-to-dictate shortcut",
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
        snapshot={snapshot}
        actions={actions}
      />,
    );

    const shortcut = screen.getByRole("button", {
      name: "Change Hold-to-dictate shortcut",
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
        snapshot={snapshot}
        actions={actions}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Change Hold-to-dictate shortcut" }),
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
        snapshot={snapshot}
        actions={actions}
      />,
    );
    const toggle = screen.getByRole("button", {
      name: "Set Toggle dictation shortcut",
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
        snapshot={snapshot}
        actions={actions}
      />,
    );
    await user.click(
      screen.getByRole("button", { name: "Clear Toggle dictation shortcut" }),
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
        new Error(
          "Toggle dictation shortcut overlaps Hold-to-dictate shortcut.",
        ),
      );
    const snapshot = mockSnapshot();
    snapshot.settings.dictation_enabled = true;
    snapshot.settings.dictation_toggle_shortcut = "ctrl+alt+d";
    render(
      <SettingsPage
        section="dictation"
        snapshot={snapshot}
        actions={actions}
      />,
    );
    const toggle = screen.getByRole("button", {
      name: "Change Toggle dictation shortcut",
    });
    await user.click(toggle);
    fireEvent.keyDown(toggle, { code: "Space", key: " ", altKey: true });
    await waitFor(() =>
      expect(actions.onResumeDictationShortcut).toHaveBeenCalledOnce(),
    );
    expect(
      screen.getByText(
        "Toggle dictation shortcut overlaps Hold-to-dictate shortcut.",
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
      screen.getByRole("button", { name: "Change Hold-to-dictate shortcut" }),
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
      name: "Change Hold-to-dictate shortcut",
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
      screen.getByRole("button", { name: "Change Hold-to-dictate shortcut" }),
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
      <SettingsPage section="dictation" snapshot={snapshot} actions={actions} />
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

    snapshot.settings.transcription_mode = "clean";
    view.rerender(page());
    expect(finalOnly().getAttribute("aria-checked")).toBe("true");
    expect(finalOnly().hasAttribute("disabled")).toBe(true);
    expect(model().hasAttribute("disabled")).toBe(true);
    snapshot.settings.transcription_mode = "standard";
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

  it.each(["whisper-rs", "tinyasr"])(
    "saves an independent auto-type model of the %s runtime",
    async (provider_runtime) => {
      const snapshot = mockSnapshot();
      const model = snapshot.models.find(
        (model) => model.id === "whisper-small",
      )!;
      Object.assign(model, { provider_runtime, status: "ready" });
      snapshot.settings.auto_transcript_input_enabled = true;
      const actions = makeActions();
      render(
        <SettingsPage
          section="dictation"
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
    },
  );

  it("turns on Enhanced Prompt, edits the Prompt mode, and configures dictation translation", async () => {
    const snapshot = mockSnapshot();
    snapshot.settings.dictation_enabled = true;
    const actions = makeActions();
    render(
      <SettingsPage
        section="dictation"
        snapshot={snapshot}
        actions={actions}
      />,
    );
    const open = screen.getByRole("button", { name: "Edit instructions" });
    await userEvent.click(open);
    const dialog = within(screen.getByRole("dialog", { name: "Prompt" }));
    fireEvent.change(dialog.getByLabelText("Instructions"), {
      target: { value: "Write a concise task prompt." },
    });
    expect(actions.onPatch).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(actions.onPatch).toHaveBeenCalledExactlyOnceWith({
      mode_prompts: { prompt: "Write a concise task prompt." },
    });
    await waitFor(() => expect(document.activeElement).toBe(open));

    await userEvent.click(
      screen.getByRole("switch", { name: "Use the Enhanced Prompt shortcut" }),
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

  const modePage = (
    settings: Partial<AppSettings> = {},
    actions = makeActions(),
  ) => {
    const snapshot = mockSnapshot();
    snapshot.openrouter_key_configured = true;
    Object.assign(snapshot.settings, { dictation_enabled: true, ...settings });
    const page = () => (
      <SettingsPage
        section="dictation"
        snapshot={{ ...snapshot, settings: { ...snapshot.settings } }}
        actions={actions}
      />
    );
    const view = render(page());
    const user = userEvent.setup();
    const list = () =>
      within(screen.getByRole("radiogroup", { name: "Output mode" }));
    return {
      actions,
      snapshot,
      user,
      list,
      rerender: () => view.rerender(page()),
      names: () =>
        list()
          .getAllByRole("radio")
          .map(
            (radio) =>
              document.getElementById(radio.getAttribute("aria-labelledby")!)!
                .textContent,
          ),
      menu: async (mode: string, item?: string) => {
        await user.click(
          screen.getByRole("button", { name: `${mode} actions` }),
        );
        if (item) {
          await user.click(screen.getByRole("menuitem", { name: item }));
        }
      },
    };
  };
  const custom = {
    id: "haiku",
    name: "Haiku",
    prompt: "Write it as a haiku.",
  };

  it("says how a mode writes in another language", () => {
    modePage({});
    expect(
      screen.getByText(
        /say so in its instructions, such as “Write in English”/,
      ),
    ).toBeTruthy();
  });

  it("selects a mode by patching the selection only", async () => {
    const { actions, user, list, names } = modePage({
      custom_modes: [custom],
      mode_shortcuts: { haiku: "ctrl+alt+h" },
    });
    expect(names()).toEqual([
      "As spoken",
      "Clean up",
      "Business",
      "Casual",
      "Friend",
      "Prompt",
      "Writing",
      "Concise",
      "Unslop",
      "Robot",
      "Haiku",
    ]);
    expect(
      list().getByRole("radio", { name: "As spoken", checked: true }),
    ).toBeTruthy();
    expect(
      list().getByRole("img", { name: "Control + Option + H" }),
    ).toBeTruthy();
    await user.click(list().getByRole("radio", { name: "Business" }));
    expect(actions.onPatch).toHaveBeenCalledExactlyOnceWith({
      dictation_mode: "business",
    });
  });

  it("warns when the selected mode cannot run", async () => {
    const { actions, user, snapshot, rerender } = modePage();
    const warning = /mode is on but cannot run/;
    snapshot.openrouter_key_configured = false;
    rerender();
    expect(screen.queryByText(warning)).toBeNull();

    snapshot.settings.dictation_mode = "business";
    rerender();
    expect(screen.getByText(warning).textContent).toContain(
      "Business mode is on but cannot run. Add an OpenRouter API key",
    );
    await user.click(screen.getByRole("button", { name: "Open Integrations" }));
    expect(actions.onOpenSetting).toHaveBeenCalledExactlyOnceWith(
      "integrations",
      "Text processing provider",
    );
  });

  it("offers each mode the actions it allows", async () => {
    const { user, menu } = modePage({ custom_modes: [custom] });
    const items = () =>
      screen.getAllByRole("menuitem").map((item) => item.textContent);
    await menu("As spoken");
    expect(items()).toEqual(["Set shortcut…", "Move up", "Move down"]);
    expect(
      screen
        .getByRole("menuitem", { name: "Move up" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    await user.keyboard("{Escape}");
    await menu("Clean up");
    expect(items()).toEqual(["Edit…", "Duplicate", "Move up", "Move down"]);
    await user.keyboard("{Escape}");
    await menu("Haiku");
    expect(items()).toEqual([
      "Edit…",
      "Duplicate",
      "Move up",
      "Move down",
      "Delete…",
    ]);
  });

  it("duplicates, moves and deletes modes", async () => {
    const { actions, user, menu } = modePage({
      custom_modes: [custom],
      dictation_mode: "haiku",
    });
    await menu("Friend", "Duplicate");
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      custom_modes: [
        custom,
        {
          id: expect.any(String),
          name: "Friend copy",
          prompt: defaultModePrompt("friend"),
        },
      ],
    });
    await menu("Clean up", "Move up");
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      mode_order: expect.arrayContaining(["clean", "standard", "haiku"]),
    });
    expect(
      vi.mocked(actions.onPatch).mock.lastCall![0].mode_order!.slice(0, 2),
    ).toEqual(["clean", "standard"]);

    vi.mocked(actions.onPatch).mockClear();
    await menu("Haiku", "Delete…");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(actions.onPatch).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Haiku actions" }),
      ),
    );
    await menu("Haiku", "Delete…");
    await user.click(screen.getByRole("button", { name: "Delete mode" }));
    expect(actions.onPatch).toHaveBeenCalledExactlyOnceWith({
      custom_modes: [],
      mode_order: [],
      mode_shortcuts: {},
      dictation_mode: "standard",
    });
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Robot actions" }),
      ),
    );
  });

  it("adds a mode once it has a name and instructions, and keeps the draft on failure", async () => {
    const actions = makeActions();
    actions.onSavePatch = vi.fn().mockRejectedValueOnce(new Error("Disk full"));
    const { user } = modePage({}, actions);
    await user.click(screen.getByRole("button", { name: "Add mode" }));
    const dialog = within(screen.getByRole("dialog", { name: "New mode" }));
    const add = dialog.getByRole("button", { name: "Add mode" });
    expect(add.hasAttribute("disabled")).toBe(true);
    await user.type(dialog.getByLabelText("Name"), "Notes");
    expect(add.hasAttribute("disabled")).toBe(true);
    await user.type(dialog.getByLabelText("Instructions"), "Bullet points.");
    await user.click(add);
    expect((await dialog.findByRole("alert")).textContent).toBe("Disk full");
    expect(
      (dialog.getByLabelText("Instructions") as HTMLTextAreaElement).value,
    ).toBe("Bullet points.");

    await user.click(add);
    expect(actions.onSavePatch).toHaveBeenLastCalledWith({
      custom_modes: [
        { id: expect.any(String), name: "Notes", prompt: "Bullet points." },
      ],
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("edits and resets a built-in mode, and renames a custom one", async () => {
    const { actions, user, menu } = modePage({
      custom_modes: [custom],
      mode_prompts: { business: "Be brief." },
    });
    await menu("Business", "Edit…");
    let dialog = within(screen.getByRole("dialog", { name: "Business" }));
    expect(dialog.queryByLabelText("Name")).toBeNull();
    const instructions = dialog.getByLabelText(
      "Instructions",
    ) as HTMLTextAreaElement;
    expect(instructions.value).toBe("Be brief.");
    await user.clear(instructions);
    expect(
      dialog.getByRole("button", { name: "Save" }).hasAttribute("disabled"),
    ).toBe(true);
    expect(dialog.getByText("Instructions cannot be empty.")).toBeTruthy();
    await user.click(dialog.getByRole("button", { name: "Reset to default" }));
    expect(instructions.value).toBe(defaultModePrompt("business"));
    await user.click(dialog.getByRole("button", { name: "Save" }));
    expect(actions.onPatch).toHaveBeenLastCalledWith({ mode_prompts: {} });

    await menu("Haiku", "Edit…");
    dialog = within(screen.getByRole("dialog", { name: "Haiku" }));
    await user.clear(dialog.getByLabelText("Name"));
    await user.type(dialog.getByLabelText("Name"), "Verse{Enter}");
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      custom_modes: [{ ...custom, name: "Verse" }],
    });
  });

  it("records a mode shortcut in the editor, where Escape ends only the recording", async () => {
    const { actions, user, menu } = modePage({
      mode_shortcuts: { clean: "ctrl+alt+c" },
    });
    await menu("As spoken", "Set shortcut…");
    const dialog = within(screen.getByRole("dialog", { name: "As spoken" }));
    expect(dialog.queryByLabelText("Instructions")).toBeNull();
    const set = dialog.getByRole("button", { name: "Set Mode shortcut" });
    await user.click(set);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(dialog.queryByText("Press keys")).toBeNull();
    expect(actions.onPatch).not.toHaveBeenCalled();

    await user.click(set);
    fireEvent.keyDown(set, {
      code: "ControlLeft",
      key: "Control",
      ctrlKey: true,
    });
    fireEvent.keyUp(set, { code: "ControlLeft", key: "Control" });
    expect(dialog.getByRole("alert").textContent).toContain("Add a main key");
    fireEvent.keyDown(set, {
      code: "KeyS",
      key: "s",
      ctrlKey: true,
      altKey: true,
    });
    expect(actions.onPatch).toHaveBeenCalledExactlyOnceWith({
      mode_shortcuts: { clean: "ctrl+alt+c", standard: "ctrl+alt+s" },
    });
    await waitFor(() =>
      expect(actions.onResumeDictationShortcut).toHaveBeenCalledTimes(2),
    );
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("records and clears the next mode shortcut", async () => {
    const { actions, user } = modePage();
    const change = screen.getByRole("button", {
      name: "Change Next mode shortcut",
    });
    await user.click(change);
    fireEvent.keyDown(change, {
      code: "KeyN",
      key: "n",
      ctrlKey: true,
      altKey: true,
    });
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      mode_cycle_shortcut: "ctrl+alt+n",
    });
    await waitFor(() =>
      expect(actions.onResumeDictationShortcut).toHaveBeenCalledOnce(),
    );
    await user.click(
      screen.getByRole("button", { name: "Clear Next mode shortcut" }),
    );
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      mode_cycle_shortcut: "",
    });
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

  it("keeps the compact Dictionary editor in its own section", async () => {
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
        section="dictionary"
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
    fireEvent.change(screen.getByLabelText("Heard as"), {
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

    for (const section of ["dictation", "models"] as const) {
      cleanup();
      render(
        <SettingsPage
          section={section}
          snapshot={snapshot}
          actions={actions}
        />,
      );
      expect(
        screen.queryByRole("switch", { name: "Enable shared Dictionary" }),
      ).toBeNull();
    }
  });

  it("puts the everyday groups first and the history last", () => {
    render(
      <SettingsPage
        section="dictation"
        snapshot={mockSnapshot()}
        actions={makeActions()}
      />,
    );

    expect(
      screen
        .getAllByRole("heading", { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual([
      "Typed text",
      "Output mode",
      "Translate",
      "Sounds",
      "Bubble",
      "Enhanced Prompt",
      "Auto-type from Capture",
      "Recent dictations",
    ]);
  });

  it("warns about a missing chat server, not a missing OpenRouter key", () => {
    const snapshot = mockSnapshot();
    snapshot.openrouter_key_configured = true;
    snapshot.settings.text_transform_provider = "custom";
    snapshot.settings.dictation_enabled = true;
    snapshot.settings.dictation_mode = "clean";
    snapshot.settings.dictation_translation_enabled = true;
    snapshot.settings.enhance_prompt_enabled = true;
    render(
      <SettingsPage
        section="dictation"
        snapshot={snapshot}
        actions={makeActions()}
      />,
    );

    for (const feature of ["Clean up mode", "Translation", "Enhanced Prompt"]) {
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
      dictation_bubble_text_outline_color: "#ffffff",
    });

    snapshot.settings.dictation_bubble_background_color = "#ffffff";
    view.rerender(page());
    await user.click(screen.getByRole("radio", { name: "Black" }));
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_bubble_background_color: "#000000",
      dictation_bubble_text_outline_color: "#000000",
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

  it("chooses the bubble style and its text outline, and shows both in the example", async () => {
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
    const { container, rerender } = render(page());
    const example = () =>
      container.querySelector<HTMLElement>('[data-slot="bubble-example"]')!;
    const time = () => screen.getByText("0:12");
    const color = () =>
      screen.getByLabelText<HTMLInputElement>("Bubble outline color");
    expect(example().style.background).toContain("88%");
    expect(
      screen.getByRole("button", { name: /Bubble appearance/ }).textContent,
    ).toContain("Translucent · Black 88%");
    expect(time().style.webkitTextStroke).toBe("");
    expect(color().disabled).toBe(true);

    await user.click(screen.getByRole("radio", { name: "Opaque" }));
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_bubble_background_style: "opaque",
    });
    await user.click(screen.getByRole("radio", { name: "Thick" }));
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_bubble_text_outline_width_px: 2,
    });

    snapshot.settings = {
      ...snapshot.settings,
      dictation_bubble_background_style: "opaque",
      dictation_bubble_text_outline_width_px: 2,
    };
    rerender(page());
    expect(example().style.background).toContain("100%");
    expect(
      screen
        .getByRole("slider", { name: "Bubble background opacity" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    fireEvent.change(color(), { target: { value: "#12abef" } });
    expect(time().style.webkitTextStroke).toBe("4px #12abef");
    fireEvent.blur(color());
    expect(actions.onPatch).toHaveBeenCalledWith({
      dictation_bubble_text_outline_color: "#12abef",
    });
  });
});
