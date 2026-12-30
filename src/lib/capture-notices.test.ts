import { describe, expect, it } from "vitest";
import { defaultSettings, mockModels, mockSnapshot } from "./app-state";
import { captureNotices } from "./capture-notices";
import { withConnections } from "./model-choice";
import type { AppSnapshot, MicrophoneDevice } from "./types";

const settings = { ...defaultSettings(), save_root_confirmed: true };
const microphone: MicrophoneDevice = {
  id: "default",
  label: "System Default",
  available: true,
  fallback: false,
};

function snapshot(overrides: Partial<AppSnapshot> = {}): AppSnapshot {
  return {
    ...mockSnapshot(),
    settings,
    microphones: [microphone],
    models: mockModels().map((model) =>
      model.id === settings.selected_model
        ? { ...model, status: "ready" as const }
        : model,
    ),
    ...overrides,
  };
}

const keys = (value: AppSnapshot) =>
  captureNotices(value, null).map((notice) => notice.key);

describe("captureNotices", () => {
  it("is empty once recording and transcription can work", () => {
    expect(keys(snapshot())).toEqual([]);
    expect(
      keys(
        snapshot({ settings: { ...settings, calibration_completed: false } }),
      ),
    ).toEqual([]);
  });

  it("points each unfinished setup step at the screen that finishes it", () => {
    const notices = captureNotices(
      snapshot({
        settings: { ...settings, save_root_confirmed: false },
        models: mockModels().map((model) => ({ ...model, status: "missing" })),
        microphones: [],
      }),
      null,
    );
    expect(notices.map(({ key, target }) => [key, target])).toEqual([
      ["setup:microphone", "audio"],
      ["setup:save-root", "storage"],
      ["setup:model", "models"],
    ]);
    expect(notices[0].detail).toBe(
      'Primary input "System Default" is unavailable. WakeNote will wait for the same device.',
    );
  });

  it("sends a cloud model without its account to Integrations", () => {
    const models = mockModels();
    const cloud = models.find((model) =>
      model.provider_runtime.startsWith("soniox"),
    )!;
    const choose = (
      soniox_key_configured: boolean,
      fallback_model_id: string | null = null,
    ) => {
      const value = snapshot({
        settings: {
          ...settings,
          selected_model: cloud.id,
          transcription_options: { streaming_enabled: false, fallback_model_id },
        },
        soniox_key_configured,
      });
      return captureNotices(
        {
          ...value,
          models: withConnections(
            models.map((model) => ({ ...model, status: "ready" })),
            value,
          ),
        },
        null,
      );
    };
    expect(choose(true)).toEqual([]);
    expect(choose(false)).toMatchObject([
      {
        title: `${cloud.display_name} is not connected`,
        detail: "Transcription needs a Soniox API key. Audio is still saved.",
        target: "integrations",
      },
    ]);
    expect(choose(false, "tiny-asr")).toMatchObject([
      {
        tone: "neutral",
        detail: "Tiny ASR transcribes until you set up a Soniox API key.",
        target: "integrations",
      },
    ]);
  });

  it("says that recordings wait only when nothing takes over", () => {
    const detail = (status: "missing" | "downloading") =>
      captureNotices(
        snapshot({
          settings: { ...settings, selected_model: "whisper-medium" },
          models: mockModels().map((model) =>
            model.id === "whisper-medium" ? { ...model, status } : model,
          ),
        }),
        null,
      )[0].detail;
    expect(detail("missing")).toBe(
      "Tiny ASR transcribes until the selected model is ready.",
    );
    expect(detail("downloading")).toBe(
      "Recordings wait as audio until the selected model is ready.",
    );
  });

  it("requires the chosen primary microphone, not any available one", () => {
    const secondary = { id: "input-secondary", label: "Secondary" };
    expect(
      keys(
        snapshot({
          settings: {
            ...settings,
            capture_microphones: [
              { id: "input-missing", label: "Missing AirPods" },
              secondary,
            ],
          },
          microphones: [
            { ...microphone, fallback: true },
            { ...microphone, ...secondary },
          ],
        }),
      ),
    ).toEqual(["setup:microphone"]);
  });

  it("reports an unavailable microphone once", () => {
    const base = snapshot({ microphones: [] });
    expect(
      keys({
        ...base,
        status: { ...base.status, microphone_warning: "AirPods disconnected" },
      }),
    ).toEqual(["microphone:AirPods disconnected"]);
  });

  it("sends transcription problems to Activity", () => {
    expect(
      captureNotices(snapshot(), {
        tone: "warning",
        count: 1,
        message: "1 transcription warning needs review",
        nextExpiryAt: null,
      }),
    ).toEqual([
      {
        key: "queue-warning:1",
        tone: "warning",
        title: "Transcription needs attention",
        detail: "1 transcription warning needs review",
        target: "activity",
      },
    ]);
  });
});
