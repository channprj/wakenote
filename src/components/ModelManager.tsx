import {
  CheckIcon,
  CloudIcon,
  EllipsisIcon,
  LaptopIcon,
  ShieldCheckIcon,
  Trash2Icon,
} from "lucide-react";
import { memo, type ReactNode, useCallback, useState } from "react";
import { ConfirmDialog } from "@/components/settings/ConfirmDialog";
import { SettingNotice } from "@/components/settings/SettingNotice";
import { SettingsGroup } from "@/components/settings/settings-controls";
import { settingId } from "@/components/settings/setting-id";
import { t, translate, useLanguage } from "@/i18n";
import { backendText } from "@/i18n/backend";
import {
  accuracyWord,
  formatModelSize,
  isBuiltInModel,
  isModelBusy,
  joinWords,
  languageSummary,
  modelAction,
  modelExtras,
  modelLocation,
  type ModelLocation,
  modelProblem,
  modelProgressLabel,
  modelProvider,
  modelsByQuality,
  modelUses,
  type ProviderCredentials,
  serverSummary,
  SPEECH_SERVER_MODEL,
  speedWord,
  withConnections,
} from "@/lib/model-choice";
import { fallbackFor } from "@/lib/models";
import type { AppSettings, ModelDescriptor } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Segmented } from "./Segmented";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Progress } from "./ui/progress";

export interface ModelActions {
  onUse: (modelId: string) => void;
  onVerify: (modelId: string) => void;
  onDownload: (modelId: string) => void;
  onCancelDownload: (modelId: string) => void;
  onDelete: (modelId: string) => void;
  /** Opens where the provider's key is entered. */
  onConnect: (provider: string) => void;
}

const LOCATIONS = [
  {
    value: "local",
    label: "On this Mac",
    icon: LaptopIcon,
    description: "Audio stays on this Mac, and there is nothing to pay.",
  },
  {
    value: "cloud",
    label: "Cloud",
    icon: CloudIcon,
    description:
      "Audio is sent to the provider or server you choose. Providers bill you by use.",
  },
] as const;

const BUILT_IN_MISSING =
  "Its files are missing from the app. Install WakeNote again.";

/** Nobody has measured the user's own server, so it has no speed or accuracy. */
const isSpeechServer = ({ id }: ModelDescriptor) => id === SPEECH_SERVER_MODEL;

/** The model in use, then every model to choose from. */
export function ModelManager({
  models,
  settings,
  credentials,
  actions,
  children,
}: {
  models: ModelDescriptor[];
  settings: Pick<
    AppSettings,
    | "selected_model"
    | "dictation_model"
    | "meeting_model"
    | "transcription_options"
  >;
  credentials: ProviderCredentials;
  /** Keep the object stable: rows render again when it changes. */
  actions: ModelActions;
  /** Rows that belong with the model in use. */
  children?: ReactNode;
}) {
  const selected = models.find((model) => model.id === settings.selected_model);
  const [chosenLocation, setLocation] = useState<ModelLocation | null>(null);
  const location =
    chosenLocation ?? (selected ? modelLocation(selected) : "local");
  const [deleting, setDeleting] = useState<ModelDescriptor | null>(null);
  const [confirming, setConfirming] = useState(false);
  const askToDelete = useCallback((model: ModelDescriptor) => {
    setDeleting(model);
    setConfirming(true);
  }, []);
  const isConnected = (model: ModelDescriptor) =>
    modelProvider(model)?.isConnected(credentials) ?? true;
  const server = credentials.custom_endpoint
    ? serverSummary(credentials.custom_endpoint)
    : null;

  return (
    <>
      <SettingsGroup title="Model in use">
        <ModelInUse
          model={selected}
          modelId={settings.selected_model}
          connected={selected ? isConnected(selected) : true}
          server={server}
          fallback={fallbackFor(
            settings.selected_model,
            withConnections(models, credentials),
            settings.transcription_options,
          )}
          actions={actions}
        />
        {children}
      </SettingsGroup>
      <SettingsGroup
        title="Choose a model"
        description={
          LOCATIONS.find((choice) => choice.value === location)!.description
        }
        action={
          <Segmented
            label={t("Where models run")}
            value={location}
            options={LOCATIONS.map((choice) => ({
              ...choice,
              label: t(choice.label),
            }))}
            onChange={setLocation}
          />
        }
        className="@container"
      >
        <ColumnTitles location={location} />
        <ul
          aria-label={
            location === "local" ? t("Models on this Mac") : t("Cloud models")
          }
          className="divide-y"
        >
          {modelsByQuality(models)
            .filter((model) => modelLocation(model) === location)
            .map((model) => (
              <ModelRow
                key={model.id}
                model={model}
                selected={model.id === settings.selected_model}
                connected={isConnected(model)}
                server={server}
                uses={joinWords(
                  modelUses(settings, (id) => id === model.id).map((feature) =>
                    translate(feature),
                  ),
                )}
                actions={actions}
                onDelete={askToDelete}
              />
            ))}
        </ul>
      </SettingsGroup>
      {deleting ? (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={t("Delete {name}?", {
            name: translate(deleting.display_name),
          })}
          description={t(
            "This frees {size} on this Mac. You can download it again.",
            { size: formatModelSize(deleting.size_mb) },
          )}
          action="Delete model"
          onConfirm={() => actions.onDelete(deleting.id)}
        />
      ) : null}
    </>
  );
}

