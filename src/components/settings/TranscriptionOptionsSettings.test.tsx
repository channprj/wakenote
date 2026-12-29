// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { defaultSettings, mockModels } from "@/lib/app-state";
import type { AppSettings, AppSnapshot, ModelDescriptor } from "@/lib/types";
import { installSettingsDom } from "@/test-fixtures/settings-harness";
import {
  TranscriptionOptionsSettings,
  transcriptionFallbackOptions,
} from "./TranscriptionOptionsSettings";

installSettingsDom();

function readyLocalModels() {
  return mockModels().map((model) =>
    model.id === "whisper-medium"
      ? { ...model, status: "ready" as const }
      : model,
  );
}

function renderOptions(
  selectedModel: string,
  options: Partial<AppSettings["transcription_options"]> = {},
  models: ModelDescriptor[] = readyLocalModels(),
  credentials: Partial<AppSnapshot> = {},
) {
  const onPatch = vi.fn();
  render(
    <TranscriptionOptionsSettings
      settings={{
        ...defaultSettings(),
        selected_model: selectedModel,
        transcription_options: {
          ...defaultSettings().transcription_options,
          ...options,
        },
      }}
      models={models}
      credentials={{
        openrouter_key_configured: true,
        openai_key_configured: true,
        soniox_key_configured: true,
        custom_endpoint: null,
        ...credentials,
      }}
      onPatch={onPatch}
    />,
  );
  return onPatch;
}

describe("TranscriptionOptionsSettings", () => {
  it("locks Streaming according to model capability", () => {
    const cases: Array<
      [
        string,
        Partial<AppSettings["transcription_options"]>,
        "true" | "false",
        RegExp,
      ]
    > = [
      [
        "openai-gpt-live-transcribe",
        {},
        "true",
        /GPT Live Transcribe always streams/i,
      ],
      [
        "openrouter-qwen3-asr-flash",
        { streaming_enabled: true },
        "false",
        /does not support streaming/i,
      ],
    ];

    for (const [model, options, checked, explanation] of cases) {
      cleanup();
      renderOptions(model, options);
      const streaming = screen.getByRole("switch", { name: "Streaming" });
      expect(streaming.getAttribute("aria-checked"), model).toBe(checked);
      expect((streaming as HTMLButtonElement).disabled, model).toBe(true);
      expect(screen.getByText(explanation), model).toBeTruthy();
    }
  });

  it("allows optional Streaming for gpt-transcribe and emits a nested patch", async () => {
    const user = userEvent.setup();
    const onPatch = renderOptions("openai-gpt-transcribe");
    const streaming = screen.getByRole("switch", { name: "Streaming" });
    expect((streaming as HTMLButtonElement).disabled).toBe(false);
    await user.click(streaming);
    expect(onPatch).toHaveBeenCalledWith({
      transcription_options: {
        streaming_enabled: true,
        cost_limit_fallback_enabled: false,
        cost_limit_fallback_model_id: null,
      },
    });
  });

  it("offers ready on-device models and file-capable API models from other providers", () => {
    const choices = transcriptionFallbackOptions(
      readyLocalModels(),
      "openai-gpt-transcribe",
      null,
    );
    expect(choices.options.map((option) => option.label)).toEqual([
      "Stop and show the error",
      "Whisper Medium",
      "OpenRouter · Qwen3 ASR Flash",
      "Soniox · Async V6",
      "Custom endpoint · OpenAI-compatible",
    ]);
  });

  const fallback = () =>
    screen.getByRole("combobox", { name: "When the budget runs out" });

  it("sets and clears the fallback with one choice", async () => {
    const user = userEvent.setup();
    let onPatch = renderOptions("openai-gpt-transcribe");
    expect(fallback().textContent).toBe("Stop and show the error");
    await user.click(fallback());
    await user.click(screen.getByRole("option", { name: "Whisper Medium" }));
    expect(onPatch).toHaveBeenLastCalledWith({
      transcription_options: {
        streaming_enabled: false,
        cost_limit_fallback_enabled: true,
        cost_limit_fallback_model_id: "whisper-medium",
      },
    });

    cleanup();
    onPatch = renderOptions("openai-gpt-transcribe", {
      cost_limit_fallback_enabled: true,
      cost_limit_fallback_model_id: "whisper-medium",
    });
    expect(fallback().textContent).toBe("Whisper Medium");
    await user.click(fallback());
    await user.click(
      screen.getByRole("option", { name: "Stop and show the error" }),
    );
    expect(onPatch).toHaveBeenLastCalledWith({
      transcription_options: {
        streaming_enabled: false,
        cost_limit_fallback_enabled: false,
        cost_limit_fallback_model_id: null,
      },
    });
  });

  it.each([
    ["custom-endpoint", { custom_endpoint: null }, "needs a speech server"],
    [
      "soniox-async-v5",
      { soniox_key_configured: false },
      "needs a Soniox API key",
    ],
    [
      "openrouter-qwen3-asr-flash",
      { openrouter_key_configured: false },
      "needs an OpenRouter API key",
    ],
  ])(
    "warns until the provider of fallback %s is connected",
    (cost_limit_fallback_model_id, missing, warning) => {
      const options = {
        cost_limit_fallback_enabled: true,
        cost_limit_fallback_model_id,
      };
      renderOptions(
        "openai-gpt-transcribe",
        options,
        readyLocalModels(),
        missing,
      );
      expect(screen.getByRole("alert").textContent).toContain(warning);

      cleanup();
      renderOptions("openai-gpt-transcribe", options, readyLocalModels(), {
        custom_endpoint: {
          base_url: "https://api.example.com/v1",
          model: "whisper-1",
          api_key_configured: false,
        },
      });
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );

  it("rests while a model on this Mac is in use", async () => {
    renderOptions(
      "whisper-medium",
      {
        cost_limit_fallback_enabled: true,
        cost_limit_fallback_model_id: "openai-gpt-transcribe",
      },
      readyLocalModels(),
      { openai_key_configured: false },
    );
    await userEvent.click(
      screen.getByRole("button", { name: /Cloud model options/ }),
    );
    expect(fallback().hasAttribute("disabled")).toBe(true);
    expect(
      screen.getByText("Only used while a cloud model is in use."),
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps an unavailable persisted fallback visible", () => {
    renderOptions("openai-gpt-transcribe", {
      cost_limit_fallback_enabled: true,
      cost_limit_fallback_model_id: "whisper-small",
    });
    expect(fallback().textContent).toBe("Whisper Small (unavailable)");
    expect(screen.getByRole("alert").textContent).toContain(
      "Whisper Small is not available, so nothing takes over.",
    );
  });
});
