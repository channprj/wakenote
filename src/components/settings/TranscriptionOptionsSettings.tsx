import {
  isBuiltInModel,
  isModelBusy,
  joinWords,
  modelAction,
  modelProvider,
  type ProviderCredentials,
  speakerLabels,
} from "@/lib/model-choice";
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
  const fallback = models.find((model) => model.id === chosen);
  // Speaker labels start off with these models, so this is no warning.
  const canLabelSpeakers = [settings.selected_model, settings.meeting_model]
    .map((id) => speakerLabels(models.find((model) => model.id === id)))
    .some((labels) => labels && !labels.onByDefault);
  return (
    <>
      <SettingSelect
        label="Fallback model"
        description={`Transcribes instead when the chosen model can't, for example when its server is unreachable or a budget runs out.${
          canLabelSpeakers && fallback && !speakerLabels(fallback)
            ? ` Not for meetings with speaker labels, because ${fallback.display_name} cannot tell speakers apart.`
            : ""
        }`}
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
      <FallbackNotices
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

/** Why the chosen fallback cannot take over, for each model it has to cover. */
function FallbackNotices({
  settings,
  models,
  credentials,
}: {
  settings: AppSettings;
  models: ModelDescriptor[];
  credentials: ProviderCredentials;
}) {
  const inUse = settings.selected_model;
  const fallbackId = settings.transcription_options.fallback_model_id;
  if (!fallbackId) return null;
  const problemFor = (primaryId: string, feature?: string) =>
    fallbackProblem(primaryId, fallbackId, models, credentials, feature);
  const main = problemFor(inUse);
  // Dictation and meetings add to this only with a cloud model of their own.
  const features = new Map<string, string[]>();
  for (const [feature, id] of [
    ...(settings.dictation_enabled
      ? [["dictation", settings.dictation_model]]
      : []),
    ["meetings", settings.meeting_model],
  ]) {
    const cloud = models.find((model) => model.id === id)?.offline === false;
    if (cloud && id !== inUse) {
      features.set(id, [...(features.get(id) ?? []), feature]);
    }
  }
  const others = [...features].map(([id, names]) => ({
    id,
    names,
    problem: problemFor(id, joinWords(names)),
  }));
  // A problem with the fallback itself needs saying only once.
  const blocked = others.filter(({ problem }) => problem?.ofFallback);
  const problems = [
    main,
    ...others
      .filter((other) => !blocked.includes(other))
      .map(({ problem }) => problem),
    main?.ofFallback || !blocked.length
      ? null
      : problemFor(
          blocked[0].id,
          joinWords(blocked.flatMap(({ names }) => names)),
        ),
  ];
  return problems.map((problem) =>
    problem ? (
      <SettingNotice
        key={problem.text}
        action={
          problem.setUp ? (
            <OpenSettingButton section="integrations" setting={problem.setUp}>
              Set up
            </OpenSettingButton>
          ) : null
        }
      >
        {problem.text}
      </SettingNotice>
    ) : null,
  );
}

/** `feature` is unset for the model in use. */
function fallbackProblem(
  primaryId: string,
  fallbackId: string,
  models: ModelDescriptor[],
  credentials: ProviderCredentials,
  feature?: string,
): { text: string; setUp?: string; ofFallback?: boolean } | null {
  if (fallbackId === primaryId) return null;
  const primary = models.find((model) => model.id === primaryId);
  const fallback = models.find((model) => model.id === fallbackId);
  const name = formatModelLabel(fallbackId, models);
  const primaryName = formatModelLabel(primaryId, models);
  const forFeature = feature ? ` for ${feature}` : "";
  // Reasons that downloading or connecting would not change come first.
  if (fallback && !fallback.offline) {
    if (!primary || primary.offline) {
      return {
        text: `Audio for ${primaryName} stays on this Mac, so ${name} does not take over for it.`,
      };
    }
    if (billingProvider(fallback) === billingProvider(primary)) {
      return {
        text: `${name} and ${primaryName} use the same account, so ${name} does not take over for ${feature ?? "it"}.`,
      };
    }
  }
  if (
    fallback &&
    speakerLabels(primary)?.onByDefault &&
    !speakerLabels(fallback)
  ) {
    return {
      text: `${name} cannot tell speakers apart, so it does not take over for meetings with speaker labels.`,
    };
  }
  const provider = fallback && modelProvider(fallback);
  if (provider && !provider.isConnected(credentials)) {
    return {
      text: `${name} needs ${provider.needs} to take over${forFeature}.`,
      setUp: provider.name,
      ofFallback: true,
    };
  }
  if (fallback && canTakeOver(primary, fallback)) return null;
  if (fallback && isModelBusy(fallback.status)) {
    return {
      text: `${name} takes over${forFeature} once it is downloaded.`,
      ofFallback: true,
    };
  }
  if (fallback && isBuiltInModel(fallback)) {
    return {
      text: `${name} is missing from the app, so nothing takes over${forFeature}. Install WakeNote again or choose another model.`,
      ofFallback: true,
    };
  }
  const action =
    fallback && modelAction(fallback, { selected: false, connected: true });
  const remedy =
    action === "download" || action === "retry"
      ? "Download it or choose another model."
      : "Choose another model.";
  return {
    text: `${name} is not available, so nothing takes over${forFeature}. ${remedy}`,
    ofFallback: true,
  };
}