function ModelInUse({
  model,
  modelId,
  connected,
  server,
  fallback,
  actions,
}: {
  model: ModelDescriptor | undefined;
  modelId: string;
  connected: boolean;
  /** The model and host of the saved speech server. */
  server: string | null;
  fallback: ModelDescriptor | undefined;
  actions: ModelActions;
}) {
  if (!model) {
    return (
      <SettingNotice>
        <>
          {modelId
            ? t("{name} is not available.", { name: modelId })
            : t("No model is chosen.")}{" "}
          {fallback
            ? t("Until you choose one below, {fallback} transcribes.", {
                fallback: fallback.display_name,
              })
            : t("Choose one below to transcribe.")}
        </>
      </SettingNotice>
    );
  }
  const provider = modelProvider(model);
  const Icon = model.offline ? LaptopIcon : CloudIcon;
  const action = modelAction(model, { selected: true, connected });
  const failure = modelProblem(model);
  const problem =
    failure?.text ?? (isBuiltInModel(model) ? t(BUILT_IN_MISSING) : null);
  const needs = translate(provider?.needs ?? "");
  const languages = languageSummary(model.languages);
  return (
    <>
      <div
        data-setting={settingId("Transcription model")}
        className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3.5 data-[flash=true]:animate-flash"
      >
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground narrow:hidden"
        >
          <Icon className="size-5" />
        </span>
        <div className="-ml-3 min-w-48 flex-1 narrow:ml-0">
          <p className="text-base font-semibold">
            {translate(model.display_name)}
          </p>
          <p className="text-xs text-muted-foreground prose-text">
            {isSpeechServer(model)
              ? server
                ? t("Sends audio to your speech server: {server}.", { server })
                : t("Sends audio to your speech server.")
              : provider
                ? t("Sends audio to {provider}. {languages}.", {
                    provider: translate(provider.name),
                    languages,
                  })
                : t("Runs on this Mac, so audio stays here. {languages}.", {
                    languages,
                  })}
          </p>
        </div>
        {isSpeechServer(model) ? null : (
          <div className="flex gap-5">
            <Meter label="Speed" score={model.speed_score} word={speedWord} />
            <Meter
              label="Accuracy"
              score={model.accuracy_score}
              word={accuracyWord}
            />
          </div>
        )}
      </div>
      {action === "in_use" ? null : (
        <SettingNotice
          action={
            action === "cancel" || action === "none" ? null : (
              <ActionButton
                action={action}
                model={model}
                actions={actions}
                variant="default"
              />
            )
          }
        >
          <span title={failure?.detail && backendText(failure.detail)}>
            {action === "connect"
              ? fallback
                ? t("Until you set up {needs}, {fallback} transcribes.", {
                    needs,
                    fallback: fallback.display_name,
                  })
                : t("Transcription needs {needs} to run.", { needs })
              : action === "cancel"
                ? t("{progress}. Transcription waits until it is ready.", {
                    progress: modelProgressLabel(model),
                  })
                : problem
                  ? fallback
                    ? t(
                        "{problem} Until this model is ready, {fallback} transcribes.",
                        { problem, fallback: fallback.display_name },
                      )
                    : problem
                  : fallback
                    ? t(
                        "Until this model is downloaded, {fallback} transcribes.",
                        { fallback: fallback.display_name },
                      )
                    : t(
                        "This model is not downloaded, so transcription cannot run.",
                      )}
          </span>
        </SettingNotice>
      )}
    </>
  );
}

