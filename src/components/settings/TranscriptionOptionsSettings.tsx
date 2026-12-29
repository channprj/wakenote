import { Button } from "@/components/ui/button";
import { modelProvider, type ProviderCredentials } from "@/lib/model-choice";
import {
  availableFallbackModels,
  formatModelLabel,
  normalizeTranscriptionOptions,
} from "@/lib/models";
import type { AppSettings, ModelDescriptor } from "@/lib/types";
import { openIntegration } from "./open-integration";
import { SettingNotice } from "./SettingNotice";
import {
  SettingsDisclosure,
  SettingSelect,
  SettingSwitch,
} from "./settings-controls";

const NO_FALLBACK = "__none__";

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
      { value: NO_FALLBACK, label: "Stop and show the error" },
      ...ready.map((model) => ({
        value: model.id,
        label: model.display_name,
      })),
      ...(persistedIsUnavailable && persistedFallbackId
        ? [
            {
              value: persistedFallbackId,
              label: `${formatModelLabel(persistedFallbackId, models)} (unavailable)`,
            },
          ]
        : []),
    ],
  };
}

/** Options of cloud models. With a model on this Mac each row says why it rests. */
export function TranscriptionOptionsSettings({
  settings,
  models,
  credentials,
  onPatch,
}: {
  settings: AppSettings;
  models: ModelDescriptor[];
  credentials: ProviderCredentials;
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
  const usesCloud = Boolean(selectedModel && !selectedModel.offline);
  // The switch and the model are saved separately, but one choice sets both.
  const fallbackId = requested.cost_limit_fallback_enabled
    ? requested.cost_limit_fallback_model_id
    : null;
  const fallback = transcriptionFallbackOptions(
    models,
    selectedModel?.id,
    fallbackId,
  );
  const fallbackModel = fallback.ready.find((model) => model.id === fallbackId);
  const fallbackProvider = fallbackModel && modelProvider(fallbackModel);
  const missingProvider =
    usesCloud && fallbackProvider && !fallbackProvider.isConnected(credentials)
      ? fallbackProvider
      : null;
  const streaming = selectedModel?.capabilities.streaming ?? "unsupported";

  const patchOptions = (next: Partial<AppSettings["transcription_options"]>) =>
    onPatch({ transcription_options: { ...requested, ...next } });

  return (
    <SettingsDisclosure
      title="Cloud model options"
      description="Streaming, and what happens when a provider's budget runs out."
      defaultOpen={usesCloud}
    >
      <SettingSwitch
        label="Streaming"
        description={
          {
            required: `${selectedModel?.display_name} always streams.`,
            optional: "Shows text while the provider is still working.",
            unsupported: `${selectedModel?.display_name ?? "The model in use"} does not support streaming.`,
          }[streaming]
        }
        checked={effective.streaming_enabled}
        disabled={streaming !== "optional"}
        onCheckedChange={(streaming_enabled) =>
          patchOptions({ streaming_enabled })
        }
      />
      <SettingSelect
        label="When the budget runs out"
        description={
          usesCloud
            ? "If the provider reports no balance or a spend limit, tries once more with this model. It can be a model on this Mac or from another provider."
            : "Only used while a cloud model is in use."
        }
        value={fallbackId ?? NO_FALLBACK}
        options={fallback.options}
        disabled={!usesCloud}
        onValueChange={(choice) =>
          patchOptions({
            cost_limit_fallback_enabled: choice !== NO_FALLBACK,
            cost_limit_fallback_model_id:
              choice === NO_FALLBACK ? null : choice,
          })
        }
      />
      {missingProvider && fallbackModel ? (
        <SettingNotice
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => openIntegration(missingProvider.name)}
            >
              Set up
            </Button>
          }
        >
          {fallbackModel.display_name} needs {missingProvider.needs} to take
          over.
        </SettingNotice>
      ) : null}
      {usesCloud && fallback.persistedIsUnavailable && fallbackId ? (
        <SettingNotice>
          {formatModelLabel(fallbackId, models)} is not available, so nothing
          takes over. Download it or choose another model.
        </SettingNotice>
      ) : null}
    </SettingsDisclosure>
  );
}
