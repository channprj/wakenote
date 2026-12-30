import type { ActivityAttention } from "./activity-attention";
import { inputAvailability } from "./capture-controls";
import { isModelBusy, modelProvider } from "./model-choice";
import { fallbackFor, isUsableModel } from "./models";
import { captureWarning } from "./status-summary";
import type { AppSnapshot } from "./types";

export interface CaptureNotice {
  key: string;
  tone: "neutral" | "warning" | "danger";
  title: string;
  detail: string;
  /** Screen that resolves it. */
  target: "audio" | "storage" | "models" | "integrations" | "activity";
}

/** What stands between the user and a good recording, most urgent first. */
export function captureNotices(
  snapshot: AppSnapshot,
  attention: ActivityAttention | null,
): CaptureNotice[] {
  const { settings, microphones, models } = snapshot;
  const notices: CaptureNotice[] = [];
  const warning = captureWarning(snapshot, attention);
  if (warning) {
    notices.push({
      key: warning.key,
      tone: warning.tone,
      title: warningTitle(warning.key),
      detail: warning.message,
      target: warning.key.startsWith("queue-") ? "activity" : "audio",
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
    notices.push({
      key: "setup:save-root",
      tone: "neutral",
      title: "Choose where recordings are saved",
      detail: "Confirm the folder before you record.",
      target: "storage",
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
  } else if (!model || !isUsableModel(model)) {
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

function warningTitle(key: string): string {
  if (key.startsWith("microphone:")) return "Microphone unavailable";
  if (key.startsWith("silence:")) return "No sound from the microphone";
  if (key.startsWith("queue-")) return "Transcription needs attention";
  if (key.startsWith("runtime:Live input stream error:")) {
    return "Input stopped unexpectedly";
  }
  return "Recording problem";
}
