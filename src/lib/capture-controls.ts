import { t, translate } from "@/i18n";
import type {
  AppSettings,
  AppStatus,
  CaptureMicrophoneEntry,
  MicrophoneDevice,
  MicrophonePriorityEntry,
} from "./types";

type PrioritySettings = Pick<
  AppSettings,
  "microphone_priority" | "selected_microphone" | "selected_microphone_label"
> &
  Partial<Pick<AppSettings, "capture_microphones">>;

export interface InputAvailability {
  canStart: boolean;
  activeLabel: string;
  warning: string | null;
  warningTone: "warning" | "danger" | null;
}

/** The app names the default entry, and makers name the others. */
export function microphoneName({
  id,
  label,
}: Pick<MicrophoneDevice, "id" | "label">): string {
  return id === "default" ? translate(label) : label;
}

export function isLiveInputStreamErrored(
  status: Pick<AppStatus, "runtime_warning">,
): boolean {
  return Boolean(
    status.runtime_warning?.startsWith("Live input stream error:"),
  );
}

/** A broken stream still counts as active in the backend but records nothing. */
export function isInputRunning(
  status: Pick<AppStatus, "live_input_active" | "runtime_warning">,
): boolean {
  return status.live_input_active && !isLiveInputStreamErrored(status);
}

export function startLiveCaptureDisabledReason(
  settings: Pick<AppSettings, "pause_all" | "recording_enabled">,
  status: Pick<AppStatus, "live_input_active" | "runtime_warning">,
  canStartWithMicrophone: boolean,
): string | null {
  if (isInputRunning(status)) {
    return t("Input is already running");
  }
  if (settings.pause_all) return t("All capture is paused");
  if (!settings.recording_enabled) return t("Recording is disabled");
  if (!canStartWithMicrophone) return t("No microphone available");
  return null;
}

export function derivePriorityList(
  settings: PrioritySettings,
): MicrophonePriorityEntry[] {
  const fromBackend = settings.microphone_priority ?? [];
  const legacyTop: MicrophonePriorityEntry = {
    id: settings.selected_microphone,
    label: settings.selected_microphone_label,
  };
  if (fromBackend.length === 0) {
    return [legacyTop];
  }
  if (fromBackend[0]?.id === legacyTop.id) {
    return fromBackend;
  }
  return [
    legacyTop,
    ...fromBackend.filter((entry) => entry.id !== legacyTop.id),
  ];
}

export function normalizeCaptureMicrophones(
  entries: readonly CaptureMicrophoneEntry[],
): CaptureMicrophoneEntry[] {
  // The same physical microphone may occupy both slots. Empty ids are still
  // dropped, and the list is still capped at two slots.
  const normalized = entries
    .map((entry) => {
      const coreAudioUid = entry.core_audio_uid?.trim();
      return {
        id: entry.id.trim(),
        label:
          entry.label.trim() ||
          (entry.id === "default" ? "System Default" : entry.id.trim()),
        ...(coreAudioUid ? { core_audio_uid: coreAudioUid } : {}),
      };
    })
    .filter((entry) => entry.id.length > 0)
    .slice(0, 2);
  return normalized.length > 0
    ? normalized
    : [{ id: "default", label: "System Default" }];
}

export function sameMicrophone(
  first: CaptureMicrophoneEntry,
  second: CaptureMicrophoneEntry,
): boolean {
  return (
    first.id === second.id ||
    Boolean(
      first.core_audio_uid && first.core_audio_uid === second.core_audio_uid,
    )
  );
}

export function rebindCaptureMicrophones(
  entries: readonly CaptureMicrophoneEntry[],
  microphones: readonly MicrophoneDevice[],
): CaptureMicrophoneEntry[] {
  const rebound = normalizeCaptureMicrophones(entries).map((entry) => {
    const exact = microphones.find(
      (microphone) => microphone.id === entry.id && microphone.available,
    );
    if (exact) return microphoneEntry(exact);

    const label = normalizedMicrophoneLabel(entry.label);
    const sameName = microphones.filter(
      (microphone) =>
        microphone.available &&
        normalizedMicrophoneLabel(microphone.label) === label,
    );
    return sameName.length === 1 ? microphoneEntry(sameName[0]) : entry;
  });

  return normalizeCaptureMicrophones(rebound);
}

function microphoneEntry(
  microphone: Pick<MicrophoneDevice, "id" | "label" | "core_audio_uid">,
): CaptureMicrophoneEntry {
  return {
    id: microphone.id,
    label: microphone.label,
    ...(microphone.core_audio_uid
      ? { core_audio_uid: microphone.core_audio_uid }
      : {}),
  };
}

function normalizedMicrophoneLabel(label: string) {
  return label
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase();
}

export function inputAvailability(
  settings: PrioritySettings,
  microphones: readonly MicrophoneDevice[],
): InputAvailability {
  const primary = rebindCaptureMicrophones(
    settings.capture_microphones ?? derivePriorityList(settings).slice(0, 1),
    microphones,
  )[0];
  const primaryDevice = microphones.find(
    (microphone) => microphone.id === primary?.id && microphone.available,
  );
  if (primaryDevice) {
    return {
      canStart: true,
      activeLabel: primaryDevice.label,
      warning: null,
      warningTone: null,
    };
  }

  const name = primary?.label || settings.selected_microphone_label;
  return {
    canStart: false,
    activeLabel: name || t("No input"),
    warning: t(
      'Primary input "{name}" is unavailable. WakeNote will wait for the same device.',
      { name: microphoneName({ id: primary?.id ?? "", label: name }) },
    ),
    warningTone: "danger",
  };
}
