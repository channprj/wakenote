import { currentLanguage, t, translate } from "@/i18n";
import { backendText } from "@/i18n/backend";
import type { ActivityAttention } from "./activity-attention";
import { inputAvailability } from "./capture-controls";
import { isModelBusy, modelProvider } from "./model-choice";
import { fallbackFor, formatModelLabel, isUsableModel } from "./models";
import { captureWarning } from "./status-summary";
import type { AppSnapshot, ModelDescriptor } from "./types";

export interface CaptureNotice {
  key: string;
  tone: "neutral" | "warning" | "danger";
  title: string;
  /** Empty when the title says everything. */
  detail: string;
  /** The backend's own words, when `detail` says it more plainly. */
  raw?: string;
  /** Screen that resolves it, or `folder` when the notice itself does. */
  target:
    "audio" | "storage" | "folder" | "models" | "integrations" | "activity";
}

/** `queue_blocked_warning` in src-tauri/src/commands.rs writes this sentence. */
const PAUSED_QUEUE = /^Transcription queue is paused: model (.+) is not/;

/** What stands between the user and a good recording, most urgent first. */
export function captureNotices(
  snapshot: AppSnapshot,
  attention: ActivityAttention | null,
): CaptureNotice[] {
  const { settings, microphones, models } = snapshot;
  const notices: CaptureNotice[] = [];
  const warning = captureWarning(snapshot, attention);
  const waitingFor = warning?.message.match(PAUSED_QUEUE)?.[1].split(", ");
  if (warning?.key.startsWith("queue-")) {
    notices.push({
      key: warning.key,
      tone: warning.tone,
      title: warning.message,
      detail: "",
      target: "activity",
    });
  } else if (warning) {
    const detail = waitingFor
      ? waitingDetail(waitingFor, models)
      : inputProblem(warning.message);
    notices.push({
      // The backend counts up in its text; the same notice must stay in place.
      key: detail ? `runtime:${detail}` : warning.key,
      tone: warning.tone,
      title: waitingFor
        ? t("Recordings are waiting for a model")
        : warningTitle(warning.key),
      detail: detail ?? backendText(warning.message),
      ...(detail ? { raw: warning.message } : null),
      target: waitingFor ? "models" : "audio",
    });
  }
  const input = inputAvailability(settings, microphones);
  if (input.warning && !warning?.key.startsWith("microphone:")) {
    notices.push({
      key: "setup:microphone",
      tone: "danger",
      title: t("Microphone unavailable"),
      detail: input.warning,
      target: "audio",
    });
  }
  if (!settings.save_root_confirmed) {
    const folder = settings.save_root.trim();
    notices.push({
      key: "setup:save-root",
      tone: "neutral",
      title: folder
        ? t("Recordings are saved in {folder}", { folder })
        : t("Choose where recordings are saved"),
      detail: t("Transcripts and reports go there too."),
      target: folder ? "folder" : "storage",
    });
  }
  const model = models.find((entry) => entry.id === settings.selected_model);
  const provider = model && modelProvider(model);
  const fallback = fallbackFor(
    settings.selected_model,
    models,
    settings.transcription_options,
  );
  if (provider && !isUsableModel(model)) {
    notices.push({
      key: "setup:model",
      tone: fallback ? "neutral" : "warning",
      title: t("{model} is not connected", { model: translate(model.display_name) }),
      detail: fallback
        ? t("{model} transcribes until you set up {needs}.", {
            model: translate(fallback.display_name),
            needs: translate(provider.needs),
          })
        : t("Transcription needs {needs}. Audio is still saved.", {
            needs: translate(provider.needs),
          }),
      target: "integrations",
    });
  } else if (!waitingFor && (!model || !isUsableModel(model))) {
    const isInstalling = model !== undefined && isModelBusy(model.status);
    notices.push({
      key: "setup:model",
      tone: "neutral",
      title: t("Install a transcription model"),
      detail:
        fallback && !isInstalling
          ? t("{model} transcribes until the selected model is ready.", {
              model: translate(fallback.display_name),
            })
          : t("Recordings wait as audio until the selected model is ready."),
      target: "models",
    });
  }
  return notices;
}

function waitingDetail(modelIds: string[], models: ModelDescriptor[]): string {
  const missing = modelIds.filter(
    (id) =>
      !models.some((model) => model.id === id && isModelBusy(model.status)),
  );
  const ids = missing.length > 0 ? missing : modelIds;
  const names = ids
    .map((id) => formatModelLabel(id, models))
    .join(currentLanguage() === "ko" ? ", " : " and ");
  const one = ids.length === 1;
  return missing.length > 0
    ? t(
        one
          ? "{names} is not installed. Install it or choose a fallback model."
          : "{names} are not installed. Install them or choose a fallback model.",
        { names },
      )
    : t(
        one
          ? "{names} is still downloading. Transcription starts when the download is done."
          : "{names} are still downloading. Transcription starts when the download is done.",
        { names },
      );
}

function inputProblem(message: string): string | null {
  if (message.startsWith("Live input stream error:")) {
    return t("The microphone was disconnected or stopped responding.");
  }
  if (message.startsWith("Live input dropped ")) {
    return t(
      "Your Mac was too busy to keep up, so short parts of the recording are missing.",
    );
  }
  return null;
}

function warningTitle(key: string): string {
  if (key.startsWith("microphone:")) return t("Microphone unavailable");
  if (key.startsWith("silence:")) return t("No sound from the microphone");
  if (key.startsWith("runtime:Live input stream error:")) {
    return t("Input stopped unexpectedly");
  }
  if (key.startsWith("runtime:Live input dropped ")) {
    return t("Some audio was missed");
  }
  return t("Recording problem");
}
