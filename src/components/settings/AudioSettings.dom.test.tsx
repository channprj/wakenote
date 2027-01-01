// @vitest-environment jsdom

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { settingId } from "@/components/settings/setting-id";
import type { SettingsActions } from "@/components/settings/types";
import { setLanguage } from "@/i18n";
import { mockSnapshot } from "@/lib/app-state";
import { publishLiveLevels } from "@/lib/live-levels";
import { resetRecordingSettingsPatch } from "@/lib/recording-settings";
import type { AppSnapshot } from "@/lib/types";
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
        .closest<HTMLElement>('[data-slot="setting-row"]');
      if (!row) {
        throw new Error(`${label} permission row not found`);
      }
      return row;
    }

    await user.click(
      within(permissionRow("Accessibility permission")).getByRole("button", {
        name: "Open System Settings",
      }),
    );
    await user.click(
      within(permissionRow("Microphone permission")).getByRole("button", {
        name: "Allow Microphone",
      }),
    );
    await user.click(
      within(permissionRow("Screen Recording permission")).getByRole("button", {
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

    expect(screen.queryByText("Microphone permission")).toBeNull();
    expect(
      screen.getByText(
        "Microphone, Accessibility, and Screen Recording are allowed.",
      ),
    ).toBeTruthy();
  });

  it("records two microphones blended, separate, or by priority", async () => {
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
    expect(processing.textContent).toContain("Blend both");

    await userEvent.click(processing);
    expect(screen.getByRole("option", { name: "Keep separate" })).toBeTruthy();
    await userEvent.click(
      screen.getByRole("option", { name: "Use the clearest" }),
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

  it("names the default microphone in the language of the app", () => {
    setLanguage("ko");
    render(
      <SettingsPage
        section="audio"
        onSectionChange={() => {}}
        snapshot={mockSnapshot()}
        actions={makeActions()}
      />,
    );
    const shown = screen.getByRole("combobox", {
      name: "기본 마이크",
    }).textContent;
    act(() => setLanguage("en"));
    expect(shown).toBe("시스템 기본값");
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
      name: "Voice-aware auto level",
    });
    expect(autoLevel.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByText("Read-only")).not.toBeNull();
    expect(
      screen.queryByText(
        "Raises quiet voices in the recording. The macOS input volume stays as it is.",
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

    const slider = screen.getByRole("slider", { name: "Primary input volume" });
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
      name: "Primary input volume",
    });
    const secondary = screen.getByRole("slider", {
      name: "Secondary input volume",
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
    const timing = screen.getByText("Recording timing");
    expect(screen.getByText("Auto capture Google Meet")).toBeTruthy();

    rerender(page(false));
    expect(screen.queryByText("Auto capture Google Meet")).toBeNull();
    expect(screen.getByText("Recording timing")).toBe(timing);
  });

  it("saves a reconnected microphone once, even when saving fails", async () => {
    const saved = {
      ...mockSnapshot().settings,
      capture_microphones: [{ id: "usb-old", label: "Desk Mic" }],
    };
    const attempts = vi.fn();
    function FailingApp() {
      const [settings, setSettings] = useState(saved);
      const snapshot = {
        ...mockSnapshot(),
        settings,
        microphones: [
          {
            id: "usb-new",
            label: "Desk Mic",
            available: true,
            fallback: false,
          },
        ],
      };
      const actions = {
        ...makeActions(),
        // Shows the change, then takes it back, like the app after a failure.
        onPatch: async (patch: object) => {
          attempts(patch);
          setSettings((current) => ({ ...current, ...patch }));
          await Promise.resolve();
          setSettings({ ...saved });
        },
      };
      return (
        <SettingsPage section="audio" snapshot={snapshot} actions={actions} />
      );
    }
    render(<FailingApp />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    expect(attempts).toHaveBeenCalledExactlyOnceWith({
      capture_microphones: [{ id: "usb-new", label: "Desk Mic" }],
    });
  });

  it("moves the meters with the live level without a new snapshot", () => {
    const snapshot = liveSnapshot();
    render(
      <SettingsPage
        section="audio"
        snapshot={snapshot}
        actions={makeActions()}
      />,
    );
    const meter = () =>
      screen
        .getByRole("meter", { name: "Primary microphone level" })
        .getAttribute("aria-valuenow");
    act(() => publishLiveLevels(levels(-30)));
    expect(meter()).toBe("-30");
    act(() => publishLiveLevels(levels(-20)));
    expect(meter()).toBe("-20");
    expect(screen.getByText("−20 dBFS")).toBeTruthy();
    act(() => publishLiveLevels(null));
  });

  it("explains a missing microphone in its own row", () => {
    const snapshot = mockSnapshot();
    snapshot.settings.capture_microphones = [{ id: "usb", label: "Desk Mic" }];
    render(
      <SettingsPage
        section="audio"
        snapshot={snapshot}
        actions={makeActions()}
      />,
    );
    expect(
      screen.getByText("Not connected. WakeNote waits for this microphone."),
    ).toBeTruthy();
  });

  it("resets the threshold and timing only after confirmation", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    const page = () => (
      <SettingsPage section="audio" snapshot={snapshot} actions={actions} />
    );
    const { rerender } = render(page());
    await user.click(screen.getByRole("button", { name: /Recording timing/ }));
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Reset" }).disabled,
    ).toBe(true);

    snapshot.settings.attack_ms = 900;
    rerender(page());
    await user.click(screen.getByRole("button", { name: "Reset" }));
    expect(actions.onPatch).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Reset values" }));
    expect(actions.onPatch).toHaveBeenCalledExactlyOnceWith(
      resetRecordingSettingsPatch(),
    );
    // The button is off at the defaults. The row keeps the keyboard's place.
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-setting")).toBe(
        settingId("Reset to defaults"),
      ),
    );
  });

  it("names each timing value by what it does", () => {
    render(
      <SettingsPage
        section="audio"
        snapshot={mockSnapshot()}
        actions={makeActions()}
      />,
    );
    for (const name of [
      "Start after speech of",
      "End after silence of",
      "Keep before the start",
      "Silence added at the start",
      "Keep after the end",
      "Shortest recording",
      "Longest recording",
    ]) {
      screen.getByRole("slider", { name, hidden: true });
    }
  });

  it("saves the longest recording in milliseconds", () => {
    const actions = makeActions();
    render(
      <SettingsPage
        section="audio"
        snapshot={mockSnapshot()}
        actions={actions}
      />,
    );
    const slider = screen.getByRole("slider", {
      name: "Longest recording",
      hidden: true,
    });
    expect(slider.getAttribute("aria-valuenow")).toBe("180");
    fireEvent.keyDown(slider, { key: "End" });
    expect(actions.onPatch).toHaveBeenCalledWith({ max_chunk_ms: 900_000 });
  });

  it("moves the threshold with the keyboard", () => {
    const actions = makeActions();
    render(
      <SettingsPage
        section="audio"
        snapshot={mockSnapshot()}
        actions={actions}
      />,
    );
    fireEvent.keyDown(screen.getByRole("slider", { name: "Threshold" }), {
      key: "ArrowRight",
    });
    expect(actions.onPatch).toHaveBeenCalledWith({ threshold_dbfs: -39 });
  });
});

