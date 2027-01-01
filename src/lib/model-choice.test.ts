import { describe, expect, it, vi } from "vitest";
import { setLanguage } from "@/i18n";
import { defaultSettings, mockModels, mockSnapshot } from "./app-state";
import {
  accuracyWord,
  CHAT_SERVER,
  formatModelSize,
  joinWords,
  languageSummary,
  modelAction,
  modelExtras,
  modelProblem,
  modelProgressLabel,
  modelProvider,
  modelsByQuality,
  modelUses,
  providerUses,
  SPEECH_SERVER,
  speedWord,
} from "./model-choice";
import type { ModelDescriptor, ModelStatus } from "./types";

const models = mockModels();
const model = (id: string, changes: Partial<ModelDescriptor> = {}) => ({
  ...models.find((candidate) => candidate.id === id)!,
  ...changes,
});

describe("comparing models", () => {
  it("leads with the built-in model, then orders by accuracy and speed", () => {
    const [first, ...rest] = modelsByQuality(models);
    expect(first.id).toBe("tiny-asr");
    const scores = rest.map((item) => [item.accuracy_score, item.speed_score]);
    expect(scores).toEqual(
      [...scores].sort((a, b) => b[0] - a[0] || b[1] - a[1]),
    );
  });

  it("names scores with a word", () => {
    expect([10, 9, 8, 7, 5, 4, 0].map(speedWord)).toEqual([
      "Very fast",
      "Very fast",
      "Fast",
      "Fast",
      "Medium",
      "Slow",
      "Slow",
    ]);
    expect([10, 9, 8, 7, 6].map(accuracyWord)).toEqual([
      "Very high",
      "Very high",
      "High",
      "Good",
      "Fair",
    ]);
  });

  it("formats sizes, and does not invent one it cannot read", () => {
    expect([465, 1024, 3891, 0].map(formatModelSize)).toEqual([
      "465 MB",
      "1.0 GB",
      "3.8 GB",
      "0 MB",
    ]);
    expect([Number.NaN, -1].map(formatModelSize)).toEqual(["—", "—"]);
  });

  it("summarizes languages once each and keeps unknown codes readable", () => {
    expect(languageSummary(["ko", "ko", "en"])).toBe("Korean and English");
    expect(languageSummary(["ko", "en", "multi"])).toBe(
      "Korean, English, and more",
    );
    expect(languageSummary(["ko", "en", "ja"], 2)).toBe(
      "Korean, English, and more",
    );
    expect(languageSummary(["es", "vi"])).toBe("Spanish and Vietnamese");
    expect(languageSummary(["yue"])).toBe("yue");
    expect(languageSummary(["multi"])).toBe("Many languages");
    expect(languageSummary([])).toBe("");
  });

  it("lists only declared abilities", () => {
    expect(modelExtras(model("whisper-medium"))).toEqual([]);
    expect(modelExtras(model("openai-gpt-transcribe"))).toEqual([
      "Live",
      "Streaming",
    ]);
    expect(modelExtras(model("openai-gpt-live-transcribe"))).toEqual([
      "Live",
      "Always streams",
    ]);
  });
});

