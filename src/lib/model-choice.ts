import { currentLanguage, locale, t, type Text, translate } from "@/i18n";
import { backendText } from "@/i18n/backend";
import type {
  AppSettings,
  AppSnapshot,
  CustomEndpointStatus,
  ModelDescriptor,
  ModelStatus,
} from "./types";

export type ModelLocation = "local" | "cloud";

export function modelLocation(
  model: Pick<ModelDescriptor, "offline">,
): ModelLocation {
  return model.offline ? "local" : "cloud";
}

/** Ships inside the app, so there is nothing to download, check, or delete. */
export function isBuiltInModel({
  provider_runtime,
}: Pick<ModelDescriptor, "provider_runtime">) {
  return provider_runtime === "tinyasr";
}

/**
 * The built-in model, then most accurate first, then fastest: an order that
 * using a model never changes.
 */
export function modelsByQuality<T extends ModelDescriptor>(
  models: readonly T[],
): T[] {
  return [...models].sort(
    (a, b) =>
      Number(isBuiltInModel(b)) - Number(isBuiltInModel(a)) ||
      b.accuracy_score - a.accuracy_score ||
      b.speed_score - a.speed_score ||
      a.display_name.localeCompare(b.display_name),
  );
}

export function speedWord(score: number): string {
  if (score >= 9) return t("Very fast");
  if (score >= 7) return t("Fast");
  return score >= 5 ? t("Medium") : t("Slow");
}

export function accuracyWord(score: number): string {
  if (score >= 9) return t("Very high");
  if (score >= 8) return t("High");
  return score >= 7 ? t("Good") : t("Fair");
}

export function formatModelSize(sizeMb: number): string {
  if (!Number.isFinite(sizeMb) || sizeMb < 0) return "—";
  return sizeMb >= 1024 ? `${(sizeMb / 1024).toFixed(1)} GB` : `${sizeMb} MB`;
}

const LANGUAGE_NAMES: Record<string, Text> = {
  ko: "Korean",
  en: "English",
  ja: "Japanese",
  zh: "Chinese",
  es: "Spanish",
  vi: "Vietnamese",
  fr: "French",
  de: "German",
};

export function joinWords(words: readonly string[]): string {
  return new Intl.ListFormat(locale(), { type: "conjunction" }).format(words);
}

/** "Korean, English, and more"; `limit` names at most that many languages. */
export function languageSummary(
  codes: readonly string[],
  limit = Number.POSITIVE_INFINITY,
): string {
  const named = [
    ...new Set(
      codes
        .filter((code) => code !== "multi")
        .map((code) => translate(LANGUAGE_NAMES[code] ?? code)),
    ),
  ];
  const more = named.length > limit || codes.includes("multi");
  if (named.length === 0) return more ? t("Many languages") : "";
  const shown = named.slice(0, limit);
  if (!more) return joinWords(shown);
  return shown.length === 1
    ? t("{language} and more", { language: shown[0] })
    : t("{languages}, and more", { languages: shown.join(", ") });
}

/** What a model can do beyond turning a finished recording into text. */
export function modelExtras({ capabilities }: ModelDescriptor): string[] {
  return [
    ...(capabilities.realtime ? [t("Live")] : []),
    ...(capabilities.streaming === "optional" ? [t("Streaming")] : []),
    ...(capabilities.streaming === "required" ? [t("Always streams")] : []),
    ...(capabilities.diarization ? [t("Speaker separation")] : []),
  ];
}

/** How a model marks who is speaking in a meeting. */
export interface SpeakerLabels {
  /** Someone keeps the same letter from start to end, not only in one part. */
  wholeMeeting: boolean;
  onByDefault: boolean;
}

/** Null for a model that cannot tell speakers apart. */
export function speakerLabels(
  model: Pick<ModelDescriptor, "provider_runtime" | "capabilities"> | undefined,
): SpeakerLabels | null {
  if (!model?.capabilities.diarization) return null;
  const wholeMeeting = model.provider_runtime === "soniox-async-stt";
  // The other one is chosen for its speakers.
  return { wholeMeeting, onByDefault: !wholeMeeting };
}

export function isModelBusy(status: ModelStatus): boolean {
  return ["downloading", "verifying", "extracting"].includes(status);
}

export function isModelUsable(status: ModelStatus): boolean {
  return ["ready", "installed", "unloaded"].includes(status);
}

