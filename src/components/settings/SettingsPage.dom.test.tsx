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
import { mockSnapshot } from "@/lib/app-state";
import type { AppSnapshot } from "@/lib/types";
import { SettingsPage } from "./SettingsPage";
import type { SettingsActions } from "./types";

class TestResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

class ControlledResizeObserver implements ResizeObserver {
  static instances: ControlledResizeObserver[] = [];

  readonly observe = vi.fn();
  readonly unobserve = vi.fn();
  readonly disconnect = vi.fn();

  constructor(_callback: ResizeObserverCallback) {
    ControlledResizeObserver.instances.push(this);
  }

  takeRecords(): ResizeObserverEntry[] {
    return [];
  }
}

class ControlledAnimationFrames {
  private nextId = 1;
  readonly callbacks = new Map<number, FrameRequestCallback>();
  readonly request = vi.fn((callback: FrameRequestCallback) => {
    const id = this.nextId;
    this.nextId += 1;
    this.callbacks.set(id, callback);
    return id;
  });
  readonly cancel = vi.fn((id: number) => {
    this.callbacks.delete(id);
  });

  flush(): void {
    const pending = [...this.callbacks.values()];
    this.callbacks.clear();
    for (const callback of pending) {
      callback(0);
    }
  }
}

globalThis.ResizeObserver = TestResizeObserver as typeof ResizeObserver;

Object.defineProperties(HTMLElement.prototype, {
  hasPointerCapture: {
    configurable: true,
    value: () => false,
  },
  setPointerCapture: {
    configurable: true,
    value: () => {},
  },
  releasePointerCapture: {
    configurable: true,
    value: () => {},
  },
});

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: () => {},
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  ControlledResizeObserver.instances = [];
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

function rect(height: number): DOMRect {
  return {
    x: 0,
    y: 0,
    width: 0,
    height,
    top: 0,
    right: 0,
    bottom: height,
    left: 0,
    toJSON: () => ({}),
  };
}

function directSettingsCards(grid: HTMLElement): HTMLElement[] {
  return Array.from(grid.children).filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.matches('[data-slot="card"]'),
  );
}

function makeActions(): SettingsActions {
  return {
    onPatch: vi.fn(),
    onPermissionRequired: vi.fn().mockResolvedValue(true),
    onPreviewSubtitle: vi.fn(),
    onSetMicrophoneInputVolume: vi.fn(),
    onSuspendDictationShortcut: vi.fn(),
    onResumeDictationShortcut: vi.fn(),
    onPressedModifierShortcut: vi.fn().mockResolvedValue(null),
    onChooseSaveRoot: vi.fn(),
    onRevealSaveFolder: vi.fn(),
    onChooseModelDirectory: vi.fn(),
    onOpenDictionaryFile: vi.fn(),
    onReloadDictionaryFile: vi.fn(),
    onRequestAccessibilityPermission: vi.fn(),
    onRequestMicrophonePermission: vi.fn(),
    onRequestScreenRecordingPermission: vi.fn(),
    onVerifyModel: vi.fn(),
    onDownloadModel: vi.fn(),
    onCancelModelDownload: vi.fn(),
    onDeleteModel: vi.fn(),
    onSaveOpenRouterApiKey: vi.fn(),
    onDeleteOpenRouterApiKey: vi.fn(),
    onSaveOpenAiApiKey: vi.fn(),
    onDeleteOpenAiApiKey: vi.fn(),
    onSaveSonioxApiKey: vi.fn(),
    onDeleteSonioxApiKey: vi.fn(),
    onSaveCustomEndpoint: vi.fn(),
    onDeleteCustomEndpoint: vi.fn(),
    onSaveChatEndpoint: vi.fn(),
    onDeleteChatEndpoint: vi.fn(),
  };
}

