import { useMemo } from "react";
import { LanguageHintsControl } from "@/components/LanguageHintsControl";
import { type ModelActions, ModelManager } from "@/components/ModelManager";
import { Button } from "@/components/ui/button";
import { modelSupportsMultipleLanguageHints } from "@/lib/models";
import { textRoute } from "@/lib/text-route";
import type { AppSnapshot } from "@/lib/types";
import { openIntegration } from "./open-integration";
import { SettingNotice } from "./SettingNotice";
import { SettingTextInput } from "./SettingTextInput";
import {
  SettingsDisclosure,
  SettingsGroup,
  SettingsStack,
  SettingSelect,
  SettingSwitch,
} from "./settings-controls";
import { TranscriptionCostDashboard } from "./TranscriptionCostDashboard";
import { TranscriptionOptionsSettings } from "./TranscriptionOptionsSettings";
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
  const usesSoniox = modelSupportsMultipleLanguageHints(
    settings.selected_model,
  );
  const modelActions = useMemo<ModelActions>(
    () => ({
      onUse: (selected_model) => void actions.onPatch({ selected_model }),
      onVerify: actions.onVerifyModel,
      onDownload: actions.onDownloadModel,
      onCancelDownload: actions.onCancelModelDownload,
      onDelete: actions.onDeleteModel,
      onConnect: openIntegration,
    }),
    [actions],
  );
  const languageHints = (
    // The control brings no side padding of its own.
    <div className="@container/field-group has-[>[data-slot=field]]:px-4 has-[>[data-slot=field]]:py-1">
      <LanguageHintsControl
        value={settings.transcription_language_hints}
        onChange={(transcription_language_hints) =>
          actions.onPatch({ transcription_language_hints })
        }
      />
    </div>
  );
  return (
    <SettingsStack>
      <ModelManager
        models={models}
        settings={settings}
        credentials={snapshot}
        actions={modelActions}
      />

      <SettingsGroup title="Language and translation">
        {usesSoniox ? (
          languageHints
        ) : (
          <SettingSelect
            label="Transcription language"
            description="Auto-detect finds the language of each recording."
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
        )}
        <TranslationControls
          scope="transcription"
          snapshot={snapshot}
          onPatch={actions.onPatch}
        />
        {usesSoniox ? null : (
          <SettingsDisclosure
            title="Languages for Soniox"
            description="Used when Soniox transcribes a recording, a meeting, or dictation."
          >
            {languageHints}
          </SettingsDisclosure>
        )}
      </SettingsGroup>

      <SettingsGroup title="Editing and filtering">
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
          <SettingNotice
            action={
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => openIntegration("Text processing provider")}
              >
                Open Integrations
              </Button>
            }
          >
            Automatic editing is on but cannot run. {editing.blockedReason}.
          </SettingNotice>
        ) : null}
        <SettingSwitch
          label="Hide low-confidence transcripts"
          description="Leaves out text the model was unsure about, such as phrases it hears in background noise."
          checked={settings.suppress_low_confidence_transcripts}
          onCheckedChange={(suppress_low_confidence_transcripts) =>
            actions.onPatch({ suppress_low_confidence_transcripts })
          }
        />
      </SettingsGroup>

      <TranscriptionCostDashboard
        onDetails={actions.onOpenTranscriptionCosts}
      />

      <SettingsGroup title="Advanced">
        <TranscriptionOptionsSettings
          settings={settings}
          models={models}
          credentials={snapshot}
          onPatch={actions.onPatch}
        />
        <SettingTextInput
          label="Model folder"
          description="Where downloaded models are kept."
          value={settings.model_directory}
          onSave={(model_directory) =>
            (actions.onSavePatch ?? actions.onPatch)({ model_directory })
          }
          action={
            <Button
              type="button"
              variant="outline"
              onClick={actions.onChooseModelDirectory}
            >
              Choose…
            </Button>
          }
        />
      </SettingsGroup>
    </SettingsStack>
  );
}
