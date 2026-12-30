import type {
  ModelDescriptor,
  TranscriptionContext,
  TranscriptionOptions,
} from "./types";

type ModelLabelSource = Pick<ModelDescriptor, "id" | "display_name">;

export function modelSupportsMultipleLanguageHints(modelId: string) {
  return ["soniox-async-v5", "soniox-realtime-v5"].includes(modelId);
}

export interface ModelLocationGroup<T> {
  kind: "local" | "api";
  label: "On this Mac" | "Cloud";
  models: T[];
}

export function groupModelsByLocation<
  T extends Pick<ModelDescriptor, "offline">,
>(models: readonly T[]): ModelLocationGroup<T>[] {
  const local = models.filter((model) => model.offline);
  const api = models.filter((model) => !model.offline);
  return [
    { kind: "local", label: "On this Mac", models: local },
    { kind: "api", label: "Cloud", models: api },
  ].filter((group) => group.models.length > 0) as ModelLocationGroup<T>[];
}

export function formatModelLabel(
  modelId: string,
  models: ModelLabelSource[],
): string {
  const match = models.find((model) => model.id === modelId);
  const displayName = match?.display_name?.trim();
  if (displayName) {
    return displayName;
  }
  return modelId;
}

const USABLE_STATUSES: readonly string[] = ["ready", "installed", "unloaded"];

/** Can transcribe now, although it may have to load first. */
export function isUsableModel(model: Pick<ModelDescriptor, "status">) {
  return USABLE_STATUSES.includes(model.status);
}

/** Runtimes on this Mac that can preview live text and feed auto-type. */
export function isLocalLiveModel({
  provider_runtime,
}: Pick<ModelDescriptor, "provider_runtime">) {
  return provider_runtime === "whisper-rs" || provider_runtime === "tinyasr";
}

export function modelSupportsContext(
  model: ModelDescriptor,
  context: TranscriptionContext,
  diarizationRequired = false,
) {
  return (
    model.capabilities.selectable_contexts.includes(context) &&
    (!diarizationRequired || model.capabilities.diarization)
  );
}

export function isMeetingTranscriptionModel(model: ModelDescriptor) {
  return (
    modelSupportsContext(model, "meeting") &&
    (model.capabilities.file_transcription || model.capabilities.realtime) &&
    isUsableModel(model)
  );
}

export function modelSupportsReprocessing(model: ModelDescriptor) {
  return (
    modelSupportsContext(model, "file") ||
    (model.capabilities.realtime &&
      ["openai-gpt-live-transcribe", "soniox-realtime-v5"].includes(model.id))
  );
}

export function meetingTranscriptionModels(models: ModelDescriptor[]) {
  return models.filter(isMeetingTranscriptionModel);
}

/** An empty choice follows the transcription model. */
export function resolveMeetingModelId(
  configuredModelId: string,
  selectedModelId: string,
  models: ModelDescriptor[],
) {
  const available = meetingTranscriptionModels(models);
  // The built-in model goes before the rest: another one could send the audio
  // to a provider nobody chose.
  const wanted = [configuredModelId.trim(), selectedModelId, "tiny-asr"];
  return (
    wanted.find((id) => available.some((model) => model.id === id)) ??
    available[0]?.id ??
    ""
  );
}

export const billingProvider = (model: ModelDescriptor) =>
  model.provider_runtime.split("-")[0];

// Mirrors validate_model_options in src-tauri/src/models.rs.
export function canTakeOver(
  primary: ModelDescriptor | undefined,
  fallback: ModelDescriptor,
) {
  return (
    fallback.id !== primary?.id &&
    (fallback.status === "ready" || fallback.status === "installed") &&
    fallback.capabilities.file_transcription &&
    // Audio for a model on this Mac, or for one no longer listed, stays on it.
    // A billing limit covers the whole account, so a cloud fallback has to bill
    // a different provider.
    (fallback.offline ||
      (primary?.offline === false &&
        billingProvider(fallback) !== billingProvider(primary))) &&
    (!primary?.capabilities.diarization || fallback.capabilities.diarization)
  );
}

/** The model that takes over when `modelId` cannot transcribe. */
export function fallbackFor(
  modelId: string,
  models: ModelDescriptor[],
  { fallback_model_id }: Pick<TranscriptionOptions, "fallback_model_id">,
): ModelDescriptor | undefined {
  const primary = models.find((model) => model.id === modelId);
  return models.find(
    (model) => model.id === fallback_model_id && canTakeOver(primary, model),
  );
}

export function normalizeTranscriptionOptions(
  model: ModelDescriptor | undefined,
  models: ModelDescriptor[],
  requested: TranscriptionOptions,
): TranscriptionOptions {
  const streaming = model?.capabilities.streaming;
  const fallback = models.find(
    (candidate) => candidate.id === requested.fallback_model_id,
  );
  return {
    streaming_enabled:
      streaming === "required" ||
      (streaming === "optional" && requested.streaming_enabled),
    fallback_model_id:
      fallback && canTakeOver(model, fallback) ? fallback.id : null,
  };
}
