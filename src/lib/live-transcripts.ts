import { t } from "@/i18n";
import type { TranscriptEntry } from "./transcript-log";
import { formatModelLabel, isLocalLiveModel, isUsableModel } from "./models";
import type { ModelDescriptor } from "./types";

export const RECENT_TRANSCRIPT_LIMIT = 5;
export const COMPACT_RECENT_TRANSCRIPT_LIMIT = 20;

/** Oldest first, with whatever is still being heard at the end. */
export function inRecordingOrder(
  entries: readonly TranscriptEntry[],
): TranscriptEntry[] {
  const time = ({ status, recorded_at }: TranscriptEntry) =>
    status === "listening" || status === "partial"
      ? Number.MAX_VALUE
      : Date.parse(recorded_at) || 0;
  return [...entries].sort((left, right) => time(left) - time(right));
}

/** The newest words heard, or an empty string. */
export function latestTranscriptText(
  entries: readonly TranscriptEntry[],
): string {
  const latest = [...entries]
    .reverse()
    .find((entry) => entry.status !== "failed" && entry.text.trim());
  return latest?.text ?? "";
}

export function newestLiveTranscriptEntries(
  entries: readonly TranscriptEntry[],
  limit = RECENT_TRANSCRIPT_LIMIT,
): TranscriptEntry[] {
  const seen = new Set<string>();
  const visibleEntries: TranscriptEntry[] = [];

  for (const entry of [...entries].reverse()) {
    const audioPath = entry.audio_path?.trim();
    const key =
      audioPath || `${entry.source_key ?? "microphone"}:${entry.chunk_id}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    visibleEntries.push(entry);
    if (visibleEntries.length === limit) {
      break;
    }
  }

  return visibleEntries.reverse();
}

export function livePreviewPresentation(
  selectedModelId: string,
  models: readonly ModelDescriptor[],
): {
  previewModelId: string | null;
  provisional: boolean;
  description: string;
} {
  const selected = models.find((model) => model.id === selectedModelId);
  const selectedLabel = formatModelLabel(selectedModelId, [...models]);
  if (selected && isReadyLivePreviewModel(selected)) {
    return {
      previewModelId: selected.id,
      provisional: false,
      description: t("Live preview and final transcription use {model}.", {
        model: selectedLabel,
      }),
    };
  }

  const preview = models
    .filter(
      (model) =>
        model.offline && isLocalLiveModel(model) && isUsableModel(model),
    )
    .sort(
      (left, right) =>
        right.speed_score - left.speed_score ||
        right.accuracy_score - left.accuracy_score ||
        left.id.localeCompare(right.id),
    )[0];
  if (preview) {
    return {
      previewModelId: preview.id,
      provisional: true,
      description: t(
        "Live preview uses {preview}; final transcription remains {model}.",
        {
          preview: formatModelLabel(preview.id, [...models]),
          model: selectedLabel,
        },
      ),
    };
  }

  return {
    previewModelId: null,
    provisional: false,
    description: t(
      "Live preview waits for a compatible model; final transcription uses {model}.",
      { model: selectedLabel },
    ),
  };
}

function isReadyLivePreviewModel(model: ModelDescriptor) {
  return (
    isUsableModel(model) &&
    (model.id === "openai-gpt-live-transcribe" ||
      model.id === "soniox-realtime-v5" ||
      isLocalLiveModel(model))
  );
}
