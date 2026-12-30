import { formatDbfs } from "@/components/LevelMeter";
import { SystemAudioSettings } from "@/components/SystemAudioSettings";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  RECORDING_DEFAULTS,
  type RecordingProfile,
  resetRecordingSettingsPatch,
} from "@/lib/recording-settings";
import type { AppSettings, AppSnapshot } from "@/lib/types";
import { MicrophoneSettings } from "./AudioSettingsMicrophones";
import { PermissionSettings } from "./AudioSettingsPermissions";
import { SensitivityRows } from "./AudioSettingsSensitivity";
import { CustomSourceSettings } from "./CustomSourceSettings";
import {
  SettingRow,
  SettingSlider,
  SettingSwitch,
  SettingsDisclosure,
  SettingsGroup,
  SettingsStack,
} from "./settings-controls";
import { formatChunkDuration } from "./settings-helpers";
import type { SettingsActions } from "./types";

const TIMING = [
  {
    key: "attack_ms",
    label: "Start after speech of",
    min: 50,
    max: 2_000,
    description:
      "How long sound must stay above the threshold before a recording starts.",
  },
  {
    key: "release_ms",
    label: "End after silence of",
    min: 250,
    max: 5_000,
    description: "How long it must stay quiet before a recording can end.",
  },
  {
    key: "pre_roll_ms",
    label: "Keep before the start",
    min: 0,
    max: 1_500,
    description:
      "Sound kept from just before the start, so the first word is not cut off.",
  },
  {
    key: "lead_in_padding_ms",
    label: "Silence added at the start",
    min: 0,
    max: 2_000,
    description: "Silence added to the beginning of each saved file.",
  },
  {
    key: "post_roll_ms",
    label: "Keep after the end",
    min: 0,
    max: 2_000,
    description: "Sound kept after the silence that ends a recording.",
  },
  {
    key: "min_chunk_ms",
    label: "Shortest recording",
    min: 100,
    max: 5_000,
    description: "A recording shorter than this does not end on silence.",
  },
] as const;

export function AudioSettings({
  snapshot,
  actions,
}: {
  snapshot: AppSnapshot;
  actions: SettingsActions;
}) {
  const { settings, status } = snapshot;
  return (
    <SettingsStack>
      <PermissionSettings
        permissions={snapshot.permissions}
        actions={actions}
      />

      <MicrophoneSettings snapshot={snapshot} actions={actions} />

      <SettingsGroup title="Sensitivity">
        <SensitivityRows
          settings={settings}
          status={status}
          onPatch={actions.onPatch}
        />
        <SettingsDisclosure
          title="Recording timing"
          description="When a recording starts, ends, and splits into another file."
        >
          <TimingRows settings={settings} onPatch={actions.onPatch} />
        </SettingsDisclosure>
      </SettingsGroup>

      <SettingsGroup title="System audio">
        <SettingSwitch
          label="Capture system audio"
          description="Records what calls and videos play on this Mac, such as Google Meet, Zoom, and YouTube."
          checked={settings.system_audio_enabled}
          onCheckedChange={(system_audio_enabled) =>
            void actions.onPatch({ system_audio_enabled })
          }
        />
        {settings.system_audio_enabled ? (
          <>
            <SystemAudioSettings
              settings={settings}
              onPatch={actions.onPatch}
              onPermissionRequired={() =>
                actions.onPermissionRequired("resume_source")
              }
            />
            <SettingsDisclosure
              title="Custom sources"
              description="Capture other apps and sites by the words in their window title."
            >
              <CustomSourceSettings
                settings={settings}
                onPatch={actions.onPatch}
              />
            </SettingsDisclosure>
          </>
        ) : null}
      </SettingsGroup>
    </SettingsStack>
  );
}

function TimingRows({
  settings,
  onPatch,
}: {
  settings: AppSettings;
  onPatch: SettingsActions["onPatch"];
}) {
  const atDefaults = (
    Object.keys(RECORDING_DEFAULTS) as Array<keyof RecordingProfile>
  ).every((key) => settings[key] === RECORDING_DEFAULTS[key]);
  return (
    <>
      {TIMING.map(({ key, label, min, max, description }) => (
        <SettingSlider
          key={key}
          label={label}
          description={description}
          value={settings[key]}
          min={min}
          max={max}
          step={50}
          suffix=" ms"
          onValueChange={(value) => void onPatch({ [key]: value })}
        />
      ))}
      <SettingSlider
        label="Longest recording"
        description={`A longer recording continues in another file. Now ${formatChunkDuration(settings.max_chunk_ms)}.`}
        value={settings.max_chunk_ms / 1_000}
        min={10}
        max={900}
        suffix=" sec"
        onValueChange={(seconds) =>
          void onPatch({ max_chunk_ms: seconds * 1_000 })
        }
      />
      <SettingRow
        label="Reset to defaults"
        description={
          atDefaults
            ? "The threshold and all timing values are at their defaults."
            : "Restores the threshold and all timing values."
        }
      >
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={atDefaults}
            >
              Reset
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Reset the threshold and timing?
              </AlertDialogTitle>
              <AlertDialogDescription>
                The threshold goes back to{" "}
                {formatDbfs(RECORDING_DEFAULTS.threshold_dbfs)} and the seven
                timing values to their defaults. Your current values are not
                kept.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => void onPatch(resetRecordingSettingsPatch())}
              >
                Reset values
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SettingRow>
    </>
  );
}