describe("next action of a model", () => {
  const next = (
    status: ModelStatus,
    changes: Partial<ModelDescriptor> = {},
    state = { selected: false, connected: true },
  ) =>
    modelAction(
      model("whisper-small", {
        status,
        download_url: "https://example.invalid/model.bin",
        ...changes,
      }),
      state,
    );

  it("depends on the status", () => {
    const expected: Record<ModelStatus, string> = {
      missing: "download",
      downloading: "cancel",
      verifying: "cancel",
      extracting: "cancel",
      ready: "use",
      installed: "use",
      unloaded: "use",
      error: "retry",
    };
    for (const [status, action] of Object.entries(expected)) {
      expect(next(status as ModelStatus), status).toBe(action);
    }
  });

  it("asks for the account first, even for the model in use", () => {
    expect(next("ready", {}, { selected: true, connected: true })).toBe(
      "in_use",
    );
    expect(next("ready", {}, { selected: true, connected: false })).toBe(
      "connect",
    );
  });

  it("offers no download without a source, except to Qwen3-ASR", () => {
    expect(next("missing", { download_url: null })).toBe("none");
    expect(next("error", { download_url: null })).toBe("none");
    expect(
      next("missing", {
        download_url: null,
        provider_runtime: "qwen3-asr",
      }),
    ).toBe("download");
  });

  it("labels progress only with a reported number", () => {
    expect(
      modelProgressLabel({ status: "downloading", download_progress: 41.6 }),
    ).toBe("Downloading 42%");
    expect(
      modelProgressLabel({ status: "verifying", download_progress: null }),
    ).toBe("Checking files…");
  });

  it("does not call a canceled download a failure", () => {
    const problem = (status: ModelStatus, download_error: string | null) =>
      modelProblem(model("whisper-small", { status, download_error }));
    expect(problem("error", "cancelled by user")).toEqual({
      text: "Download canceled.",
      failed: false,
    });
    expect(problem("error", null)?.failed).toBe(true);
    expect(problem("ready", null)).toBeNull();
  });

  const NEEDS_PYTHON =
    "Qwen3-ASR setup requires uv or Python 3.10+. Install uv, or set WAKENOTE_QWEN3_ASR_PYTHON.";
  it.each([
    [
      "not enough disk space for model download: need 1610612736 bytes, have 734003200 bytes",
      "Not enough disk space. This model needs 1.5 GB, and 700 MB is free. Free up space, then retry.",
    ],
    [
      // Sizes that differ never read the same.
      "not enough disk space for model download: need 2190433320 bytes, have 2168958484 bytes",
      "Not enough disk space. This model needs 2.1 GB, and 2.0 GB is free. Free up space, then retry.",
    ],
    [
      "io error: No space left on device (os error 28)",
      "The disk is full. Free up space, then retry.",
    ],
    [
      "model checksum mismatch: expected 9f86d081, got e3b0c442",
      "The downloaded file is damaged. Retry to download it again.",
    ],
    [
      "extracted archive is missing expected model files",
      "The downloaded file is damaged. Retry to download it again.",
    ],
    [
      "https://models.example/whisper.bin: Dns Failed: resolve dns name 'models.example:443'",
      "The download failed. Check the network, then retry.",
    ],
    [
      "https://models.example/whisper.bin: Connection Failed: tls connection init failed",
      "The download failed. Check the network, then retry.",
    ],
    [
      "io error: timed out reading response",
      "The download failed. Check the network, then retry.",
    ],
    [
      "io error: response body closed before all bytes were read",
      "The download failed. Check the network, then retry.",
    ],
    [
      "io error: peer closed connection without sending TLS close_notify: https://docs.rs/rustls",
      "The download failed. Check the network, then retry.",
    ],
    [
      "io error: No route to host (os error 65)",
      "The download failed. Check the network, then retry.",
    ],
    [
      "io error: Software caused connection abort (os error 53)",
      "The download failed. Check the network, then retry.",
    ],
    [
      // The server answered, so the network works.
      "https://models.example/network/whisper.bin: status code 404",
      "The download failed. Retry, or choose another model.",
    ],
    [
      "io error: Permission denied (os error 13)",
      "The files could not be saved. Check the model folder under Advanced, then retry.",
    ],
    [
      "io error: Read-only file system (os error 30)",
      "The files could not be saved. Check the model folder under Advanced, then retry.",
    ],
    [NEEDS_PYTHON, NEEDS_PYTHON],
  ])("explains %j", (detail, text) => {
    expect(
      modelProblem(
        model("whisper-small", { status: "error", download_error: detail }),
      ),
    ).toEqual({ text, failed: true, detail });
  });

  const SETUP = "Setup failed. Retry, or choose another model.";
  const NETWORK = "The download failed. Check the network, then retry.";
  it.each([
    ["Qwen3-ASR setup exited with exit status: 1", SETUP],
    ["Qwen3-ASR setup verification failed", SETUP],
    [
      "Collecting networkx\nERROR: Could not build wheels for tokenizers",
      SETUP,
    ],
    [
      "error: Failed to fetch: `https://pypi.org/simple/torch/`\n  Caused by: dns error: failed to lookup address information",
      NETWORK,
    ],
    [
      "requests.exceptions.ConnectionError: (MaxRetryError(\"HTTPSConnectionPool(host='huggingface.co', port=443): Max retries exceeded\"))",
      NETWORK,
    ],
    [
      "huggingface_hub.errors.LocalEntryNotFoundError: cannot find the requested files. Please check your internet connection and try again.",
      NETWORK,
    ],
    [NEEDS_PYTHON, NEEDS_PYTHON],
  ])("explains a failed Qwen3-ASR setup: %j", (detail, text) => {
    expect(
      modelProblem(
        model("qwen3-asr-0.6b", { status: "error", download_error: detail }),
      ),
    ).toEqual({ text, failed: true, detail });
  });
});

describe("providers", () => {
  it("knows the account of every cloud model, and of no local one", () => {
    for (const item of models) {
      expect(modelProvider(item) === null, item.id).toBe(item.offline);
    }
    expect(modelProvider(model("custom-endpoint"))?.name).toBe(SPEECH_SERVER);
  });

  it("names what stops working without a provider", () => {
    const snapshot = {
      models,
      settings: {
        ...defaultSettings(),
        selected_model: "openai-gpt-transcribe",
        dictation_model: "openai-gpt-live-transcribe",
        meeting_model: "whisper-medium",
        text_transform_provider: "openrouter" as const,
        summary_provider: "custom" as const,
        detailed_report_provider: "custom" as const,
      },
    };
    expect(providerUses(snapshot, "OpenAI")).toEqual({
      models: ["Transcription", "Dictation"],
      text: [],
    });
    expect(providerUses(snapshot, "OpenRouter").text).toEqual([
      "Text processing",
    ]);
    expect(providerUses(snapshot, CHAT_SERVER).text).toEqual([
      "Summaries",
      "Detailed reports",
    ]);
    expect(providerUses(mockSnapshot(), "Soniox")).toEqual({
      models: [],
      text: [],
    });
  });

  it("counts a feature only when it names the model", () => {
    const uses = modelUses(
      {
        selected_model: "whisper-medium",
        dictation_model: "",
        meeting_model: " whisper-medium ",
      },
      (id) => id === "whisper-medium",
    );
    expect(joinWords(uses)).toBe("Transcription and Meetings");
  });
});

describe("in Korean", () => {
  it("ends a shortened list of languages with 등", () => {
    // Setting the language also marks the page with it.
    vi.stubGlobal("document", { documentElement: {} });
    setLanguage("ko");
    try {
      expect(languageSummary(["ko", "en", "ja"], 2)).toBe("한국어, 영어 등");
      expect(languageSummary(["ko", "multi"])).toBe("한국어 등");
    } finally {
      setLanguage("en");
      vi.unstubAllGlobals();
    }
  });
});