/** Only models on this Mac have a size to show. */
function columns(location: ModelLocation) {
  return cn(
    "grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-4",
    location === "local"
      ? "@[540px]:grid-cols-[minmax(0,1fr)_76px_76px_56px_116px]"
      : "@[540px]:grid-cols-[minmax(0,1fr)_76px_76px_0px_116px]",
  );
}

function ColumnTitles({ location }: { location: ModelLocation }) {
  // Each value repeats its column's name for screen readers.
  return (
    <div
      aria-hidden="true"
      className={cn(
        "hidden h-8 items-center text-xs text-muted-foreground @[540px]:grid",
        columns(location),
      )}
    >
      <span>{t("Model")}</span>
      <span>{t("Speed")}</span>
      <span>{t("Accuracy")}</span>
      <span>{location === "local" ? t("Size") : ""}</span>
    </div>
  );
}

/** A word people can compare, over a bar for the finer difference. */
function Meter({
  label,
  score,
  word,
  compact = false,
}: {
  label: "Speed" | "Accuracy";
  score: number;
  word: (score: number) => string;
  /** The column title names it in a wide list. */
  compact?: boolean;
}) {
  return (
    <span
      className={cn(
        "flex text-xs",
        compact
          ? "items-center gap-1.5 @[540px]:flex-col @[540px]:items-start @[540px]:gap-1.5"
          : "flex-col gap-1.5",
      )}
    >
      <span>
        <span
          className={cn(
            "text-muted-foreground",
            compact && "@[540px]:sr-only",
            !compact && "block",
          )}
        >
          {t(label)}{" "}
        </span>
        {word(score)}
        <span className="sr-only">{` ${t("({score} of 10)", { score })}`}</span>
      </span>
      <span
        aria-hidden="true"
        className="block h-1 w-14 shrink-0 overflow-hidden rounded-full bg-foreground/10"
      >
        <span
          className="block h-full rounded-full bg-foreground/55"
          style={{ width: `${Math.min(10, Math.max(0, score)) * 10}%` }}
        />
      </span>
    </span>
  );
}

const ModelRow = memo(function ModelRow({
  model,
  selected,
  connected,
  server,
  uses,
  actions,
  onDelete,
}: {
  model: ModelDescriptor;
  selected: boolean;
  connected: boolean;
  server: string | null;
  /** "Dictation and Meetings": features that need this model. */
  uses: string;
  actions: ModelActions;
  onDelete: (model: ModelDescriptor) => void;
}) {
  useLanguage();
  const action = modelAction(model, { selected, connected });
  const busy = isModelBusy(model.status);
  // For the selected model, "Model in use" says it.
  const problem = busy || selected ? null : modelProblem(model);
  const extras = modelExtras(model);
  const builtIn = isBuiltInModel(model);
  const isServer = isSpeechServer(model);
  return (
    <li
      className={cn(
        "grid min-h-14 items-center gap-y-2 py-2",
        columns(modelLocation(model)),
        selected && "bg-primary/8",
      )}
    >
      <div className="min-w-0">
        <p className="text-sm font-medium">{translate(model.display_name)}</p>
        <p
          className="text-xs text-muted-foreground prose-text"
          title={isServer ? undefined : languageSummary(model.languages)}
        >
          {isServer
            ? (server ?? t("A server you run or choose"))
            : [languageSummary(model.languages, 3), ...extras].join(" · ")}
        </p>
      </div>
      {isServer ? null : (
        <div className="col-span-full row-start-2 flex flex-wrap gap-x-4 gap-y-1 @[540px]:contents">
          <Meter
            compact
            label="Speed"
            score={model.speed_score}
            word={speedWord}
          />
          <Meter
            compact
            label="Accuracy"
            score={model.accuracy_score}
            word={accuracyWord}
          />
          <span className="text-xs text-muted-foreground tabular-nums">
            {builtIn ? (
              <>
                {t("Included")}
                <span className="sr-only">{` ${t("with WakeNote")}`}</span>
              </>
            ) : model.offline ? (
              <>
                <span className="sr-only">{`${t("Size")} `}</span>
                {formatModelSize(model.size_mb)}
              </>
            ) : null}
          </span>
        </div>
      )}
      <div className="col-start-2 row-start-1 flex items-center justify-end gap-1 @[540px]:col-start-5">
        {action === "in_use" ? (
          <span className="flex items-center gap-1 pr-1 text-sm font-medium text-primary">
            <CheckIcon className="size-4" aria-hidden="true" />
            {t("In use")}
          </span>
        ) : action === "none" ? null : (
          <ActionButton action={action} model={model} actions={actions} />
        )}
        {builtIn ? (
          // Nothing to check or delete; the space keeps the actions in line.
          <span className="size-7" />
        ) : (
          <ModelMenu
            model={model}
            uses={uses}
            actions={actions}
            onDelete={onDelete}
          />
        )}
      </div>
      {busy ? (
        <div className="col-span-full flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
          <span className="min-w-28">{modelProgressLabel(model)}</span>
          {typeof model.download_progress === "number" ? (
            <Progress
              value={model.download_progress}
              aria-label={t("{name} download", {
                name: translate(model.display_name),
              })}
            />
          ) : null}
        </div>
      ) : problem ? (
        <p
          className={cn(
            "col-span-full text-xs prose-text",
            problem.failed ? "text-destructive" : "text-muted-foreground",
          )}
          title={problem.detail && backendText(problem.detail)}
        >
          {problem.text}
        </p>
      ) : action === "none" && !(builtIn && selected) ? (
        <p className="col-span-full text-xs text-muted-foreground">
          {builtIn
            ? t(BUILT_IN_MISSING)
            : t(
                "Has no download. Put its file in the model folder, then choose Check files.",
              )}
        </p>
      ) : null}
    </li>
  );
});

