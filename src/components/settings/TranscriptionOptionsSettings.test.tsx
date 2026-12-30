// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { defaultSettings, mockModels } from "@/lib/app-state";
import type { AppSettings, AppSnapshot, ModelDescriptor } from "@/lib/types";
import { installSettingsDom } from "@/test-fixtures/settings-harness";
import {
  FallbackModelSetting,
  StreamingSetting,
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
  features: Partial<AppSettings> = {},
) {
  const onPatch = vi.fn();
  const settings = {
    ...defaultSettings(),
    selected_model: selectedModel,
    ...features,
    transcription_options: {
      ...defaultSettings().transcription_options,
      ...options,
    },
  };
  render(
    <>
      <StreamingSetting settings={settings} models={models} onPatch={onPatch} />
      <FallbackModelSetting
        settings={settings}
        models={models}
        credentials={{
          openrouter_key_configured: true,
          openai_key_configured: true,
          soniox_key_configured: true,
          custom_endpoint: null,
          ...credentials,
        }}
        onPatch={onPatch}
      />
    </>,
  );
  return onPatch;
}

const fallback = () => screen.getByRole("combobox", { name: "Fallback model" });

describe("StreamingSetting", () => {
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
        fallback_model_id: "tiny-asr",
      },
    });
  });
});

