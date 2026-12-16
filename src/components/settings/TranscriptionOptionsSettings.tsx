import { cloudCredentialLabel } from "@/components/ModelManager";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  availableFallbackModels,
  formatModelLabel,
  normalizeTranscriptionOptions,
} from "@/lib/models";
import type { AppSettings, AppSnapshot, ModelDescriptor } from "@/lib/types";
import {
  SettingSelect,
  SettingSwitch,
  SettingsCard,
} from "./settings-controls";

const NO_FALLBACK = "__none__";

type FallbackCredentials = Pick<
  AppSnapshot,
  | "openrouter_key_configured"
  | "openai_key_configured"
  | "soniox_key_configured"
  | "custom_endpoint"
>;

function credentialsSaved(
  credentials: FallbackCredentials,
  providerRuntime: string,
) {
  switch (providerRuntime) {
    case "openrouter-stt":
      return credentials.openrouter_key_configured;
    case "openai-stt":
      return credentials.openai_key_configured;
    case "soniox-async-stt":
      return credentials.soniox_key_configured;
    case "custom-endpoint-stt":
      return credentials.custom_endpoint !== null;
    default:
      return true;
  }
}

export function transcriptionFallbackOptions(
  models: ModelDescriptor[],
  selectedModelId: string | undefined,
  persistedFallbackId: string | null,
) {
  const ready = availableFallbackModels(
    models,
    models.find((model) => model.id === selectedModelId),
  );
  const persistedIsUnavailable = Boolean(
    persistedFallbackId &&
      !ready.some((model) => model.id === persistedFallbackId),
  );
  return {
    ready,
    persistedIsUnavailable,
    options: [
      { value: NO_FALLBACK, label: "None" },
      ...ready.map((model) => ({
        value: model.id,
        label: model.display_name,
      })),
      ...(persistedIsUnavailable && persistedFallbackId
        ? [
            {
              value: persistedFallbackId,
              label: `${formatModelLabel(persistedFallbackId, models)} (Unavailable)`,
            },
          ]
        : []),
    ],
  };
}

export function TranscriptionOptionsSettings({
  settings,
  models,
  credentials,
  onPatch,
}: {
  settings: AppSettings;
  models: ModelDescriptor[];
  credentials: FallbackCredentials;
  onPatch: (patch: Partial<AppSettings>) => void;
}) {
  const selectedModel = models.find(
    (model) => model.id === settings.selected_model,
  );
  const requested = settings.transcription_options;
  const effective = normalizeTranscriptionOptions(
    selectedModel,
    models,
    requested,
  );
  const fallbackChoices = transcriptionFallbackOptions(
    models,
    selectedModel?.id,
    requested.cost_limit_fallback_model_id,
  );
  const fallbackModels = fallbackChoices.ready;
  const fallbackId = requested.cost_limit_fallback_model_id;
  const selectedFallback = fallbackModels.find(
    (model) => model.id === fallbackId,
  );
  const unavailableFallback = fallbackChoices.persistedIsUnavailable;
  const streamingCapability =
    selectedModel?.capabilities.streaming ?? "unsupported";
  const streamingDescription =
    streamingCapability === "required"
      ? "Streaming is required by GPT Live Transcribe and stays on."
      : streamingCapability === "optional"
        ? "Receive partial transcript updates while the API processes audio."
        : "The selected model does not support streaming.";
  const fallbackAllowed = Boolean(selectedModel && !selectedModel.offline);
  const fallbackCanEnable = fallbackAllowed && Boolean(selectedFallback);
  const missingCredential =
    fallbackAllowed &&
    selectedFallback &&
    !credentialsSaved(credentials, selectedFallback.provider_runtime)
      ? cloudCredentialLabel(selectedFallback.provider_runtime)
      : null;

  const patchOptions = (next: AppSettings["transcription_options"]) =>
    onPatch({ transcription_options: next });

  return (
    <SettingsCard
      title="Transcription options"
      description="Capability-aware API behavior and cost-limit recovery."
    >
      <SettingSwitch
        label="Streaming"
        description={streamingDescription}
        checked={effective.streaming_enabled}
        disabled={streamingCapability !== "optional"}
        title={
          streamingCapability === "required"
            ? "Required by this model"
            : streamingCapability === "unsupported"
              ? "Not supported by this model"
              : undefined
        }
        onCheckedChange={(streamingEnabled) =>
          patchOptions({
            ...requested,
            streaming_enabled: streamingEnabled,
          })
        }
      />
      <SettingSwitch
        label="Cost-limit fallback"
        description="Retry once with the selected fallback model only when the API reports an exhausted balance or spend limit."
        checked={effective.cost_limit_fallback_enabled}
        disabled={!fallbackCanEnable}
        title={
          fallbackAllowed
            ? fallbackCanEnable
              ? undefined
              : "Choose an available fallback model first"
            : "Fallback is only used from API models"
        }
        onCheckedChange={(enabled) =>
          patchOptions({
            ...requested,
            cost_limit_fallback_enabled: enabled,
          })
        }
      />
      <SettingSelect
        label="Fallback model"
        description="Lists ready on-device models and file-capable API models from a different provider."
        value={fallbackId ?? NO_FALLBACK}
        options={fallbackChoices.options}
        disabled={!fallbackAllowed}
        onValueChange={(modelId) =>
          patchOptions({
            ...requested,
            cost_limit_fallback_enabled:
              modelId === NO_FALLBACK
                ? false
                : requested.cost_limit_fallback_enabled,
            cost_limit_fallback_model_id:
              modelId === NO_FALLBACK ? null : modelId,
          })
        }
      />
      {missingCredential && selectedFallback ? (
        <div className="transcription-fallback-unavailable">
          <span>{selectedFallback.display_name}</span>
          <StatusBadge tone="warning">{missingCredential}</StatusBadge>
        </div>
      ) : null}
      {unavailableFallback && fallbackId ? (
        <div className="transcription-fallback-unavailable">
          <span>{formatModelLabel(fallbackId, models)}</span>
          <StatusBadge tone="warning">Unavailable</StatusBadge>
        </div>
      ) : null}
    </SettingsCard>
  );
}