const ACTION_LABELS = {
  use: "Use",
  download: "Download",
  retry: "Retry",
  cancel: "Cancel",
  connect: "Set up key",
} as const;

/** What a screen reader hears, with the model the button is for. */
const ACTION_NAMES = {
  Use: "Use {name}",
  Download: "Download {name}",
  Retry: "Retry {name}",
  Cancel: "Cancel download of {name}",
  "Set up key": "Set up key {name}",
  "Set up": "Set up {name}",
} as const;

function ActionButton({
  action,
  model,
  actions,
  variant = "outline",
}: {
  action: keyof typeof ACTION_LABELS;
  model: ModelDescriptor;
  actions: ModelActions;
  variant?: "default" | "outline";
}) {
  const run = {
    use: () => actions.onUse(model.id),
    download: () => actions.onDownload(model.id),
    retry: () => actions.onDownload(model.id),
    cancel: () => actions.onCancelDownload(model.id),
    connect: () => {
      const provider = modelProvider(model);
      if (provider) actions.onConnect(provider.name);
    },
  }[action];
  const label =
    action === "connect" && isSpeechServer(model)
      ? "Set up"
      : ACTION_LABELS[action];
  return (
    <Button
      type="button"
      size="sm"
      variant={variant}
      aria-label={t(ACTION_NAMES[label], {
        name: translate(model.display_name),
      })}
      onClick={run}
    >
      {t(label)}{" "}
      <span className="sr-only">{translate(model.display_name)}</span>
    </Button>
  );
}

function ModelMenu({
  model,
  uses,
  actions,
  onDelete,
}: {
  model: ModelDescriptor;
  uses: string;
  actions: ModelActions;
  onDelete: (model: ModelDescriptor) => void;
}) {
  const provider = modelProvider(model);
  const busy = isModelBusy(model.status);
  let items: ReactNode = null;
  if (provider) {
    items = (
      <DropdownMenuItem onSelect={() => actions.onConnect(provider.name)}>
        <CloudIcon />
        {t("{name} settings", { name: translate(provider.name) })}
      </DropdownMenuItem>
    );
  } else if (!busy) {
    items = (
      <>
        <DropdownMenuItem onSelect={() => actions.onVerify(model.id)}>
          <ShieldCheckIcon />
          {t("Check files")}
        </DropdownMenuItem>
        {model.status === "missing" ? null : (
          <DropdownMenuItem
            variant="destructive"
            disabled={uses !== ""}
            onSelect={() => onDelete(model)}
          >
            <Trash2Icon />
            {t("Delete…")}
          </DropdownMenuItem>
        )}
        {model.status !== "missing" && uses ? (
          <p className="px-2 pb-1.5 text-xs text-muted-foreground">
            {t(
              uses.includes(" ")
                ? "{features} use this model, so it cannot be deleted."
                : "{features} uses this model, so it cannot be deleted.",
              { features: uses },
            )}
          </p>
        ) : null}
      </>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={t("More for {name}", {
            name: translate(model.display_name),
          })}
        >
          <EllipsisIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {items}
        {items ? <DropdownMenuSeparator /> : null}
        <DropdownMenuLabel className="font-normal">
          {[...new Set([model.engine, model.provider_runtime])].join(" · ")}
        </DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
