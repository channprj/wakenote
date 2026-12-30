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
        ? "Recordings are waiting for a model"
        : warningTitle(warning.key),
      detail: detail ?? warning.message,
      ...(detail ? { raw: warning.message } : null),
      target: waitingFor ? "models" : "audio",
    });
  }
  const input = inputAvailability(settings, microphones);
  if (input.warning && !warning?.key.startsWith("microphone:")) {
    notices.push({
      key: "setup:microphone",
      tone: "danger",
      title: "Microphone unavailable",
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
        ? `Recordings are saved in ${folder}`
        : "Choose where recordings are saved",
      detail: "Transcripts and reports go there too.",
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
      title: `${model.display_name} is not connected`,
      detail: fallback
        ? `${fallback.display_name} transcribes until you set up ${provider.needs}.`
        : `Transcription needs ${provider.needs}. Audio is still saved.`,
      target: "integrations",
    });
  } else if (!waitingFor && (!model || !isUsableModel(model))) {
    const isInstalling = model !== undefined && isModelBusy(model.status);
    notices.push({
      key: "setup:model",
      tone: "neutral",
      title: "Install a transcription model",
      detail:
        fallback && !isInstalling
          ? `${fallback.display_name} transcribes until the selected model is ready.`
          : "Recordings wait as audio until the selected model is ready.",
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
  const names = ids.map((id) => formatModelLabel(id, models)).join(" and ");
  const one = ids.length === 1;
  return missing.length > 0
    ? `${names} ${one ? "is" : "are"} not installed. Install ${one ? "it" : "them"} or choose a fallback model.`
    : `${names} ${one ? "is" : "are"} still downloading. Transcription starts when the download is done.`;
}

function inputProblem(message: string): string | null {
  if (message.startsWith("Live input stream error:")) {
    return "The microphone was disconnected or stopped responding.";
  }
  if (message.startsWith("Live input dropped ")) {
    return "Your Mac was too busy to keep up, so short parts of the recording are missing.";
  }
  return null;
}

function warningTitle(key: string): string {
  if (key.startsWith("microphone:")) return "Microphone unavailable";
  if (key.startsWith("silence:")) return "No sound from the microphone";
  if (key.startsWith("runtime:Live input stream error:")) {
    return "Input stopped unexpectedly";
  }
  if (key.startsWith("runtime:Live input dropped ")) {
    return "Some audio was missed";
  }
  return "Recording problem";
}
