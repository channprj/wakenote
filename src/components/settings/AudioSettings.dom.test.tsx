// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import {
  installSettingsDom,
  makeActions,
  SettingsHarness as SettingsPage,
} from "@/test-fixtures/settings-harness";

installSettingsDom();

describe("Audio settings", () => {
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
    await userEvent.click(
      screen.getByRole("option", { name: "System Default" }),
    );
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
      screen.getByRole("combobox", { name: "Secondary microphone" })
        .textContent,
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
    const actions = makeActions();
    const page = (system_audio_enabled: boolean) => {
      const snapshot = mockSnapshot();
      snapshot.settings.system_audio_enabled = system_audio_enabled;
      return (
        <SettingsPage section="audio" snapshot={snapshot} actions={actions} />
      );
    };
    const { rerender } = render(page(true));
    const timing = screen.getByText("Chunk timing");
    expect(screen.getByText("Recognized system sources")).toBeTruthy();

    rerender(page(false));
    expect(screen.queryByText("Recognized system sources")).toBeNull();
    expect(screen.getByText("Chunk timing")).toBe(timing);
  });
});
