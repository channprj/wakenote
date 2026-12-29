// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";

const mocks = vi.hoisted(() => ({
  startSourceCapture: vi.fn(),
  stopSourceCapture: vi.fn(),
  loadRecognizedSources: vi.fn(),
  loadSourceCaptureStatus: vi.fn(),
}));

vi.mock("@/lib/tauri-client", () => mocks);

import { SystemAudioSettings } from "./SystemAudioSettings";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.loadRecognizedSources.mockResolvedValue([]);
  mocks.loadSourceCaptureStatus.mockResolvedValue(status(false));
});

const status = (capturing: boolean) => ({
  detected: { source_id: "meet", label: "Google Meet", app_name: "Chrome" },
  capturing,
});

afterEach(cleanup);

describe("SystemAudioSettings permission preflight", () => {
  it("gates Resume capture on the Screen Recording preflight", async () => {
    for (const granted of [false, true]) {
      cleanup();
      mocks.startSourceCapture.mockReset();
      if (granted) {
        mocks.startSourceCapture.mockResolvedValue(mockSnapshot());
      }
      const user = userEvent.setup();
      const onPermissionRequired = vi.fn().mockResolvedValue(granted);
      render(
        <SystemAudioSettings
          settings={mockSnapshot().settings}
          onPatch={() => {}}
          onPermissionRequired={onPermissionRequired}
        />,
      );

      await user.click(
        await screen.findByRole("button", { name: "Resume capture" }),
      );

      const label = `Screen Recording granted=${granted}`;
      expect(onPermissionRequired, label).toHaveBeenCalledOnce();
      if (granted) {
        await waitFor(() =>
          expect(mocks.startSourceCapture, label).toHaveBeenCalledWith("meet"),
        );
      } else {
        expect(mocks.startSourceCapture, label).not.toHaveBeenCalled();
      }
    }
  });
});

describe("SystemAudioSettings", () => {
  const renderSettings = (settings = mockSnapshot().settings) => {
    const onPatch = vi.fn();
    render(
      <SystemAudioSettings
        settings={settings}
        onPatch={onPatch}
        onPermissionRequired={async () => true}
      />,
    );
    return onPatch;
  };

  it("pauses the running capture", async () => {
    mocks.loadSourceCaptureStatus.mockResolvedValue(status(true));
    renderSettings();
    mocks.loadSourceCaptureStatus.mockResolvedValue(status(false));
    await userEvent.click(
      await screen.findByRole("button", { name: "Pause capture" }),
    );
    expect(mocks.stopSourceCapture).toHaveBeenCalledOnce();
    expect(
      await screen.findByRole("button", { name: "Resume capture" }),
    ).toBeTruthy();
  });

  it("says that a capture could not start", async () => {
    mocks.startSourceCapture.mockRejectedValue("window is gone");
    renderSettings();
    await userEvent.click(
      await screen.findByRole("button", { name: "Resume capture" }),
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Could not start the capture. window is gone",
    );
  });

  it("keeps the switches and offers another check when loading fails", async () => {
    mocks.loadRecognizedSources.mockRejectedValue(new Error("offline"));
    mocks.loadSourceCaptureStatus.mockRejectedValueOnce(new Error("offline"));
    renderSettings();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Could not check which apps are playing sound.",
    );
    expect(
      screen.getByRole("switch", { name: "Auto capture Zoom" }),
    ).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(
      await screen.findByRole("button", { name: "Resume capture" }),
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("changes one source and keeps the choices for the others", async () => {
    const zoomOff = { source_id: "zoom", auto_prompt: false };
    const onPatch = renderSettings({
      ...mockSnapshot().settings,
      source_auto_prompt: [zoomOff],
    });
    expect(
      screen
        .getByRole("switch", { name: "Auto capture Zoom" })
        .getAttribute("aria-checked"),
    ).toBe("false");
    await userEvent.click(
      screen.getByRole("switch", { name: "Auto capture YouTube" }),
    );
    expect(onPatch).toHaveBeenCalledWith({
      source_auto_prompt: [
        zoomOff,
        { source_id: "youtube", auto_prompt: false },
      ],
    });
  });
});