export type ModelAction =
  "in_use" | "use" | "download" | "retry" | "cancel" | "connect" | "none";

/** The one thing a model needs next from the person choosing it. */
export function modelAction(
  model: Pick<ModelDescriptor, "status" | "download_url" | "provider_runtime">,
  { selected, connected }: { selected: boolean; connected: boolean },
): ModelAction {
  if (isModelBusy(model.status)) return "cancel";
  if (isModelUsable(model.status)) {
    if (!connected) return "connect";
    return selected ? "in_use" : "use";
  }
  // Qwen3-ASR downloads its own files, so it has no single URL.
  if (!model.download_url && model.provider_runtime !== "qwen3-asr") {
    return "none";
  }
  return model.status === "error" ? "retry" : "download";
}

const BUSY_LABELS: Partial<Record<ModelStatus, Text>> = {
  downloading: "Downloading",
  verifying: "Checking files",
  extracting: "Unpacking",
};

export function modelProgressLabel(
  model: Pick<ModelDescriptor, "status" | "download_progress">,
): string {
  const label = translate(BUSY_LABELS[model.status] ?? "");
  return typeof model.download_progress === "number"
    ? `${label} ${Math.round(model.download_progress)}%`
    : `${label}…`;
}

/** The backend reports a canceled download as this error. */
const CANCELED = "cancelled by user";

/** Rounds away from the other size, so two that differ never read the same. */
function formatBytes(bytes: number, round: (value: number) => number): string {
  const mb = bytes / 1024 ** 2;
  return formatModelSize(
    mb < 1024 ? round(mb) : (round((mb * 10) / 1024) * 1024) / 10,
  );
}

// Names what broke, never only "network": an installer log lists packages such
// as networkx.
const NETWORK_ERROR = new RegExp(
  [
    "\\bdns\\b",
    "name resolution|nodename nor servname",
    "connection ?(failed|error|reset|refused|closed|aborted|broken|timed)",
    "network (error|is (unreachable|down))",
    "timed out|(read|connect) ?timeout",
    "\\bunreachable\\b",
    "error sending request|failed to fetch|max retries exceeded",
    "check your (internet )?connection",
    "proxy ?error|proxy failed to connect",
    "closed before all bytes",
    "certificate verify failed",
  ].join("|"),
  "i",
);

const DISK_ERROR =
  /permission denied|not permitted|read-only|no such file|not a directory|is a directory|file exists|name too long|input\/output error|not configured|too many open files/i;

/** What went wrong with a download, and what to do about it. */
function downloadProblem(
  error: string,
  runtime: ModelDescriptor["provider_runtime"],
): string {
  const sizes = error.match(
    /^not enough disk space .*need (\d+) bytes, have (\d+) bytes/,
  );
  if (sizes) {
    const needed = formatBytes(Number(sizes[1]), Math.ceil);
    const free = formatBytes(Number(sizes[2]), Math.floor);
    return t(
      "Not enough disk space. This model needs {needed}, and {free} is free. Free up space, then retry.",
      { needed, free },
    );
  }
  if (/no space left on device/i.test(error)) {
    return t("The disk is full. Free up space, then retry.");
  }
  if (
    /^(model checksum mismatch|model verification failed|extracted archive is missing|(invalid )?model archive)/.test(
      error,
    )
  ) {
    return t("The downloaded file is damaged. Retry to download it again.");
  }
  // Already says what to install.
  if (error.startsWith("Qwen3-ASR setup requires")) return backendText(error);
  // An address can contain any of these words.
  if (NETWORK_ERROR.test(error.replace(/https?:\/\/\S+/g, ""))) {
    return t("The download failed. Check the network, then retry.");
  }
  // The backend reports a broken connection as an input error too.
  if (error.startsWith("io error:")) {
    return DISK_ERROR.test(error)
      ? t(
          "The files could not be saved. Check the model folder under Advanced, then retry.",
        )
      : t("The download failed. Check the network, then retry.");
  }
  return runtime === "qwen3-asr"
    ? t("Setup failed. Retry, or choose another model.")
    : t("The download failed. Retry, or choose another model.");
}

export interface ModelProblem {
  text: string;
  failed: boolean;
  /** The backend's own words. */
  detail?: string;
}

