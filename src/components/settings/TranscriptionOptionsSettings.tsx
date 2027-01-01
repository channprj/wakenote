import { t, translate, verbatim } from "@/i18n";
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
          required: t("{name} always streams.", {
            name: translate(selected?.display_name ?? ""),
          }),
          optional: "Shows text while the provider is still working." as const,
          unsupported: selected
            ? t("{name} does not support streaming.", {
                name: translate(selected.display_name),
              })
            : t("The model in use does not support streaming."),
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
        description={
          canLabelSpeakers && fallback && !speakerLabels(fallback)
            ? t(
                "Transcribes instead when the chosen model can't, for example when its server is unreachable or a budget runs out. Not for meetings with speaker labels, because {name} cannot tell speakers apart.",
                { name: translate(fallback.display_name) },
              )
            : "Transcribes instead when the chosen model can't, for example when its server is unreachable or a budget runs out."
        }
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
    { value: NO_FALLBACK, label: "None, show the error" as const },
    ...usable.map((model) => ({
      value: model.id,
      label: translate(model.display_name),
    })),
    ...(chosen && !usable.some((model) => model.id === chosen)
      ? [
          {
            value: chosen,
            label: t("{name} (unavailable)", {
              name: formatModelLabel(chosen, models),
            }),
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
  const featureList = (names: readonly ("dictation" | "meetings")[]) =>
    joinWords(names.map((name) => t(name)));
  const problemFor = (primaryId: string, feature?: string) =>
    fallbackProblem(primaryId, fallbackId, models, credentials, feature);
  const main = problemFor(inUse);
  // Dictation and meetings add to this only with a cloud model of their own.
  const features = new Map<string, ("dictation" | "meetings")[]>();
  for (const [feature, id] of [
    ...(settings.dictation_enabled
      ? [["dictation", settings.dictation_model] as const]
      : []),
    ["meetings", settings.meeting_model] as const,
  ]) {
    const cloud = models.find((model) => model.id === id)?.offline === false;
    if (cloud && id !== inUse) {
      features.set(id, [...(features.get(id) ?? []), feature]);
    }
  }
  const others = [...features].map(([id, names]) => ({
    id,
    names,
    problem: problemFor(id, featureList(names)),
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
          featureList(blocked.flatMap(({ names }) => names)),
        ),
  ];
  return problems.map((problem) =>
    problem ? (
      <SettingNotice
        key={problem.text}
        action={
          problem.setUp ? (
            <OpenSettingButton
              section="integrations"
              setting={verbatim(problem.setUp)}
            >
              {t("Set up")}
            </OpenSettingButton>
          ) : null
        }
      >
        {verbatim(problem.text)}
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
  // Reasons that downloading or connecting would not change come first.
  if (fallback && !fallback.offline) {
    if (!primary || primary.offline) {
      return {
        text: t(
          "Audio for {primaryName} stays on this Mac, so {name} does not take over for it.",
          { primaryName, name },
        ),
      };
    }
    if (billingProvider(fallback) === billingProvider(primary)) {
      return {
        text: feature
          ? t(
              "{name} and {primaryName} use the same account, so {name} does not take over for {feature}.",
              { name, primaryName, feature },
            )
          : t(
              "{name} and {primaryName} use the same account, so {name} does not take over for it.",
              { name, primaryName },
            ),
      };
    }
  }
  if (
    fallback &&
    speakerLabels(primary)?.onByDefault &&
    !speakerLabels(fallback)
  ) {
    return {
      text: t(
        "{name} cannot tell speakers apart, so it does not take over for meetings with speaker labels.",
        { name },
      ),
    };
  }
  const provider = fallback && modelProvider(fallback);
  if (provider && !provider.isConnected(credentials)) {
    const needs = translate(provider.needs);
    return {
      text: feature
        ? t("{name} needs {needs} to take over for {feature}.", {
            name,
            needs,
            feature,
          })
        : t("{name} needs {needs} to take over.", { name, needs }),
      setUp: provider.name,
      ofFallback: true,
    };
  }
  if (fallback && canTakeOver(primary, fallback)) return null;
  if (fallback && isModelBusy(fallback.status)) {
    return {
      text: feature
        ? t("{name} takes over for {feature} once it is downloaded.", {
            name,
            feature,
          })
        : t("{name} takes over once it is downloaded.", { name }),
      ofFallback: true,
    };
  }
  if (fallback && isBuiltInModel(fallback)) {
    const missing = feature
      ? t(
          "{name} is missing from the app, so nothing takes over for {feature}.",
          {
            name,
            feature,
          },
        )
      : t("{name} is missing from the app, so nothing takes over.", { name });
    return {
      text: `${missing} ${t("Install WakeNote again or choose another model.")}`,
      ofFallback: true,
    };
  }
  const action =
    fallback && modelAction(fallback, { selected: false, connected: true });
  const remedy =
    action === "download" || action === "retry"
      ? t("Download it or choose another model.")
      : t("Choose another model.");
  const unavailable = feature
    ? t("{name} is not available, so nothing takes over for {feature}.", {
        name,
        feature,
      })
    : t("{name} is not available, so nothing takes over.", { name });
  return {
    text: `${unavailable} ${remedy}`,
    ofFallback: true,
  };
}
