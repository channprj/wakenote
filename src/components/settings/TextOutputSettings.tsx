import {
  SettingSelect,
  SettingSwitch,
  SettingsGroup,
} from "./settings-controls";
import type { AppSettings, ModelDescriptor } from "@/lib/types";

/** Types what Capture hears into the app in front. */
export function TextOutputSettings({
  settings,
  onPatch,
  models = [],
}: {
  settings: AppSettings;
  onPatch: (patch: Partial<AppSettings>) => void;
  models?: ModelDescriptor[];
}) {
  const editing = settings.transcription_post_processing_enabled;
  const finalOnly = editing || settings.auto_transcript_input_final_only;
  const compatibleModels = models.filter(
    (model) =>
      model.provider_runtime === "whisper-rs" ||
      ["openai-gpt-live-transcribe", "soniox-realtime-v5"].includes(model.id),
  );
  const modelOptions = [
    { value: "__default__", label: "Default transcription model" },
    ...compatibleModels.map((model) => ({
      value: model.id,
      label: model.display_name,
      disabled: !["ready", "installed", "unloaded"].includes(model.status),
    })),
  ];
  if (
    settings.auto_transcript_input_model &&
    !modelOptions.some(
      (model) => model.value === settings.auto_transcript_input_model,
    )
  ) {
    modelOptions.push({
      value: settings.auto_transcript_input_model,
      label: `${settings.auto_transcript_input_model} (Unavailable)`,
    });
  }
  return (
    <SettingsGroup
      title="Auto-type from Capture"
      description="Type what Capture hears into the app you are using."
    >
      <SettingSwitch
        label="Auto-type transcripts into cursor"
        checked={settings.auto_transcript_input_enabled}
        description="Uses Primary or merged microphones, never app audio or imported files. Requires running input, transcription, and Accessibility permission."
        onCheckedChange={(auto_transcript_input_enabled) =>
          onPatch({ auto_transcript_input_enabled })
        }
      />
      <SettingSwitch
        label="Type final transcripts only"
        description={
          editing
            ? "Auto-process transcriptions is on. Auto-type waits for the edited text before typing."
            : "Types each phrase once Capture shows it as final, with Capture's usual chunk length and transcription model. Partial text is not typed."
        }
        checked={finalOnly}
        disabled={!settings.auto_transcript_input_enabled || editing}
        title={
          settings.auto_transcript_input_enabled
            ? undefined
            : "Enable auto-type before choosing final-only typing."
        }
        onCheckedChange={(auto_transcript_input_final_only) =>
          onPatch({ auto_transcript_input_final_only })
        }
      />
      <SettingSelect
        label="Auto-type model"
        description="Choose an installed Whisper model or a configured cloud realtime model. Smaller local models usually respond faster. Final corrections stay in Activity; WakeNote never erases text you have edited."
        value={settings.auto_transcript_input_model || "__default__"}
        disabled={finalOnly}
        title={
          finalOnly
            ? "Final-only typing uses the transcription model, so this model is not used."
            : undefined
        }
        options={modelOptions}
        onValueChange={(model) =>
          onPatch({
            auto_transcript_input_model: model === "__default__" ? "" : model,
          })
        }
      />
      <SettingSwitch
        label="Add trailing space after auto-type"
        checked={settings.auto_transcript_input_trailing_space}
        disabled={!settings.auto_transcript_input_enabled}
        title={
          settings.auto_transcript_input_enabled
            ? "Append one space after each transcript."
            : "Enable auto-type before adding a trailing space."
        }
        onCheckedChange={(auto_transcript_input_trailing_space) =>
          onPatch({ auto_transcript_input_trailing_space })
        }
      />
    </SettingsGroup>
  );
}