describe("SettingsPage interactions", () => {
  it("retains a failed credential draft and clears it only after a successful retry", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error("Secret store unavailable"))
      .mockResolvedValueOnce(undefined);
    actions.onSaveOpenRouterApiKey = save;
    render(
      <SettingsPage
        section="integrations"
        onSectionChange={() => {}}
        snapshot={mockSnapshot()}
        actions={actions}
      />,
    );
    const input = screen.getByLabelText(
      "OpenRouter API Key",
    ) as HTMLInputElement;
    const row = input.closest(".settings-row") as HTMLElement;
    await user.type(input, "test-secret");
    await user.click(within(row).getByRole("button", { name: /Save/ }));
    expect(await screen.findByText("Secret store unavailable")).toBeTruthy();
    expect(input.value).toBe("test-secret");
    await user.click(within(row).getByRole("button", { name: /Save/ }));
    await waitFor(() => expect(input.value).toBe(""));
    expect(save).toHaveBeenCalledTimes(2);
  });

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

  it("routes app-list permissions to System Settings and keeps Microphone native", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.system_audio_enabled = true;
    snapshot.permissions.accessibility = {
      status: "not_determined",
      label: "Needs access",
      detail: "WakeNote needs Accessibility access.",
      can_request: true,
      can_open_settings: true,
    };
    snapshot.permissions.microphone = {
      status: "not_determined",
      label: "Not requested",
      detail: "WakeNote needs microphone access.",
      can_request: true,
      can_open_settings: false,
    };
    snapshot.permissions.screen_recording = {
      status: "not_determined",
      label: "Needs access",
      detail: "WakeNote needs Screen Recording access.",
      can_request: false,
      can_open_settings: true,
    };

    const view = render(
      <SettingsPage
        section="audio"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    function permissionRow(label: string): HTMLElement {
      const row = screen
        .getByText(label)
        .closest<HTMLElement>('[role="group"]');
      if (!row) {
        throw new Error(`${label} permission row not found`);
      }
      return row;
    }

    await user.click(
      within(permissionRow("Accessibility Permission")).getByRole("button", {
        name: "Open System Settings",
      }),
    );
    await user.click(
      within(permissionRow("Microphone Permission")).getByRole("button", {
        name: "Allow Microphone",
      }),
    );
    await user.click(
      within(permissionRow("Screen Recording Permission")).getByRole("button", {
        name: "Open System Settings",
      }),
    );

    expect(actions.onRequestAccessibilityPermission).toHaveBeenCalledOnce();
    expect(actions.onRequestMicrophonePermission).toHaveBeenCalledOnce();
    expect(actions.onRequestScreenRecordingPermission).toHaveBeenCalledOnce();

    snapshot.permissions.accessibility.status = "granted";
    snapshot.permissions.microphone.status = "granted";
    snapshot.permissions.screen_recording.status = "granted";
    view.rerender(
      <SettingsPage
        section="audio"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    expect(
      within(permissionRow("Accessibility Permission")).queryByRole("button"),
    ).toBeNull();
    expect(
      within(permissionRow("Microphone Permission")).queryByRole("button"),
    ).toBeNull();
    expect(
      within(permissionRow("Screen Recording Permission")).queryByRole(
        "button",
      ),
    ).toBeNull();
  });

  it("connects the selected settings tab to an existing tab panel", () => {
    render(
      <SettingsPage
        section="models"
        onSectionChange={() => {}}
        snapshot={mockSnapshot()}
        actions={makeActions()}
      />,
    );

    const tab = screen.getByRole("tab", { name: "Models" });
    const panelId = tab.getAttribute("aria-controls");
    expect(panelId).toBeTruthy();
    expect(document.getElementById(panelId!)).toBe(
      screen.getByRole("tabpanel"),
    );
  });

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

  it("keeps a controlled active tab visible inside the compact tab scroller", () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });

    render(
      <SettingsPage
        section="advanced"
        onSectionChange={() => {}}
        snapshot={mockSnapshot()}
        actions={makeActions()}
      />,
    );

    expect(scrollIntoView).toHaveBeenCalledWith({
      block: "nearest",
      inline: "nearest",
    });
  });

  it("reports settings tab changes through the controlled section contract", async () => {
    const onSectionChange = vi.fn();
    render(
      <SettingsPage
        section="general"
        onSectionChange={onSectionChange}
        snapshot={mockSnapshot()}
        actions={makeActions()}
      />,
    );

    await userEvent.click(screen.getByRole("tab", { name: "Audio" }));
    expect(onSectionChange).toHaveBeenCalledWith("audio");
  });

  it("preserves the exact General patch key", async () => {
    const actions = makeActions();
    render(
      <SettingsPage
        section="general"
        onSectionChange={() => {}}
        snapshot={mockSnapshot()}
        actions={actions}
      />,
    );

    await userEvent.click(
      screen.getByRole("switch", { name: "Launch at login" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({ launch_at_login: true });
  });

  it("offers separate Merge Audio and Priority Audio modes", async () => {
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.capture_microphones = [
      { id: "input-1-wired", label: "Wired" },
      { id: "input-2-wireless", label: "Wireless" },
    ];
    render(
      <SettingsPage
        section="audio"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    const processing = screen.getByRole("combobox", {
      name: "Microphone processing",
    });
    expect(processing.textContent).toContain("Merge Audio");

    await userEvent.click(processing);
    expect(
      screen.getByRole("option", { name: "Separated Audio" }),
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole("option", { name: "Priority Audio" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({
      merge_microphone_inputs: false,
      priority_microphone_inputs: true,
    });
  });

  it("allows selecting the same physical microphone as Secondary", async () => {
    const snapshot = mockSnapshot();
    snapshot.settings.capture_microphones = [
      { id: "default", label: "System Default", core_audio_uid: "built-in" },
    ];
    snapshot.microphones = [
      {
        id: "default",
        label: "System Default",
        core_audio_uid: "built-in",
        available: true,
        fallback: false,
      },
      {
        id: "internal",
        label: "Built-in microphone",
        core_audio_uid: "built-in",
        available: true,
        fallback: false,
      },
      {
        id: "usb",
        label: "USB microphone",
        core_audio_uid: "usb",
        available: true,
        fallback: false,
      },
    ];
    const actions = makeActions();
    render(
      <SettingsPage
        section="audio"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );
    await userEvent.click(
      screen.getByRole("combobox", { name: "Secondary microphone" }),
    );
    expect(
      screen.getByRole("option", { name: "Built-in microphone" }),
    ).toBeTruthy();
    expect(screen.getByRole("option", { name: "USB microphone" })).toBeTruthy();
    await userEvent.click(
      screen.getByRole("option", { name: "Built-in microphone" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({
      capture_microphones: [
        { id: "default", label: "System Default", core_audio_uid: "built-in" },
        {
          id: "internal",
          label: "Built-in microphone",
          core_audio_uid: "built-in",
        },
      ],
    });
  });

  it("offers System Default for the Secondary microphone", async () => {
    const snapshot = mockSnapshot();
    snapshot.settings.capture_microphones = [
      { id: "usb", label: "USB microphone", core_audio_uid: "usb" },
    ];
    snapshot.microphones = [
      {
        id: "default",
        label: "System Default",
        core_audio_uid: "built-in",
        available: true,
        fallback: false,
      },
      {
        id: "usb",
        label: "USB microphone",
        core_audio_uid: "usb",
        available: true,
        fallback: false,
      },
    ];
    const actions = makeActions();
    render(
      <SettingsPage
        section="audio"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );
    await userEvent.click(
      screen.getByRole("combobox", { name: "Secondary microphone" }),
    );
    await userEvent.click(screen.getByRole("option", { name: "System Default" }));
    expect(actions.onPatch).toHaveBeenCalledWith({
      capture_microphones: [
        { id: "usb", label: "USB microphone", core_audio_uid: "usb" },
        { id: "default", label: "System Default", core_audio_uid: "built-in" },
      ],
    });
  });

  it("lets both microphone slots follow System Default", async () => {
    const snapshot = mockSnapshot();
    snapshot.settings.capture_microphones = [
      { id: "default", label: "System Default", core_audio_uid: "built-in" },
      { id: "default", label: "System Default", core_audio_uid: "built-in" },
    ];
    snapshot.microphones = [
      {
        id: "default",
        label: "System Default",
        core_audio_uid: "built-in",
        available: true,
        fallback: false,
      },
    ];
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <SettingsPage
        section="audio"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={makeActions()}
      />,
    );

    expect(
      screen.getByRole("combobox", { name: "Primary microphone" }).textContent,
    ).toContain("System Default");
    expect(
      screen.getByRole("combobox", { name: "Secondary microphone" }).textContent,
    ).toContain("System Default");
    expect(
      errors.mock.calls.some((call) => String(call[0]).includes("same key")),
    ).toBe(false);
    errors.mockRestore();
  });

  it("enables digital voice leveling by default and explains manual input volume", async () => {
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.microphone_input_levels[0] = {
      ...snapshot.microphone_input_levels[0],
      writable: false,
    };
    render(
      <SettingsPage
        section="audio"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    const autoLevel = screen.getByRole("switch", {
      name: "Voice-aware Auto Level",
    });
    expect(autoLevel.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByText("Read-only")).not.toBeNull();
    expect(
      screen.queryByText(
        "Detect speech locally and raise quiet voices without changing the macOS input volume.",
      ),
    ).not.toBeNull();

    await userEvent.click(autoLevel);
    expect(actions.onPatch).toHaveBeenCalledWith({
      voice_auto_level_enabled: false,
    });
  });

  it("preserves the advanced auto-type patch key", async () => {
    const actions = makeActions();
    render(
      <SettingsPage
        section="advanced"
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
        section="advanced"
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
        section="advanced"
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
      screen.getByRole("combobox", { name: "Dictation writing style" })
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

  it.each([
    ["integrations", "Auto-process transcriptions", "transcription"],
    ["integrations", "Auto-process dictation", "dictation"],
    ["dictation", "Auto-process dictation", "dictation"],
  ] as const)(
    "toggles %s › %s without touching the saved style",
    async (section, name, scope) => {
      const snapshot = mockSnapshot();
      snapshot.openrouter_key_configured = false;
      snapshot.settings.dictation_style = "formal";
      const actions = makeActions();
      const key = `${scope}_post_processing_enabled` as const;
      const page = () => (
        <SettingsPage
          section={section}
          onSectionChange={() => {}}
          snapshot={{ ...snapshot, settings: { ...snapshot.settings } }}
          actions={actions}
        />
      );
      const { rerender } = render(page());
      const toggle = () => screen.getByRole("switch", { name });
      expect(toggle().getAttribute("aria-checked")).toBe("false");
      expect(screen.queryByText(/Automatic editing is on/)).toBeNull();

      await userEvent.click(toggle());
      expect(actions.onPatch).toHaveBeenCalledExactlyOnceWith({ [key]: true });

      snapshot.settings[key] = true;
      rerender(page());
      expect(toggle().getAttribute("aria-checked")).toBe("true");
      if (section === "integrations") {
        expect(screen.getByText(/Automatic editing is on/)).toBeTruthy();
      }

      await userEvent.click(toggle());
      expect(actions.onPatch).toHaveBeenLastCalledWith({ [key]: false });
      expect(snapshot.settings.dictation_style).toBe("formal");
    },
  );

  it("uses shared multiple language hints for Soniox transcription and dictation", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.selected_model = "soniox-async-v5";
    snapshot.settings.dictation_model = "soniox-realtime-v5";
    snapshot.settings.dictation_enabled = true;
    const { rerender } = render(
      <SettingsPage
        section="audio"
        snapshot={snapshot}
        actions={actions}
        onSectionChange={() => {}}
      />,
    );
    expect(
      screen.queryByRole("combobox", { name: "Transcription Language" }),
    ).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Transcription language hints" }),
    );
    await user.click(
      screen.getByRole("menuitemcheckbox", { name: "Japanese" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({
      transcription_language_hints: ["en", "ko", "ja"],
    });
    await user.keyboard("{Escape}");
    rerender(
      <SettingsPage
        section="dictation"
        snapshot={snapshot}
        actions={actions}
        onSectionChange={() => {}}
      />,
    );
    expect(
      screen.queryByRole("combobox", { name: "Dictation language" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Dictation language hints" })
        .textContent,
    ).toBe("English, Korean");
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

  it("defaults transcript translation to Not set and disables it when the target is cleared", async () => {
    const user = userEvent.setup();
    const snapshot = mockSnapshot();
    const actions = makeActions();
    const { rerender } = render(
      <SettingsPage
        section="audio"
        snapshot={snapshot}
        actions={actions}
        onSectionChange={() => {}}
      />,
    );
    const target = () =>
      screen.getByRole("combobox", {
        name: "Transcripts translation language",
      });
    const toggle = () =>
      screen.getByRole("switch", { name: "Translate transcripts" });
    expect(target().textContent).toBe("Not set");
    expect(toggle().hasAttribute("disabled")).toBe(true);
    await user.click(target());
    await user.click(screen.getByRole("option", { name: "Japanese" }));
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      transcription_translation_language: "ja",
    });
    snapshot.settings.transcription_translation_language = "ja";
    rerender(
      <SettingsPage
        section="audio"
        snapshot={snapshot}
        actions={actions}
        onSectionChange={() => {}}
      />,
    );
    expect(toggle().hasAttribute("disabled")).toBe(false);
    await user.click(toggle());
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      transcription_translation_enabled: true,
    });
    snapshot.settings.transcription_translation_enabled = true;
    rerender(
      <SettingsPage
        section="audio"
        snapshot={snapshot}
        actions={actions}
        onSectionChange={() => {}}
      />,
    );
    await user.click(target());
    await user.click(screen.getByRole("option", { name: "Not set" }));
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      transcription_translation_language: null,
      transcription_translation_enabled: false,
    });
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

  it("consolidates and manages all external AI credentials independently", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.openrouter_key_configured = true;
    snapshot.openai_key_configured = true;
    snapshot.soniox_key_configured = true;

    render(
      <SettingsPage
        section="integrations"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    const credentialCard = screen
      .getByText("External AI API keys")
      .closest('[data-slot="card"]');
    if (!(credentialCard instanceof HTMLElement)) {
      throw new Error("External AI API keys card not found");
    }

    const credentialRow = (label: string) => {
      const row = within(credentialCard)
        .getByLabelText(label)
        .closest(".settings-row");
      if (!(row instanceof HTMLElement))
        throw new Error(`${label} row not found`);
      return row;
    };
    const openRouterRow = credentialRow("OpenRouter API Key");
    const openAiRow = credentialRow("OpenAI API Key");
    const sonioxRow = credentialRow("Soniox API Key");

    await user.type(
      within(openRouterRow).getByLabelText("OpenRouter API Key"),
      "sk-or-test",
    );
    await user.click(
      within(openRouterRow).getByRole("button", { name: /Save/ }),
    );
    expect(actions.onSaveOpenRouterApiKey).toHaveBeenCalledWith("sk-or-test");
    await user.click(
      within(openRouterRow).getByRole("button", { name: /Delete/ }),
    );
    expect(actions.onDeleteOpenRouterApiKey).toHaveBeenCalledOnce();

    await user.type(
      within(openAiRow).getByLabelText("OpenAI API Key"),
      "sk-openai-test",
    );
    await user.click(within(openAiRow).getByRole("button", { name: /Save/ }));
    expect(actions.onSaveOpenAiApiKey).toHaveBeenCalledWith("sk-openai-test");
    await user.click(within(openAiRow).getByRole("button", { name: /Delete/ }));
    expect(actions.onDeleteOpenAiApiKey).toHaveBeenCalledOnce();

    await user.type(
      within(sonioxRow).getByLabelText("Soniox API Key"),
      "soniox-test",
    );
    await user.click(within(sonioxRow).getByRole("button", { name: /Save/ }));
    expect(actions.onSaveSonioxApiKey).toHaveBeenCalledWith("soniox-test");
    await user.click(within(sonioxRow).getByRole("button", { name: /Delete/ }));
    expect(actions.onDeleteSonioxApiKey).toHaveBeenCalledOnce();

    expect(screen.getByText("Reports")).toBeTruthy();
  });

  it("saves the chat server separately and selects providers independently", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.openrouter_key_configured = true;
    snapshot.settings.detailed_report_provider = "custom";
    render(
      <SettingsPage
        section="integrations"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    // A selected server that is not saved warns instead of falling back.
    expect(screen.getByRole("alert").textContent).toContain(
      "Detailed report provider: Add an OpenAI-compatible chat server",
    );
    const baseUrl = screen.getByLabelText(
      "OpenAI-compatible chat server Base URL",
    );
    await user.type(baseUrl, "https://chat.example.com/v1");
    await user.type(
      screen.getByLabelText("OpenAI-compatible chat server Model"),
      "chat-model",
    );
    await user.click(
      within(baseUrl.closest(".settings-row") as HTMLElement).getByRole(
        "button",
        { name: /Save/ },
      ),
    );
    expect(actions.onSaveChatEndpoint).toHaveBeenCalledWith({
      baseUrl: "https://chat.example.com/v1",
      model: "chat-model",
      apiKey: "",
    });
    expect(actions.onSaveCustomEndpoint).not.toHaveBeenCalled();

    for (const [label, key] of [
      ["Text processing provider", "text_transform_provider"],
      ["Summary provider", "summary_provider"],
    ]) {
      await user.click(screen.getByRole("combobox", { name: label }));
      await user.click(screen.getByRole("option", { name: "Chat server" }));
      expect(actions.onPatch).toHaveBeenLastCalledWith({ [key]: "custom" });
    }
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

  function renderEndpoint(
    saved: AppSnapshot["custom_endpoint"] = null,
    actions = makeActions(),
  ) {
    const page = (custom_endpoint: AppSnapshot["custom_endpoint"]) => (
      <SettingsPage
        section="integrations"
        onSectionChange={() => {}}
        snapshot={{ ...mockSnapshot(), custom_endpoint }}
        actions={actions}
      />
    );
    const view = render(page(saved));
    const field = (name: string) =>
      screen.getByLabelText(
        `OpenAI-compatible endpoint ${name}`,
      ) as HTMLInputElement;
    const baseUrl = field("Base URL");
    const row = within(baseUrl.closest(".settings-row") as HTMLElement);
    return {
      actions,
      baseUrl,
      model: field("Model"),
      apiKey: field("API key"),
      row,
      save: row.getByRole("button", { name: /Save/ }) as HTMLButtonElement,
      remove: row.getByRole("button", { name: /Delete/ }) as HTMLButtonElement,
      poll: (next: AppSnapshot["custom_endpoint"]) => view.rerender(page(next)),
    };
  }

  const savedEndpoint = {
    base_url: "https://api.example.com/v1",
    model: "whisper-1",
    api_key_configured: true,
  };

  it.each(["", "endpoint-secret"])(
    "saves a custom endpoint with API key %j",
    async (key) => {
      const user = userEvent.setup();
      const endpoint = renderEndpoint();
      expect(endpoint.row.getByText("Endpoint not set")).toBeTruthy();
      await user.type(endpoint.baseUrl, "https://api.example.com/v1");
      expect(endpoint.save.disabled).toBe(true);
      await user.type(endpoint.model, "whisper-1");
      if (key) await user.type(endpoint.apiKey, key);
      await user.click(endpoint.save);
      expect(endpoint.actions.onSaveCustomEndpoint).toHaveBeenCalledWith({
        baseUrl: "https://api.example.com/v1",
        model: "whisper-1",
        apiKey: key,
      });
      await waitFor(() => expect(endpoint.apiKey.value).toBe(""));
      endpoint.poll({ ...savedEndpoint, api_key_configured: Boolean(key) });
      expect(endpoint.baseUrl.value).toBe("https://api.example.com/v1");
      expect(endpoint.model.value).toBe("whisper-1");
      expect(
        endpoint.row.getByText(
          `Endpoint saved · ${key ? "API key saved" : "no API key"}`,
        ),
      ).toBeTruthy();
    },
  );

  it("keeps endpoint edits across polling and a failed save", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    actions.onSaveCustomEndpoint = vi
      .fn()
      .mockRejectedValue("Base URL is not reachable");
    const endpoint = renderEndpoint(savedEndpoint, actions);
    expect(endpoint.baseUrl.value).toBe("https://api.example.com/v1");
    expect(endpoint.model.value).toBe("whisper-1");
    expect(endpoint.apiKey.value).toBe("");

    await user.clear(endpoint.model);
    await user.type(endpoint.model, "other-model");
    await user.type(endpoint.apiKey, "endpoint-secret");
    endpoint.poll({ ...savedEndpoint });
    expect(endpoint.model.value).toBe("other-model");
    await user.click(endpoint.save);

    expect((await endpoint.row.findByRole("alert")).textContent).toBe(
      "Base URL is not reachable",
    );
    expect(endpoint.baseUrl.value).toBe("https://api.example.com/v1");
    expect(endpoint.model.value).toBe("other-model");
    expect(endpoint.apiKey.value).toBe("endpoint-secret");
  });

  it("deletes a custom endpoint and clears its inputs", async () => {
    const user = userEvent.setup();
    const endpoint = renderEndpoint(savedEndpoint);
    await user.type(endpoint.apiKey, "endpoint-secret");
    await user.click(endpoint.remove);
    expect(endpoint.actions.onDeleteCustomEndpoint).toHaveBeenCalledOnce();
    await waitFor(() => expect(endpoint.apiKey.value).toBe(""));
    endpoint.poll(null);
    expect(endpoint.baseUrl.value).toBe("");
    expect(endpoint.model.value).toBe("");
    expect(endpoint.remove.disabled).toBe(true);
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

  it("sets the primary macOS input volume up to 100% through its dedicated action", async () => {
    const user = userEvent.setup();
    const snapshot = mockSnapshot();
    snapshot.settings.capture_microphones.push({
      id: "secondary",
      label: "Desk Mic",
    });
    snapshot.microphone_input_levels[0].volume_percent = 63;
    const actions = makeActions();

    render(
      <SettingsPage
        section="audio"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    const slider = screen.getByRole("slider", { name: "Primary Input Volume" });
    expect(slider.getAttribute("aria-valuenow")).toBe("63");
    slider.focus();
    await user.keyboard("{ArrowRight}");
    expect(actions.onSetMicrophoneInputVolume).toHaveBeenCalledWith(
      "default",
      64,
    );
    await user.keyboard("{End}");
    expect(actions.onSetMicrophoneInputVolume).toHaveBeenLastCalledWith(
      "default",
      100,
    );
    expect(actions.onPatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ mic_input_volume_percent: expect.anything() }),
    );
  });

  it("labels independent microphone rows and disables unsupported hardware volume", () => {
    const snapshot = mockSnapshot();
    snapshot.settings.capture_microphones = [
      { id: "primary", label: "Studio Mic" },
      { id: "secondary", label: "Desk Mic" },
    ];
    snapshot.microphone_input_levels = [
      {
        device_id: "primary",
        label: "Studio Mic",
        volume_percent: 48,
        writable: false,
        available: true,
        error: null,
      },
      {
        device_id: "secondary",
        label: "Desk Mic",
        volume_percent: null,
        writable: false,
        available: false,
        error: "microphone device is unavailable: Desk Mic",
      },
    ];

    render(
      <SettingsPage
        section="audio"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={makeActions()}
      />,
    );

    const primary = screen.getByRole("slider", {
      name: "Primary Input Volume",
    });
    const secondary = screen.getByRole("slider", {
      name: "Secondary Input Volume",
    });
    expect(primary.getAttribute("aria-disabled")).toBe("true");
    expect(secondary.getAttribute("aria-disabled")).toBe("true");
    expect(screen.queryByText("Read-only")).not.toBeNull();
    expect(screen.queryByText("Unavailable")).not.toBeNull();
  });

  it("keeps later Audio controls mounted when system sources are removed", () => {
    ControlledResizeObserver.instances = [];
    const frames = new ControlledAnimationFrames();
    vi.stubGlobal("ResizeObserver", ControlledResizeObserver);
    vi.stubGlobal("requestAnimationFrame", frames.request);
    vi.stubGlobal("cancelAnimationFrame", frames.cancel);

    const actions = makeActions();
    const enabled = mockSnapshot();
    enabled.settings.system_audio_enabled = true;
    const { container, rerender } = render(
      <SettingsPage
        section="audio"
        onSectionChange={() => {}}
        snapshot={enabled}
        actions={actions}
      />,
    );

    const grid = container.querySelector<HTMLElement>(
      '[data-slot="settings-grid"]',
    );
    if (!grid) {
      throw new Error("Audio settings grid not found");
    }
    grid.style.setProperty("--masonry-row-size", "1px");
    grid.style.setProperty("--masonry-card-gap", "12px");
    const enabledCards = directSettingsCards(grid);
    for (const card of enabledCards) {
      vi.spyOn(card, "getBoundingClientRect").mockReturnValue(rect(100));
    }

    expect(enabledCards).toHaveLength(5);
    expect(screen.getByText("Recognized system sources")).toBeTruthy();
    expect(screen.getByText("Chunk timing")).toBeTruthy();
    const initialInstances = new Set(ControlledResizeObserver.instances);
    const initialGridObservers = ControlledResizeObserver.instances.filter(
      (observer) =>
        observer.observe.mock.calls.some(([target]) => target === grid),
    );
    expect(initialGridObservers).toHaveLength(1);
    const initialObserver = initialGridObservers[0];
    expect(initialObserver.observe).toHaveBeenCalledTimes(6);
    expect(
      new Set(initialObserver.observe.mock.calls.map(([target]) => target)),
    ).toEqual(new Set([grid, ...enabledCards]));
    expect(frames.callbacks.size).toBe(1);
    expect(frames.request).toHaveBeenCalledOnce();

    act(() => frames.flush());

    expect(grid.dataset.masonryReady).toBe("true");
    for (const card of enabledCards) {
      expect(card.style.gridRowEnd).toBe("span 112");
    }

    const disabled = mockSnapshot();
    disabled.settings.system_audio_enabled = false;
    rerender(
      <SettingsPage
        section="audio"
        onSectionChange={() => {}}
        snapshot={disabled}
        actions={actions}
      />,
    );

    const currentGrid = container.querySelector<HTMLElement>(
      '[data-slot="settings-grid"]',
    );
    expect(currentGrid).toBe(grid);
    const remainingCards = directSettingsCards(grid);

    expect(remainingCards).toHaveLength(4);
    expect(screen.queryByText("Recognized system sources")).toBeNull();
    expect(screen.getByText("Chunk timing")).toBeTruthy();
    expect(initialObserver.disconnect).toHaveBeenCalledOnce();
    const replacementGridObservers = ControlledResizeObserver.instances.filter(
      (observer) =>
        !initialInstances.has(observer) &&
        observer.observe.mock.calls.some(([target]) => target === grid),
    );
    expect(replacementGridObservers).toHaveLength(1);
    const replacementObserver = replacementGridObservers[0];
    expect(replacementObserver.observe).toHaveBeenCalledTimes(5);
    expect(
      new Set(replacementObserver.observe.mock.calls.map(([target]) => target)),
    ).toEqual(new Set([grid, ...remainingCards]));
    expect(frames.callbacks.size).toBe(1);
    expect(frames.request).toHaveBeenCalledTimes(2);
    expect(grid.dataset.masonryReady).toBeUndefined();

    act(() => frames.flush());

    expect(grid.dataset.masonryReady).toBe("true");
    for (const card of remainingCards) {
      expect(card.style.gridRowEnd).toBe("span 112");
    }
  });
});
