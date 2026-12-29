import type { ActivityAttention } from "./activity-attention";
import { inputAvailability } from "./capture-controls";
import { modelProvider } from "./model-choice";
import { isUsableModel } from "./models";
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
  if (provider && !isUsableModel(model)) {
    notices.push({
      key: "setup:model",
      tone: "warning",
      title: `${model.display_name} is not connected`,
      detail: `Transcription needs ${provider.needs}. Audio is still saved.`,
      target: "integrations",
    });
  } else if (!model || !isUsableModel(model)) {
    notices.push({
      key: "setup:model",
      tone: "neutral",
      title: "Install a transcription model",
      detail: "Recordings wait as audio until the selected model is ready.",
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
