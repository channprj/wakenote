import { t } from "@/i18n";
import type { ActivityAttention } from "./activity-attention";
import type { AppSnapshot } from "./types";

export type StatusTone =
  "neutral" | "success" | "warning" | "danger" | "primary";

export interface CaptureWarning {
  key: string;
  message: string;
  tone: "warning" | "danger";
}

/** The one problem that matters most for the microphone right now. */
export function captureWarning(
  snapshot: AppSnapshot,
  activityAttention: ActivityAttention | null = null,
): CaptureWarning | null {
  const microphoneWarning = snapshot.status.microphone_warning;
  if (microphoneWarning) {
    return {
      key: `microphone:${microphoneWarning}`,
      message: microphoneWarning,
      tone: "danger",
    };
  }

  const runtimeWarning = snapshot.status.runtime_warning;
  if (runtimeWarning?.startsWith("Live input stream error:")) {
    return {
      key: `runtime:${runtimeWarning}`,
      message: runtimeWarning,
      tone: "danger",
    };
  }

  if (activityAttention?.tone === "danger") {
    return {
      key: `queue-danger:${activityAttention.count}`,
      message: activityAttention.message,
      tone: "danger",
    };
  }

  const silenceWarning = snapshot.status.silence_warning;
  if (silenceWarning) {
    return {
      key: `silence:${silenceWarning.device_label}:${silenceWarning.seconds}`,
      message: t(
        "No input detected from microphone '{device}' for {seconds}s. Check your microphone settings.",
        {
          device: silenceWarning.device_label,
          seconds: silenceWarning.seconds,
        },
      ),
      tone: "warning",
    };
  }

  if (runtimeWarning) {
    return {
      key: `runtime:${runtimeWarning}`,
      message: runtimeWarning,
      tone: "warning",
    };
  }

  if (activityAttention?.tone === "warning") {
    return {
      key: `queue-warning:${activityAttention.count}`,
      message: activityAttention.message,
      tone: "warning",
    };
  }

  return null;
}
