import { TriangleAlertIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import {
  formatDbfs,
  LEVEL_MAX_DBFS,
  LEVEL_MIN_DBFS,
  LevelMeter,
} from "@/components/LevelMeter";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import {
  microphoneName,
  normalizeCaptureMicrophones,
  rebindCaptureMicrophones,
  sameMicrophone,
} from "@/lib/capture-controls";
import { useLiveStatus } from "@/lib/live-levels";
import type {
  AppSnapshot,
  AppStatus,
  CaptureMicrophoneEntry,
  MicrophoneCaptureStatus,
  MicrophoneDevice,
} from "@/lib/types";
import {
  type Label,
  SettingRow,
  SettingSelect,
  SettingSlider,
  SettingSwitch,
  SettingsGroup,
} from "./settings-controls";
import type { SettingsActions } from "./types";

const NO_MICROPHONE = "__none__";

const PROCESSING = {
  merge: {
    label: "Blend both",
    effect: "Blends both microphones into one recording.",
  },
  priority: {
    label: "Use the clearest",
    effect: "Records whichever microphone sounds clearest at each moment.",
  },
  separate: {
    label: "Keep separate",
    effect: "Saves one recording for each microphone.",
  },
} as const;
type Processing = keyof typeof PROCESSING;

export function MicrophoneSettings({
  snapshot,
  actions,
}: {
  snapshot: AppSnapshot;
  actions: SettingsActions;
}) {
  const { settings, status, microphones } = snapshot;
  const configured = normalizeCaptureMicrophones(settings.capture_microphones);
  const selected = rebindCaptureMicrophones(configured, microphones);
  const save = (capture_microphones: CaptureMicrophoneEntry[]) =>
    void actions.onPatch({ capture_microphones });

  // A device that came back with another id is saved under it, once per target:
  // when that save fails, the settings roll back and must not save again.
  const configuredKey = JSON.stringify(configured);
  const selectedKey = JSON.stringify(selected);
  const attemptedKey = useRef<string | null>(null);
  useEffect(() => {
    if (configuredKey === selectedKey || attemptedKey.current === selectedKey) {
      return;
    }
    attemptedKey.current = selectedKey;
    save(selected);
  }, [configuredKey, selectedKey]);

  const [primary, secondary] = selected;
  const devices = withConfiguredDevices(microphones, selected);
  const entryFor = (id: string): CaptureMicrophoneEntry[] => {
    const device = devices.find((candidate) => candidate.id === id);
    return device
      ? [
          {
            id: device.id,
            label: device.label,
            core_audio_uid: device.core_audio_uid,
          },
        ]
      : [];
  };
  const mode: Processing = settings.priority_microphone_inputs
    ? "priority"
    : settings.merge_microphone_inputs
      ? "merge"
      : "separate";

  return (
    <SettingsGroup title="Microphone">
      <MicrophoneRow
        slot="primary"
        selected={primary}
        devices={devices}
        status={status}
        thresholdDbfs={settings.threshold_dbfs}
        onOpen={actions.onListMicrophones}
        onSelect={(id) =>
          save(
            normalizeCaptureMicrophones([
              ...entryFor(id),
              ...(secondary ? [secondary] : []),
            ]),
          )
        }
      />
      <MicrophoneRow
        slot="secondary"
        selected={secondary}
        devices={devices}
        status={status}
        thresholdDbfs={settings.threshold_dbfs}
        onOpen={actions.onListMicrophones}
        note={
          !secondary
            ? "Optional. Records a second microphone at the same time."
            : sameMicrophone(primary, secondary)
              ? "Same microphone as Primary. It is recorded once for both."
              : undefined
        }
        onSelect={(id) =>
          save(
            normalizeCaptureMicrophones([
              primary,
              ...(id === NO_MICROPHONE ? [] : entryFor(id)),
            ]),
          )
        }
      />
      {configured.map((microphone, index) => (
        <InputVolumeRow
          key={`${index}:${microphone.id}`}
          label={
            index === 0 ? "Primary input volume" : "Secondary input volume"
          }
          deviceId={microphone.id}
          levels={snapshot.microphone_input_levels}
          onSetVolume={actions.onSetMicrophoneInputVolume}
        />
      ))}
      <SettingSelect<Processing>
        label="Microphone processing"
        description={
          secondary
            ? PROCESSING[mode].effect
            : "Decides how two microphones are recorded. With one, nothing changes."
        }
        value={mode}
        options={(Object.keys(PROCESSING) as Processing[]).map((value) => ({
          value,
          label: PROCESSING[value].label,
        }))}
        onValueChange={(next) =>
          void actions.onPatch({
            merge_microphone_inputs: next === "merge",
            priority_microphone_inputs: next === "priority",
          })
        }
      />
      <SettingSwitch
        label="Voice-aware auto level"
        description="Raises quiet voices in the recording. The macOS input volume stays as it is."
        checked={settings.voice_auto_level_enabled}
        onCheckedChange={(voice_auto_level_enabled) =>
          void actions.onPatch({ voice_auto_level_enabled })
        }
      />
      <SettingSwitch
        label="Monitor input audio"
        description="Plays the Primary microphone as you speak. Use headphones to avoid an echo."
        checked={settings.input_monitoring_enabled}
        onCheckedChange={(input_monitoring_enabled) =>
          void actions.onPatch({ input_monitoring_enabled })
        }
      />
    </SettingsGroup>
  );
}

function MicrophoneRow({
  slot,
  selected,
  devices,
  status,
  thresholdDbfs,
  note,
  onOpen,
  onSelect,
}: {
  slot: "primary" | "secondary";
  selected: CaptureMicrophoneEntry | undefined;
  devices: readonly MicrophoneDevice[];
  status: AppStatus;
  thresholdDbfs: number;
  note?: Label;
  onOpen?: () => void;
  onSelect: (id: string) => void;
}) {
  const label =
    slot === "primary" ? "Primary microphone" : "Secondary microphone";
  const capture = status.microphone_captures.find((item) => item.slot === slot);
  const nameOf = (device: MicrophoneDevice) =>
    device.available
      ? microphoneName(device)
      : t("{name} (Unavailable)", { name: microphoneName(device) });
  const current = devices.find(({ id }) => id === selected?.id);
  return (
    <SettingRow
      label={label}
      help={
        slot === "secondary"
          ? "Either microphone can follow the System Default. Each one reconnects by itself when it is plugged back in. When both are the same device, it is recorded once and used for both."
          : undefined
      }
      description={
        selected
          ? (note ?? (
              <CaptureState
                selected={selected}
                connected={current?.available === true}
                capture={capture}
              />
            ))
          : note
      }
    >
      {selected ? (
        <InputLevel
          label={
            slot === "primary"
              ? t("Primary microphone level")
              : t("Secondary microphone level")
          }
          slot={slot}
          status={status}
          thresholdDbfs={thresholdDbfs}
        />
      ) : null}
      <Select
        value={selected?.id ?? NO_MICROPHONE}
        onValueChange={onSelect}
        onOpenChange={(open) => open && onOpen?.()}
      >
        <SelectTrigger
          className="w-48 max-w-full"
          aria-label={t(label)}
          title={current ? nameOf(current) : undefined}
        >
          <SelectValue>
            <span className="truncate">
              {current ? nameOf(current) : t("None|microphone")}
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {slot === "secondary" ? (
              <SelectItem value={NO_MICROPHONE}>
                {t("None|microphone")}
              </SelectItem>
            ) : null}
            {devices.map((device) => (
              <SelectItem key={device.id} value={device.id}>
                {nameOf(device)}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </SettingRow>
  );
}

function CaptureState({
  selected,
  connected,
  capture,
}: {
  selected: CaptureMicrophoneEntry;
  connected: boolean;
  capture: MicrophoneCaptureStatus | undefined;
}) {
  if (!connected) {
    return (
      <Warning>
        {t("Not connected. WakeNote waits for this microphone.")}
      </Warning>
    );
  }
  if (capture?.warning) {
    return <Warning>{backendText(capture.warning)}</Warning>;
  }
  if (capture?.reconnecting) return t("Reconnecting…");
  if (!capture?.active) return t("Input is off.");
  return capture.label === selected.label
    ? t("Listening.")
    : t("Listening to {name}.", {
        name: microphoneName({ id: capture.device_id, label: capture.label }),
      });
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-start gap-1.5 text-warning">
      <TriangleAlertIcon
        aria-hidden="true"
        className="mt-0.5 size-3 shrink-0"
      />
      {children}
    </span>
  );
}

/** Subscribes to the live levels itself, so a new level renders only this. */
function InputLevel({
  label,
  slot,
  status,
  thresholdDbfs,
}: {
  label: string;
  slot: "primary" | "secondary";
  status: AppStatus;
  thresholdDbfs: number;
}) {
  const capture = useLiveStatus(status).microphone_captures.find(
    (item) => item.slot === slot,
  );
  const dbfs = capture?.active ? Math.round(capture.level.current_dbfs) : -120;
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={LEVEL_MIN_DBFS}
      aria-valuemax={LEVEL_MAX_DBFS}
      aria-valuenow={Math.max(LEVEL_MIN_DBFS, Math.min(LEVEL_MAX_DBFS, dbfs))}
      aria-valuetext={capture?.active ? `${dbfs} dBFS` : t("Input is off")}
      title={capture?.active ? formatDbfs(dbfs) : undefined}
      className="w-20 shrink-0"
    >
      <LevelMeter dbfs={dbfs} thresholdDbfs={thresholdDbfs} />
    </div>
  );
}

function InputVolumeRow({
  label,
  deviceId,
  levels,
  onSetVolume,
}: {
  label: Label;
  deviceId: string;
  levels: AppSnapshot["microphone_input_levels"];
  onSetVolume: SettingsActions["onSetMicrophoneInputVolume"];
}) {
  const level = levels.find((candidate) => candidate.device_id === deviceId);
  const available = level?.available === true;
  const writable = available && level.writable;
  return (
    <SettingSlider
      label={label}
      description={
        !available
          ? level?.error != null
            ? backendText(level.error)
            : "This microphone is not connected."
          : !writable
            ? "macOS cannot change the volume of this microphone."
            : "Also changes the input volume in macOS."
      }
      value={level?.volume_percent ?? 0}
      min={0}
      max={100}
      suffix="%"
      disabled={!writable}
      valueLabel={
        !available ? t("Unavailable") : !writable ? t("Read-only") : undefined
      }
      onValueChange={(percent) => void onSetVolume(deviceId, percent)}
    />
  );
}

/** Keeps a chosen microphone in the list while it is unplugged. */
function withConfiguredDevices(
  microphones: readonly MicrophoneDevice[],
  selected: readonly CaptureMicrophoneEntry[],
): MicrophoneDevice[] {
  const devices = [...microphones];
  for (const entry of selected) {
    if (devices.some((device) => device.id === entry.id)) continue;
    devices.push({ ...entry, available: false, fallback: false });
  }
  return devices;
}
