import { describe, expect, it } from "vitest";
import { mockModels } from "./app-state";
import {
  canTakeOver,
  formatModelLabel,
  groupModelsByLocation,
  meetingTranscriptionModels,
  normalizeTranscriptionOptions,
  resolveMeetingModelId,
} from "./models";
import type { ModelDescriptor } from "./types";

function model(
  id: string,
  displayName: string,
): Pick<ModelDescriptor, "id" | "display_name"> {
  return { id, display_name: displayName };
}

describe("formatModelLabel", () => {
  it("formats a model label from its display name or falls back to the id", () => {
    const listed = [
      model("whisper-medium", "Whisper Medium"),
      model("whisper-small", "Whisper Small"),
    ];
    const cases: Array<
      [string, Parameters<typeof formatModelLabel>[1], string]
    > = [
      // Friendly display name when the model is in the list.
      ["whisper-medium", listed, "Whisper Medium"],
      ["whisper-small", listed, "Whisper Small"],
      // Raw id when the model is not in the list.
      [
        "whisper-removed",
        [model("whisper-medium", "Whisper Medium")],
        "whisper-removed",
      ],
      // Raw id when the matched display name is blank.
      ["whisper-blank", [model("whisper-blank", "   ")], "whisper-blank"],
      // Empty model list.
      ["whisper-medium", [], "whisper-medium"],
    ];

    for (const [id, models, expected] of cases) {
      expect(
        formatModelLabel(id, models),
        `${id} in ${models.length} models`,
      ).toBe(expected);
    }
  });
});

describe("groupModelsByLocation", () => {
  it("keeps local models before cloud models without changing group order", () => {
    const models = mockModels();
    const groups = groupModelsByLocation(models);

    expect(groups.map((group) => group.label)).toEqual([
      "On this Mac",
      "Cloud",
    ]);
    expect(groups[0]?.models.every((candidate) => candidate.offline)).toBe(
      true,
    );
    expect(groups[1]?.models.every((candidate) => !candidate.offline)).toBe(
      true,
    );
    expect(groups.flatMap((group) => group.models)).toHaveLength(models.length);
  });

  it("omits empty groups", () => {
    const localModels = mockModels().filter((candidate) => candidate.offline);

    expect(
      groupModelsByLocation(localModels).map((group) => group.label),
    ).toEqual(["On this Mac"]);
  });
});

