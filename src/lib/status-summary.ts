import type { ActivityAttention } from "./activity-attention";
import type {
  AppSnapshot,
  ModelStatus,
  QueueJobStatus,
  TrayState,
} from "./types";

export type StatusTone = "neutral" | "success" | "warning" | "danger" | "primary";

export interface CaptureWarning {
  key: string;
  message: string;
  tone: "warning" | "danger";
}

const trayTone: Record<TrayState, StatusTone> = {
  idle: "neutral",
  listening: "primary",
  recording: "success",
  transcribing: "warning",
  paused: "warning",
  error: "danger",
};

export function trayStateBadgeTone(state: TrayState | string): StatusTone {
  return (trayTone as Record<string, StatusTone | undefined>)[state] ?? "neutral";
}

// Canonical QueueJobStatus → Badge tone mapping for the QueuePanel per-row status Badge.
// Mirrors the iter-68 trayStateBadgeTone / iter-72 modelStatusBadgeTone pattern so all
// per-row Badge tones in the app derive from a single shared helper family. Lifecycle
// semantics: running → primary (in flight), completed → success (happy path), failed /
// cancelled / skipped → warning (operational attention), failed → danger,
// pending → neutral (waiting, no signal). Falls back to "neutral" for unknown strings
// to keep the Badge contract total when the backend introduces future QueueJobStatus values.
export function queueJobStatusBadgeTone(status: QueueJobStatus | string): StatusTone {
  switch (status) {
    case "running":
      return "primary";
    case "completed":
      return "success";
    case "failed":
      return "danger";
    case "cancelled":
    case "skipped":
      return "warning";
    default:
      return "neutral";
  }
}

// Aggregate-count tone palette shared by QueuePanel's queue-stats banner cells and per-day
// group-row chips. Distinct from queueJobStatusBadgeTone because it encodes per-bucket
// attention semantics ("any pending work means backlog → warning") rather than per-row
// lifecycle semantics ("a pending job is just waiting → neutral"). Semantic error is
// danger; warning, pending, cancelled, and skipped are warning. Running is primary and
// completed is success. Falls
// back to "neutral" for unknown strings so the call site can stay total over future
// QueueJobStatus additions.
export function queueStatsCellTone(status: QueueJobStatus | string): StatusTone {
  switch (status) {
    case "failed":
    case "error":
      return "danger";
    case "pending":
    case "warning":
    case "cancelled":
    case "skipped":
      return "warning";
    case "running":
      return "primary";
    case "completed":
      return "success";
    default:
      return "neutral";
  }
}

// Canonical ModelStatus → Badge tone mapping shared between ModelManager's per-model row Badge
// and ModelsSettings' selected-model Badge. Mirrors PRD §3.5
// model state machine semantics: ready/installed → success (usable now), downloading/verifying/
// extracting → primary (active in-flight), error → danger (needs attention), missing/unloaded →
// neutral (no signal). Falls back to "neutral" for unknown strings to keep the Badge contract
// total when the backend introduces future ModelStatus values.
export function modelStatusBadgeTone(status: ModelStatus | string): StatusTone {
  switch (status) {
    case "ready":
    case "installed":
      return "success";
    case "downloading":
    case "verifying":
    case "extracting":
      return "primary";
    case "error":
      return "danger";
    default:
      return "neutral";
  }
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
      message: `No input detected from microphone '${silenceWarning.device_label}' for ${silenceWarning.seconds}s. Check your microphone settings.`,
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