describe("Auto calibration", () => {
  afterEach(() => {
    vi.useRealTimers();
    publishLiveLevels(null);
  });

  const page = (snapshot: AppSnapshot, actions: SettingsActions) => (
    <SettingsPage section="audio" snapshot={snapshot} actions={actions} />
  );
  const calibrate = () =>
    fireEvent.click(screen.getByRole("button", { name: "Calibrate" }));

  it("applies the suggested threshold after ten seconds", () => {
    vi.useFakeTimers();
    const actions = makeActions();
    render(page(liveSnapshot(), actions));
    act(() => publishLiveLevels(levels(-30)));
    calibrate();
    act(() => void vi.advanceTimersByTime(9_500));
    expect(actions.onPatch).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1_000));
    expect(actions.onPatch).toHaveBeenCalledExactlyOnceWith({
      threshold_dbfs: -46,
      calibration_completed: true,
    });
  });

  it("keeps the threshold when input stops while measuring", () => {
    vi.useFakeTimers();
    const actions = makeActions();
    const { rerender } = render(page(liveSnapshot(), actions));
    calibrate();
    act(() => void vi.advanceTimersByTime(4_000));
    rerender(page(mockSnapshot(), actions));
    act(() => void vi.advanceTimersByTime(20_000));

    expect(actions.onPatch).not.toHaveBeenCalled();
    expect(
      screen.getByText("Input stopped, so the threshold did not change."),
    ).toBeTruthy();
  });

  it("keeps the threshold when the microphone sent no sound", () => {
    vi.useFakeTimers();
    const actions = makeActions();
    render(page(liveSnapshot(), actions));
    calibrate();
    act(() => void vi.advanceTimersByTime(11_000));

    expect(actions.onPatch).not.toHaveBeenCalled();
    expect(screen.getByText(/No sound came from the microphone/)).toBeTruthy();
  });

  it("says why it cannot start while input is off", () => {
    render(page(mockSnapshot(), makeActions()));
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Calibrate" })
        .disabled,
    ).toBe(true);
    expect(screen.getByText(/Start input first\./)).toBeTruthy();
  });
});

function liveSnapshot(): AppSnapshot {
  const snapshot = mockSnapshot();
  snapshot.status.live_input_active = true;
  snapshot.status.microphone_captures[0].active = true;
  return snapshot;
}

function levels(current_dbfs: number) {
  const level = {
    current_dbfs,
    peak_dbfs: -10,
    noise_floor_dbfs: -58,
    suggested_threshold_dbfs: -46,
  };
  return {
    level,
    microphone_captures: liveSnapshot().status.microphone_captures.map(
      (capture) => ({ ...capture, level }),
    ),
  };
}
