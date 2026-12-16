// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultSettings, mockModels } from "@/lib/app-state";
import type { AppSettings, AppSnapshot, ModelDescriptor } from "@/lib/types";
import {
  TranscriptionOptionsSettings,
  transcriptionFallbackOptions,
} from "./TranscriptionOptionsSettings";

afterEach(cleanup);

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
      ["openai-gpt-live-transcribe", {}, "true", /required by GPT Live Transcribe/i],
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
      "None",
      "Whisper Medium",
      "OpenRouter · Qwen3 ASR Flash",
      "Soniox · Async V6",
      "Custom endpoint · OpenAI-compatible",
    ]);
  });

  it("enables an API fallback and warns until its credentials are saved", () => {
    const options = {
      cost_limit_fallback_enabled: true,
      cost_limit_fallback_model_id: "custom-endpoint",
    };
    renderOptions("openai-gpt-transcribe", options);
    expect(
      screen.getByRole("switch", { name: "Cost-limit fallback" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(screen.getByText("Requires an endpoint in Integrations")).toBeTruthy();

    cleanup();
    renderOptions("openai-gpt-transcribe", options, readyLocalModels(), {
      custom_endpoint: {
        base_url: "https://api.example.com/v1",
        model: "whisper-1",
        api_key_configured: false,
      },
    });
    expect(screen.queryByText("Requires an endpoint in Integrations")).toBeNull();

    cleanup();
    renderOptions(
      "openai-gpt-transcribe",
      { ...options, cost_limit_fallback_model_id: "soniox-async-v5" },
      readyLocalModels(),
      { soniox_key_configured: false },
    );
    expect(screen.getByText("Requires Soniox API key")).toBeTruthy();

    cleanup();
    renderOptions(
      "soniox-realtime-v5",
      { ...options, cost_limit_fallback_model_id: "openai-gpt-transcribe" },
      readyLocalModels(),
      { openai_key_configured: false },
    );
    expect(screen.getByText("Requires OpenAI API key")).toBeTruthy();

    // An on-device primary never uses the fallback, so its key does not matter.
    cleanup();
    renderOptions(
      "whisper-medium",
      { ...options, cost_limit_fallback_model_id: "openai-gpt-transcribe" },
      readyLocalModels(),
      { openai_key_configured: false },
    );
    expect(screen.queryByText("Requires OpenAI API key")).toBeNull();
  });

  it("keeps an unavailable persisted fallback visible", () => {
    renderOptions("openai-gpt-transcribe", {
      cost_limit_fallback_enabled: true,
      cost_limit_fallback_model_id: "whisper-small",
    });
    expect(screen.getByText("Unavailable")).toBeTruthy();
    expect(screen.getByText("Whisper Small")).toBeTruthy();
    expect(
      screen.getByRole("switch", { name: "Cost-limit fallback" }).getAttribute("aria-checked"),
    ).toBe("false");
  });
});
