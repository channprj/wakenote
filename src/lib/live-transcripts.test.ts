import { describe, expect, it } from "vitest";
import type { TranscriptEntry } from "./transcript-log";
import {
  inRecordingOrder,
  latestTranscriptText,
  newestLiveTranscriptEntries,
  livePreviewPresentation,
} from "./live-transcripts";
import { mockModels } from "./app-state";

function entry(overrides: Partial<TranscriptEntry>): TranscriptEntry {
  return {
    chunk_id: 1,
    status: "partial",
    text: "",
    started_at: "2026-07-15T00:00:00Z",
    recorded_at: "2026-07-15T00:00:00Z",
    audio_path: null,
    error: null,
    ...overrides,
  };
}

describe("latestTranscriptText", () => {
  it("skips failed and empty rows", () => {
    expect(
      latestTranscriptText([
        entry({ chunk_id: 1, text: "first" }),
        entry({ chunk_id: 2, text: "second" }),
        entry({ chunk_id: 3, status: "failed", text: "failed" }),
        entry({ chunk_id: 4, status: "listening" }),
      ]),
    ).toBe("second");
    expect(latestTranscriptText([])).toBe("");
  });
});

describe("inRecordingOrder", () => {
  it("ranks by recording time, and what is being heard last", () => {
    const ordered = inRecordingOrder([
      entry({
        status: "final",
        text: "dictated",
        recorded_at: "2026-07-15T10:00:00+09:00",
      }),
      entry({
        status: "partial",
        text: "speaking",
        recorded_at: "2026-07-15T00:30:00Z",
      }),
      entry({
        status: "final",
        text: "older",
        recorded_at: "2026-07-15T00:10:00Z",
      }),
    ]);
    expect(ordered.map(({ text }) => text)).toEqual([
      "older",
      "dictated",
      "speaking",
    ]);
    expect(latestTranscriptText(ordered.slice(0, 2))).toBe("dictated");
  });
});

describe("newestLiveTranscriptEntries", () => {
  it("retains empty listening and failed lifecycle rows", () => {
    const selected = newestLiveTranscriptEntries([
      entry({ chunk_id: 1, status: "listening", text: "" }),
      entry({
        chunk_id: 2,
        status: "failed",
        text: "last useful preview",
        error: "final pass failed",
      }),
    ]);

    expect(selected.map((item) => item.status)).toEqual([
      "listening",
      "failed",
    ]);
  });

  it("keeps equal text from distinct sources as separate live rows", () => {
    const selected = newestLiveTranscriptEntries([
      entry({ chunk_id: 1, source_key: "microphone:wired", text: "hello" }),
      entry({
        chunk_id: 1,
        source_key: "microphone:wireless",
        text: "hello",
      }),
    ]);

    expect(selected).toHaveLength(2);
  });
});

describe("livePreviewPresentation", () => {
  it("distinguishes a provisional local preview from the selected final model", () => {
    const models = mockModels();
    const selected = models.find((model) => model.id === "qwen3-asr-1.7b")!;
    selected.status = "ready";
    const preview = models.find((model) => model.id === "whisper-turbo")!;
    preview.status = "ready";

    // The built-in model is ready too, and the fastest one wins.
    expect(livePreviewPresentation(selected.id, models)).toEqual({
      previewModelId: "tiny-asr",
      provisional: true,
      description:
        "Live preview uses Tiny ASR; final transcription remains Qwen3-ASR 1.7B.",
    });
  });

  it.each(["whisper-rs", "tinyasr"])(
    "previews with the selected %s model itself",
    (provider_runtime) => {
      const models = mockModels();
      const selected = models.find((model) => model.id === "whisper-small")!;
      Object.assign(selected, { provider_runtime, status: "ready" });

      expect(livePreviewPresentation(selected.id, models)).toEqual({
        previewModelId: selected.id,
        provisional: false,
        description: "Live preview and final transcription use Whisper Small.",
      });
    },
  );

  it("explains when only final transcription is available", () => {
    const models = mockModels().filter((model) => model.id !== "tiny-asr");
    const selected = models.find(
      (model) => model.id === "openrouter-qwen3-asr-flash",
    )!;
    selected.status = "ready";

    expect(livePreviewPresentation(selected.id, models)).toEqual({
      previewModelId: null,
      provisional: false,
      description:
        "Live preview waits for a compatible model; final transcription uses OpenRouter · Qwen3 ASR Flash.",
    });
  });
});
