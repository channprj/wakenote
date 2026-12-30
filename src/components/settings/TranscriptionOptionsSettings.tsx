import { modelProvider, type ProviderCredentials } from "@/lib/model-choice";
import {
  billingProvider,
  canTakeOver,
  formatModelLabel,
  groupModelsByLocation,
  isUsableModel,
  normalizeTranscriptionOptions,
} from "@/lib/models";
import type { AppSettings, ModelDescriptor } from "@/lib/types";
import { OpenSettingButton, SettingNotice } from "./SettingNotice";
import { SettingSelect, SettingSwitch } from "./settings-controls";

const NO_FALLBACK = "__none__";

interface OptionProps {
  settings: AppSettings;
  models: ModelDescriptor[];
  onPatch: (patch: Partial<AppSettings>) => void;
}

export function StreamingSetting({ settings, models, onPatch }: OptionProps) {
  const selected = models.find((model) => model.id === settings.selected_model);
  const requested = settings.transcription_options;
  const streaming = selected?.capabilities.streaming ?? "unsupported";
  return (
    <SettingSwitch
      label="Streaming"
      description={
        {
          required: `${selected?.display_name} always streams.`,
          optional: "Shows text while the provider is still working.",
          unsupported: `${selected?.display_name ?? "The model in use"} does not support streaming.`,
        }[streaming]
      }
      checked={
        normalizeTranscriptionOptions(selected, models, requested)
          .streaming_enabled
      }
      disabled={streaming !== "optional"}
      onCheckedChange={(streaming_enabled) =>
        onPatch({
          transcription_options: { ...requested, streaming_enabled },
        })
      }
    />
  );
}

/** Dictation and meetings can use other models, so this is never disabled. */
export function FallbackModelSetting({
  settings,
  models,
  credentials,
  onPatch,
}: OptionProps & { credentials: ProviderCredentials }) {
  const requested = settings.transcription_options;
  const chosen = requested.fallback_model_id;
  return (
    <>
      <SettingSelect
        label="Fallback model"
        description="Transcribes instead when the chosen model can't, for example when its server is unreachable or a budget runs out."
        value={chosen ?? NO_FALLBACK}
        options={fallbackOptions(models, chosen)}
        onValueChange={(choice) =>
          onPatch({
            transcription_options: {
              ...requested,
              fallback_model_id: choice === NO_FALLBACK ? null : choice,
            },
          })
        }
      />
      <FallbackNotice
        settings={settings}
        models={models}
        credentials={credentials}
      />
    </>
  );
}

function fallbackOptions(models: ModelDescriptor[], chosen: string | null) {
  const usable = groupModelsByLocation(
    models.filter(
      (model) => model.capabilities.file_transcription && isUsableModel(model),
    ),
  ).flatMap((group) => group.models);
  return [
    { value: NO_FALLBACK, label: "None, show the error" },
    ...usable.map((model) => ({ value: model.id, label: model.display_name })),
    ...(chosen && !usable.some((model) => model.id === chosen)
      ? [
          {
            value: chosen,
            label: `${formatModelLabel(chosen, models)} (unavailable)`,
          },
        ]
      : []),
  ];
}

/** Why the chosen fallback cannot take over for the model in use. */
function FallbackNotice({
  settings,
  models,
  credentials,
}: {
  settings: AppSettings;
  models: ModelDescriptor[];
  credentials: ProviderCredentials;
}) {
  const primaryId = settings.selected_model;
  const fallbackId = settings.transcription_options.fallback_model_id;
  if (!fallbackId || fallbackId === primaryId) return null;
  const primary = models.find((model) => model.id === primaryId);
  const fallback = models.find((model) => model.id === fallbackId);
  const name = formatModelLabel(fallbackId, models);
  const inUse = formatModelLabel(primaryId, models);
  // Reasons that downloading or connecting would not change come first.
  if (fallback && !fallback.offline) {
    if (!primary || primary.offline) {
      return (
        <SettingNotice>
          Audio for {inUse} stays on this Mac, so {name} does not take over for
          it.
        </SettingNotice>
      );
    }
    if (billingProvider(fallback) === billingProvider(primary)) {
      return (
        <SettingNotice>
          {name} and {inUse} use the same account, so {name} does not take over
          for it.
        </SettingNotice>
      );
    }
  }
  if (
    fallback &&
    primary?.capabilities.diarization &&
    !fallback.capabilities.diarization
  ) {
    return (
      <SettingNotice>
        {name} cannot tell speakers apart, so it does not take over for {inUse}.
      </SettingNotice>
    );
  }
  const provider = fallback && modelProvider(fallback);
  if (provider && !provider.isConnected(credentials)) {
    return (
      <SettingNotice
        action={
          <OpenSettingButton section="integrations" setting={provider.name}>
            Set up
          </OpenSettingButton>
        }
      >
        {name} needs {provider.needs} to take over.
      </SettingNotice>
    );
  }
  return fallback && canTakeOver(primary, fallback) ? null : (
    <SettingNotice>
      {name} is not available, so nothing takes over. Download it or choose
      another model.
    </SettingNotice>
  );
}