export function modelProblem(
  model: Pick<
    ModelDescriptor,
    "status" | "download_error" | "display_name" | "provider_runtime"
  >,
): ModelProblem | null {
  if (model.download_error === CANCELED) {
    return { text: t("Download canceled."), failed: false };
  }
  if (model.download_error) {
    return {
      text: downloadProblem(model.download_error, model.provider_runtime),
      failed: true,
      detail: model.download_error,
    };
  }
  return model.status === "error"
    ? {
        text: t("{name} could not be prepared.", { name: model.display_name }),
        failed: true,
      }
    : null;
}

export type ProviderCredentials = Pick<
  AppSnapshot,
  | "openrouter_key_configured"
  | "openai_key_configured"
  | "soniox_key_configured"
  | "custom_endpoint"
>;

export const SPEECH_SERVER = "OpenAI-compatible speech server";
export const CHAT_SERVER = "OpenAI-compatible chat server";
/** The model that sends audio to the speech server. */
export const SPEECH_SERVER_MODEL = "custom-endpoint";

/** "whisper-1 at 192.168.0.10:8000" */
export function serverSummary({
  base_url,
  model,
}: Pick<CustomEndpointStatus, "base_url" | "model">): string {
  let host = base_url;
  try {
    host = new URL(base_url).host;
  } catch {
    // Shown as it was saved.
  }
  return t("{model} at {host}", { model, host });
}

export interface ModelProvider {
  /** Also the label of its row in Settings › Integrations. */
  name: string;
  /** Completes "Needs …" while it is not connected. */
  needs: Text;
  isConnected: (credentials: ProviderCredentials) => boolean;
}

// Runtime ids start with the provider: openai-stt, openai-realtime, soniox-…
const PROVIDERS = new Map<string, ModelProvider>([
  [
    "openrouter",
    {
      name: "OpenRouter",
      needs: "an OpenRouter API key",
      isConnected: (saved) => saved.openrouter_key_configured,
    },
  ],
  [
    "openai",
    {
      name: "OpenAI",
      needs: "an OpenAI API key",
      isConnected: (saved) => saved.openai_key_configured,
    },
  ],
  [
    "soniox",
    {
      name: "Soniox",
      needs: "a Soniox API key",
      isConnected: (saved) => saved.soniox_key_configured,
    },
  ],
  [
    "custom",
    {
      name: SPEECH_SERVER,
      needs: "a speech server",
      isConnected: (saved) => saved.custom_endpoint !== null,
    },
  ],
]);

/** The cloud account a model needs, or null for a model on this Mac. */
export function modelProvider(
  model: Pick<ModelDescriptor, "provider_runtime">,
): ModelProvider | null {
  return PROVIDERS.get(model.provider_runtime.split("-")[0]) ?? null;
}

/**
 * The backend counts every cloud model as ready. Without its account it cannot
 * run, so the screens that offer models treat it like one that is not installed.
 */
export function withConnections(
  models: readonly ModelDescriptor[],
  credentials: ProviderCredentials,
): ModelDescriptor[] {
  return models.map((model) =>
    (modelProvider(model)?.isConnected(credentials) ?? true)
      ? model
      : { ...model, status: "missing" },
  );
}

type ModelSettings = Pick<
  AppSettings,
  "selected_model" | "dictation_model" | "meeting_model"
>;

/** Features set to use this model. */
export function modelUses(
  settings: ModelSettings,
  matches: (modelId: string) => boolean,
): Text[] {
  return (
    [
      ["Transcription", settings.selected_model],
      ["Dictation", settings.dictation_model],
      ["Meetings", settings.meeting_model],
    ] as const
  )
    .filter(([, id]) => id.trim() !== "" && matches(id.trim()))
    .map(([feature]) => feature);
}

/** Features that stop working without this provider. */
export function providerUses(
  { settings, models }: Pick<AppSnapshot, "settings" | "models">,
  provider: string,
): { models: Text[]; text: Text[] } {
  const textProvider =
    provider === "OpenRouter"
      ? "openrouter"
      : provider === CHAT_SERVER
        ? "custom"
        : null;
  return {
    models: modelUses(settings, (id) => {
      const model = models.find((candidate) => candidate.id === id);
      return model ? modelProvider(model)?.name === provider : false;
    }),
    text: (
      [
        ["Text processing", settings.text_transform_provider],
        ["Summaries", settings.summary_provider],
        ["Detailed reports", settings.detailed_report_provider],
      ] as const
    )
      .filter(([, choice]) => choice === textProvider)
      .map(([feature]) => feature),
  };
}
