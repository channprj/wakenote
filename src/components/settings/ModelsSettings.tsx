import { FolderOpenIcon } from "lucide-react";
import { ModelManager } from "@/components/ModelManager";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";
import { LanguageHintsControl } from "@/components/LanguageHintsControl";
import {
  formatModelLabel,
  modelSupportsMultipleLanguageHints,
} from "@/lib/models";
import { modelStatusBadgeTone } from "@/lib/status-summary";
import { textRoute } from "@/lib/text-route";
import type { AppSnapshot } from "@/lib/types";
import {
  SettingsCard,
  SettingSelect,
  SettingSwitch,
} from "./settings-controls";
import { TranscriptionOptionsSettings } from "./TranscriptionOptionsSettings";
import { TranscriptionCostDashboard } from "./TranscriptionCostDashboard";
import { TranslationControls } from "./TranslationControls";
import type { SettingsActions } from "./types";

export function ModelsSettings({
  snapshot,
  actions,
}: {
  snapshot: AppSnapshot;
  actions: SettingsActions;
}) {
  const { settings, models } = snapshot;
  const editing = textRoute(snapshot, "text_transform");
  const selectedStatus =
    models.find((model) => model.id === settings.selected_model)?.status ?? "";
  return (
    <div className="flex flex-col gap-7">
      <div data-slot="model-files-card">
        <SettingsCard
          title="Model files"
          description="Local speech recognition runtime."
        >
          <Field orientation="responsive" className="settings-row">
            <FieldContent>
              <FieldLabel>Model Directory</FieldLabel>
              <FieldDescription className="overflow-wrap-anywhere">
                Store downloaded model files in this folder.
              </FieldDescription>
            </FieldContent>
            <div className="settings-inline-control">
              <Input
                aria-label="Model Directory"
                value={settings.model_directory}
                title={settings.model_directory}
                onChange={(event) =>
                  actions.onPatch({
                    model_directory: event.currentTarget.value,
                  })
                }
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={actions.onChooseModelDirectory}
              >
                <FolderOpenIcon data-icon="inline-start" />
                Choose Folder
              </Button>
            </div>
          </Field>
          <Field orientation="horizontal" className="settings-row">
            <FieldContent>
              <FieldLabel>Selected model</FieldLabel>
              <FieldDescription>
                The active model used for new transcription jobs.
              </FieldDescription>
            </FieldContent>
            <StatusBadge tone={modelStatusBadgeTone(selectedStatus)}>
              {formatModelLabel(settings.selected_model, models)}
            </StatusBadge>
          </Field>
        </SettingsCard>
      </div>

      <SettingsCard title="Language">
        {!modelSupportsMultipleLanguageHints(settings.selected_model) ? (
          <SettingSelect
            label="Transcription Language"
            value={settings.transcription_language}
            options={[
              { value: "auto", label: "Auto-detect" },
              { value: "ko", label: "Korean" },
              { value: "en", label: "English" },
              { value: "ja", label: "Japanese" },
              { value: "zh", label: "Chinese" },
              { value: "es", label: "Spanish" },
              { value: "fr", label: "French" },
              { value: "de", label: "German" },
            ]}
            onValueChange={(transcription_language) =>
              actions.onPatch({ transcription_language })
            }
          />
        ) : null}
        <LanguageHintsControl
          value={settings.transcription_language_hints}
          onChange={(transcription_language_hints) =>
            actions.onPatch({ transcription_language_hints })
          }
        />
        <TranslationControls
          scope="transcription"
          snapshot={snapshot}
          onPatch={actions.onPatch}
        />
      </SettingsCard>

      <SettingsCard title="Editing">
        <SettingSwitch
          label="Auto-process transcriptions"
          description="Edits final recordings and imported files in the style set under Dictation. If editing fails, the original text is kept."
          checked={settings.transcription_post_processing_enabled}
          onCheckedChange={(transcription_post_processing_enabled) =>
            void actions.onPatch({ transcription_post_processing_enabled })
          }
        />
        {settings.transcription_post_processing_enabled &&
        editing.blockedReason ? (
          <Alert variant="destructive">
            <AlertDescription>
              Automatic editing is on but cannot run. {editing.blockedReason}.
            </AlertDescription>
          </Alert>
        ) : null}
      </SettingsCard>

      <TranscriptionOptionsSettings
        settings={settings}
        models={models}
        credentials={snapshot}
        onPatch={actions.onPatch}
      />

      <SettingsCard title="Filtering">
        <SettingSwitch
          label="Hide low-confidence transcripts"
          description="Leave out text the model was unsure about, such as phrases it hears in background noise."
          checked={settings.suppress_low_confidence_transcripts}
          onCheckedChange={(suppress_low_confidence_transcripts) =>
            actions.onPatch({ suppress_low_confidence_transcripts })
          }
        />
      </SettingsCard>

      <TranscriptionCostDashboard
        onDetails={actions.onOpenTranscriptionCosts}
      />

      <ModelManager
        models={models}
        settings={settings}
        onPatch={actions.onPatch}
        onVerify={actions.onVerifyModel}
        onDownload={actions.onDownloadModel}
        onCancelDownload={actions.onCancelModelDownload}
        onDelete={actions.onDeleteModel}
      />
    </div>
  );
}
