import {
  type SelectOption,
  SettingSelect,
  SettingSwitch,
  SettingsGroup,
} from "./settings-controls";
import { t, translate, verbatim } from "@/i18n";
import { isLocalLiveModel } from "@/lib/models";
import { AS_SPOKEN_MODE } from "@/lib/output-modes";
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
  const off = !settings.auto_transcript_input_enabled;
  const editing = settings.transcription_mode !== AS_SPOKEN_MODE;
  const finalOnly = editing || settings.auto_transcript_input_final_only;
  const compatibleModels = models.filter(
    (model) =>
      isLocalLiveModel(model) ||
      ["openai-gpt-live-transcribe", "soniox-realtime-v5"].includes(model.id),
  );
  const modelOptions: SelectOption[] = [
    { value: "__default__", label: "Same as transcription" },
    ...compatibleModels.map((model) => ({
      value: model.id,
      label: translate(model.display_name),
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
      label: t("{model} (Unavailable)", {
        model: settings.auto_transcript_input_model,
      }),
    });
  }
  return (
    <SettingsGroup
      title="Auto-type from Capture"
      description="Types what Capture hears into the app you are using, without pressing keys."
    >
      <SettingSwitch
        label="Auto-type transcripts into cursor"
        checked={settings.auto_transcript_input_enabled}
        description="Works while input and transcription run. Needs Accessibility access."
        help="Uses Primary or merged microphones, never app audio or imported files."
        onCheckedChange={(auto_transcript_input_enabled) =>
          onPatch({ auto_transcript_input_enabled })
        }
      />
      <SettingSwitch
        label="Type final transcripts only"
        description={
          editing
            ? "On, because Transcript output mode edits the text before it is typed."
            : "Waits until Capture shows a phrase as final. Uses the transcription model."
        }
        checked={finalOnly}
        disabled={off || editing}
        onCheckedChange={(auto_transcript_input_final_only) =>
          onPatch({ auto_transcript_input_final_only })
        }
      />
      <SettingSelect
        label="Auto-type model"
        description={
          finalOnly
            ? "Not used. Final-only typing uses the transcription model."
            : "Smaller local models usually respond faster."
        }
        help="Works with Tiny ASR, an installed Whisper model, or a cloud realtime model you set up. Later corrections appear in Activity. WakeNote never erases text you have edited."
        value={settings.auto_transcript_input_model || "__default__"}
        disabled={off || finalOnly}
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
        disabled={off}
        onCheckedChange={(auto_transcript_input_trailing_space) =>
          onPatch({ auto_transcript_input_trailing_space })
        }
      />
    </SettingsGroup>
  );
}