describe("FallbackModelSetting", () => {
  it("offers every usable model for recordings, the local ones first", async () => {
    // Enabled even while the model in use is on this Mac.
    renderOptions("tiny-asr");
    await userEvent.click(fallback());
    expect(
      screen.getAllByRole("option").map((option) => option.textContent),
    ).toEqual([
      "None, show the error",
      "Tiny ASR",
      "Whisper Medium",
      "OpenRouter · Qwen3 ASR Flash",
      "OpenAI · GPT Transcribe",
      "OpenAI · GPT-4o Transcribe Diarize",
      "Soniox · Async V6",
      "OpenAI-compatible speech server",
    ]);
  });

  it("sets and clears the fallback with one choice", async () => {
    const user = userEvent.setup();
    let onPatch = renderOptions("openai-gpt-transcribe", {
      fallback_model_id: null,
    });
    expect(fallback().textContent).toBe("None, show the error");
    await user.click(fallback());
    await user.click(screen.getByRole("option", { name: "Whisper Medium" }));
    expect(onPatch).toHaveBeenLastCalledWith({
      transcription_options: {
        streaming_enabled: false,
        fallback_model_id: "whisper-medium",
      },
    });

    cleanup();
    onPatch = renderOptions("openai-gpt-transcribe", {
      fallback_model_id: "whisper-medium",
    });
    expect(fallback().textContent).toBe("Whisper Medium");
    await user.click(fallback());
    await user.click(
      screen.getByRole("option", { name: "None, show the error" }),
    );
    expect(onPatch).toHaveBeenLastCalledWith({
      transcription_options: {
        streaming_enabled: false,
        fallback_model_id: null,
      },
    });
  });

  it("says nothing when the fallback is the model in use", () => {
    renderOptions("tiny-asr");
    expect(screen.queryByRole("alert")).toBeNull();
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
    (fallback_model_id, missing, warning) => {
      const options = { fallback_model_id };
      renderOptions(
        "openai-gpt-transcribe",
        options,
        readyLocalModels(),
        missing,
      );
      expect(screen.getByRole("alert").textContent).toContain(warning);
      expect(screen.getByRole("button", { name: "Set up" })).toBeTruthy();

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

  it.each([
    [
      "whisper-medium",
      "openai-gpt-transcribe",
      "Audio for Whisper Medium stays on this Mac, so OpenAI · GPT Transcribe does not take over for it.",
    ],
    [
      "openai-gpt-live-transcribe",
      "openai-gpt-transcribe",
      "OpenAI · GPT Transcribe and OpenAI · GPT Live Transcribe use the same account, so OpenAI · GPT Transcribe does not take over for it.",
    ],
    [
      "openai-gpt-4o-transcribe-diarize",
      "tiny-asr",
      "Tiny ASR cannot tell speakers apart, so it does not take over for meetings with speaker labels.",
    ],
    [
      "openai-gpt-transcribe",
      "whisper-small",
      "Whisper Small is not available, so nothing takes over. Download it or choose another model.",
    ],
    [
      "openai-gpt-transcribe",
      "retired-model",
      "retired-model is not available, so nothing takes over. Choose another model.",
    ],
  ])(
    "says why the model in use %s gets no help from %s",
    (selected, fallback_model_id, notice) => {
      renderOptions(selected, { fallback_model_id });
      expect(screen.getByRole("alert").textContent).toBe(notice);
    },
  );

  it("leaves meetings with speaker labels out when only Soniox can label them", () => {
    const models = readyLocalModels().map((model) =>
      model.id === "soniox-async-v5"
        ? {
            ...model,
            capabilities: { ...model.capabilities, diarization: true },
          }
        : model,
    );
    const note =
      /Not for meetings with speaker labels, because Tiny ASR cannot tell speakers apart\.$/;
    renderOptions("soniox-async-v5", { fallback_model_id: "tiny-asr" }, models);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(note)).toBeTruthy();

    cleanup();
    renderOptions("soniox-async-v5", { fallback_model_id: null }, models);
    expect(screen.queryByText(note)).toBeNull();
  });

  it("checks the dictation and meeting cloud models too", () => {
    renderOptions(
      "tiny-asr",
      { fallback_model_id: "openai-gpt-transcribe" },
      readyLocalModels(),
      {},
      {
        dictation_enabled: true,
        dictation_model: "openai-gpt-live-transcribe",
        meeting_model: "openai-gpt-4o-transcribe-diarize",
      },
    );
    expect(
      screen.getAllByRole("alert").map((alert) => alert.textContent),
    ).toEqual([
      "Audio for Tiny ASR stays on this Mac, so OpenAI · GPT Transcribe does not take over for it.",
      "OpenAI · GPT Transcribe and OpenAI · GPT Live Transcribe use the same account, so OpenAI · GPT Transcribe does not take over for dictation.",
      "OpenAI · GPT Transcribe and OpenAI · GPT-4o Transcribe Diarize use the same account, so OpenAI · GPT Transcribe does not take over for meetings.",
    ]);
  });

  it("names dictation and meetings together when one notice covers both", () => {
    const text = () =>
      screen.getAllByRole("alert").map((alert) => alert.textContent);
    const missing = { soniox_key_configured: false };
    const options = { fallback_model_id: "soniox-async-v5" };
    const cloud = {
      dictation_enabled: true,
      dictation_model: "openai-gpt-live-transcribe",
      meeting_model: "openai-gpt-live-transcribe",
    };
    const sameAccount = { fallback_model_id: "openai-gpt-transcribe" };
    renderOptions(
      "custom-endpoint",
      sameAccount,
      readyLocalModels(),
      {},
      cloud,
    );
    expect(text()).toEqual([
      "OpenAI · GPT Transcribe and OpenAI · GPT Live Transcribe use the same account, so OpenAI · GPT Transcribe does not take over for dictation and meetings.",
    ]);

    // Two models of their own, held back by the same missing key.
    cleanup();
    renderOptions("tiny-asr", options, readyLocalModels(), missing, {
      ...cloud,
      meeting_model: "openrouter-qwen3-asr-flash",
    });
    expect(text()).toEqual([
      "Audio for Tiny ASR stays on this Mac, so Soniox · Async V6 does not take over for it.",
      "Soniox · Async V6 needs a Soniox API key to take over for dictation and meetings.",
    ]);

    // The model in use already says it.
    cleanup();
    renderOptions(
      "openai-gpt-transcribe",
      options,
      readyLocalModels(),
      missing,
      cloud,
    );
    expect(text()).toEqual([
      "Soniox · Async V6 needs a Soniox API key to take over.",
    ]);
  });

  it("leaves dictation out while it is off", () => {
    renderOptions(
      "custom-endpoint",
      { fallback_model_id: "openai-gpt-transcribe" },
      readyLocalModels(),
      {},
      {
        dictation_enabled: false,
        dictation_model: "openai-gpt-live-transcribe",
      },
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    [
      "tiny-asr",
      "missing",
      "Tiny ASR is missing from the app, so nothing takes over. Install WakeNote again or choose another model.",
    ],
    [
      "whisper-small",
      "downloading",
      "Whisper Small takes over once it is downloaded.",
    ],
  ] as const)(
    "does not ask to download %s while it is %s",
    (fallback_model_id, status, notice) => {
      renderOptions(
        "openai-gpt-transcribe",
        { fallback_model_id },
        readyLocalModels().map((model) =>
          model.id === fallback_model_id ? { ...model, status } : model,
        ),
      );
      expect(screen.getByRole("alert").textContent).toBe(notice);
    },
  );

  it("keeps an unavailable saved fallback visible", () => {
    renderOptions("openai-gpt-transcribe", {
      fallback_model_id: "whisper-small",
    });
    expect(fallback().textContent).toBe("Whisper Small (unavailable)");
  });
});
