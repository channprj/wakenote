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

export function resolveMeetingModelId(
  configuredModelId: string,
  legacySelectedModelId: string,
  models: ModelDescriptor[],
) {
  const available = meetingTranscriptionModels(models);
  const configured = configuredModelId.trim();
  if (available.some((model) => model.id === configured)) {
    return configured;
  }
  if (available.some((model) => model.id === legacySelectedModelId)) {
    return legacySelectedModelId;
  }
  return available[0]?.id ?? "";
}

const billingProvider = (model: ModelDescriptor) =>
  model.provider_runtime.split("-")[0];

// Mirrors validate_model_options in src-tauri/src/models.rs.
function isCostLimitFallback(
  primary: ModelDescriptor,
  candidate: ModelDescriptor,
) {
  return (
    candidate.id !== primary.id &&
    // A billing limit covers the whole provider account, so an API fallback
    // has to bill a different provider. Runtime ids start with that provider:
    // openai-stt, openai-realtime, soniox-...
    (candidate.offline ||
      billingProvider(candidate) !== billingProvider(primary)) &&
    candidate.capabilities.file_transcription &&
    (candidate.status === "ready" || candidate.status === "installed") &&
    (!primary.capabilities.diarization || candidate.capabilities.diarization)
  );
}

export function availableFallbackModels(
  models: ModelDescriptor[],
  primary: ModelDescriptor | undefined,
) {
  return primary
    ? models.filter((candidate) => isCostLimitFallback(primary, candidate))
    : [];
}

export function normalizeTranscriptionOptions(
  model: ModelDescriptor | undefined,
  models: ModelDescriptor[],
  requested: TranscriptionOptions,
): TranscriptionOptions {
  const normalized = { ...requested };
  if (!model) {
    return {
      ...normalized,
      streaming_enabled: false,
      cost_limit_fallback_enabled: false,
    };
  }

  if (model.capabilities.streaming === "required") {
    normalized.streaming_enabled = true;
  } else if (model.capabilities.streaming === "unsupported") {
    normalized.streaming_enabled = false;
  }

  const fallback = models.find(
    (candidate) => candidate.id === requested.cost_limit_fallback_model_id,
  );
  const fallbackAvailable =
    !model.offline && Boolean(fallback && isCostLimitFallback(model, fallback));
  normalized.cost_limit_fallback_enabled =
    requested.cost_limit_fallback_enabled && fallbackAvailable;
  return normalized;
}