describe("transcription model capabilities", () => {
  it("resolves runnable file, realtime, and unloaded meeting models", () => {
    const models = mockModels().map((candidate) =>
      candidate.id === "whisper-medium"
        ? { ...candidate, status: "unloaded" as const }
        : candidate,
    );

    expect(
      meetingTranscriptionModels(models).map((candidate) => candidate.id),
    ).toEqual(
      expect.arrayContaining([
        "whisper-medium",
        "openai-gpt-live-transcribe",
        "soniox-realtime-v5",
      ]),
    );
    expect(
      resolveMeetingModelId("soniox-async-v5", "soniox-realtime-v5", models),
    ).toBe("soniox-async-v5");
    expect(resolveMeetingModelId("", "soniox-realtime-v5", models)).toBe(
      "soniox-realtime-v5",
    );

    expect(
      meetingTranscriptionModels(
        models.map((candidate) =>
          candidate.id === "whisper-medium"
            ? { ...candidate, status: "downloading" as const }
            : candidate,
        ),
      ).map((candidate) => candidate.id),
    ).not.toContain("whisper-medium");
  });

  it("lets meetings follow the transcription model, or one that can do them", () => {
    const change = (id: string, changes: Partial<ModelDescriptor>) =>
      mockModels().map((model) =>
        model.id === id ? { ...model, ...changes } : model,
      );
    const ready = change("whisper-medium", { status: "ready" });
    expect(resolveMeetingModelId("", "whisper-medium", ready)).toBe(
      "whisper-medium",
    );
    // A stored choice keeps its meaning.
    expect(resolveMeetingModelId("tiny-asr", "whisper-medium", ready)).toBe(
      "tiny-asr",
    );
    expect(
      resolveMeetingModelId("whisper-large", "whisper-medium", ready),
    ).toBe("whisper-medium");

    // The first model in the list would send the audio to a cloud provider.
    const cloudFirst = (models: ModelDescriptor[]) =>
      [...models].sort((a, b) => Number(a.offline) - Number(b.offline));
    const missing = change("whisper-medium", { status: "missing" });
    const filesOnly = change("whisper-medium", {
      status: "ready",
      capabilities: {
        ...ready[0].capabilities,
        selectable_contexts: ["file"],
      },
    });
    for (const models of [missing, filesOnly]) {
      expect(
        resolveMeetingModelId("", "whisper-medium", cloudFirst(models)),
      ).toBe("tiny-asr");
    }
    expect(resolveMeetingModelId("", "whisper-medium", [])).toBe("");
  });

  it("locks required streaming on and unsupported streaming off", () => {
    const models = mockModels();
    const base = {
      streaming_enabled: false,
      fallback_model_id: null,
    };
    const live = models.find(
      (candidate) => candidate.id === "openai-gpt-live-transcribe",
    );
    const openrouter = models.find(
      (candidate) => candidate.id === "openrouter-qwen3-asr-flash",
    );

    expect(
      normalizeTranscriptionOptions(live, models, base).streaming_enabled,
    ).toBe(true);
    expect(
      normalizeTranscriptionOptions(openrouter, models, {
        ...base,
        streaming_enabled: true,
      }).streaming_enabled,
    ).toBe(false);
  });

  it("offers ready on-device models and API models from other providers for fallback", () => {
    const models = mockModels().map((candidate) =>
      candidate.id === "whisper-medium"
        ? { ...candidate, status: "ready" as const }
        : candidate,
    );
    const fallbackIds = (primaryId: string) => {
      const primary = models.find((candidate) => candidate.id === primaryId);
      return models
        .filter((candidate) => canTakeOver(primary, candidate))
        .map((candidate) => candidate.id);
    };

    expect(fallbackIds("openai-gpt-transcribe")).toEqual([
      "tiny-asr",
      "whisper-medium",
      "openrouter-qwen3-asr-flash",
      "soniox-async-v5",
      "custom-endpoint",
    ]);
    expect(fallbackIds("soniox-realtime-v5")).toEqual([
      "tiny-asr",
      "whisper-medium",
      "openrouter-qwen3-asr-flash",
      "openai-gpt-transcribe",
      "openai-gpt-4o-transcribe-diarize",
      "custom-endpoint",
    ]);
    // Meetings with speaker labels are checked when they run.
    expect(fallbackIds("openai-gpt-4o-transcribe-diarize")).toEqual([
      "tiny-asr",
      "whisper-medium",
      "openrouter-qwen3-asr-flash",
      "soniox-async-v5",
      "custom-endpoint",
    ]);
    const transcribe = models.find(
      (candidate) => candidate.id === "openai-gpt-transcribe",
    )!;
    expect(
      canTakeOver(transcribe, {
        ...transcribe,
        id: "openai-whisper-1",
        engine: "OpenAI Whisper",
      }),
    ).toBe(false);

    const primary = models.find(
      (candidate) => candidate.id === "openai-gpt-transcribe",
    );
    const normalized = (fallback_model_id: string) =>
      normalizeTranscriptionOptions(primary, models, {
        streaming_enabled: false,
        fallback_model_id,
      }).fallback_model_id;
    expect(normalized("soniox-async-v5")).toBe("soniox-async-v5");
    expect(normalized("openai-gpt-4o-transcribe-diarize")).toBeNull();
    // Not downloaded.
    expect(normalized("whisper-small")).toBeNull();
  });

  it("keeps audio of a model on this Mac, or of an unknown one, on it", () => {
    const models = mockModels().map((candidate) =>
      candidate.id === "whisper-medium"
        ? { ...candidate, status: "ready" as const }
        : candidate,
    );
    for (const primaryId of ["whisper-medium", "retired-model"]) {
      const primary = models.find((candidate) => candidate.id === primaryId);
      const normalized = (fallback_model_id: string) =>
        normalizeTranscriptionOptions(primary, models, {
          streaming_enabled: false,
          fallback_model_id,
        }).fallback_model_id;

      expect(normalized("tiny-asr"), primaryId).toBe("tiny-asr");
      expect(normalized("soniox-async-v5"), primaryId).toBeNull();
    }
    const tiny = models.find((candidate) => candidate.id === "tiny-asr");
    expect(
      normalizeTranscriptionOptions(tiny, models, {
        streaming_enabled: false,
        fallback_model_id: "tiny-asr",
      }).fallback_model_id,
    ).toBeNull();
  });
});
