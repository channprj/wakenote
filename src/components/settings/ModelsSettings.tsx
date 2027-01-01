import { useMemo } from "react";
import { type ModelActions, ModelManager } from "@/components/ModelManager";
import { Button } from "@/components/ui/button";
import { t, translate, verbatim } from "@/i18n";
import { withConnections } from "@/lib/model-choice";
import {
  formatModelLabel,
  groupModelsByLocation,
  meetingTranscriptionModels,
  modelSupportsMultipleLanguageHints,
  resolveMeetingModelId,
} from "@/lib/models";
import {
  AS_SPOKEN_MODE,
  findMode,
  isBuiltInMode,
  outputModes,
} from "@/lib/output-modes";
import { textRoute } from "@/lib/text-route";
import type { AppSettings, AppSnapshot, ModelDescriptor } from "@/lib/types";
import { LanguageHintsRow } from "./LanguageHintsRow";
import { ProviderNotice } from "./SettingNotice";
import { settingId } from "./setting-id";
import { SettingTextInput } from "./SettingTextInput";
import {
  SettingsDisclosure,
  SettingsGroup,
  SettingsStack,
  SettingSelect,
  SettingSwitch,
} from "./settings-controls";
import { TranscriptionCostDashboard } from "./TranscriptionCostDashboard";
import {
  FallbackModelSetting,
  StreamingSetting,
} from "./TranscriptionOptionsSettings";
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
  const transcriptMode = findMode(settings, settings.transcription_mode);
  // A built-in mode has a name in every language; the user's own has one.
  const modeName = ({ id, name }: { id: string; name: string }) =>
    isBuiltInMode(id) ? translate(name) : verbatim(name);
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
      onConnect: (provider) => actions.onOpenSetting("integrations", provider),
    }),
    [actions],
  );
  const languageHints = (
    <LanguageHintsRow
      value={settings.transcription_language_hints}
      onChange={(transcription_language_hints) =>
        actions.onPatch({ transcription_language_hints })
      }
    />
  );
  return (
    <SettingsStack>
      <ModelManager
        models={models}
        settings={settings}
        credentials={snapshot}
        actions={modelActions}
      >
        <FallbackModelSetting
          settings={settings}
          models={models}
          credentials={snapshot}
          onPatch={actions.onPatch}
        />
        <MeetingModelSetting
          settings={settings}
          models={withConnections(models, snapshot)}
          onPatch={actions.onPatch}
        />
        {usesSoniox ? (
          <div
            data-setting={settingId("Transcription language")}
            className="data-[flash=true]:animate-flash"
          >
            {languageHints}
          </div>
        ) : (
          <>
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
                { value: "vi", label: "Vietnamese" },
                { value: "fr", label: "French" },
                { value: "de", label: "German" },
              ]}
              onValueChange={(transcription_language) =>
                actions.onPatch({ transcription_language })
              }
            />
            <SettingsDisclosure
              title="Expected languages"
              description="Used when Soniox or Tiny ASR detects the language of a recording, a meeting, or dictation."
            >
              {languageHints}
            </SettingsDisclosure>
          </>
        )}
      </ModelManager>

      <SettingsGroup title="Translation">
        <TranslationControls
          scope="transcription"
          snapshot={snapshot}
          onPatch={actions.onPatch}
        />
      </SettingsGroup>

      <SettingsGroup title="Editing and filtering">
        <SettingSelect
          label="Transcript mode"
          description="AI edits final recordings and imported files in this mode. Modes are described and edited in Dictation. If editing fails, the original text is kept."
          value={transcriptMode.id}
          options={[
            { value: AS_SPOKEN_MODE, label: "Keep as transcribed" },
            ...outputModes(settings)
              .filter((mode) => mode.id !== AS_SPOKEN_MODE)
              .map((mode) => ({ value: mode.id, label: modeName(mode) })),
          ]}
          onValueChange={(transcription_mode) =>
            void actions.onPatch({ transcription_mode })
          }
        />
        {transcriptMode.id !== AS_SPOKEN_MODE && editing.blockedReason ? (
          <ProviderNotice
            feature={t("{name} mode", { name: modeName(transcriptMode) })}
            reason={verbatim(editing.blockedReason)}
          />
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
        <StreamingSetting
          settings={settings}
          models={models}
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
              {t("Choose…")}
            </Button>
          }
        />
      </SettingsGroup>
    </SettingsStack>
  );
}

/** Radix Select has no empty value; the setting's empty string follows. */
const FOLLOW_TRANSCRIPTION = "__default__";

function MeetingModelSetting({
  settings,
  models,
  onPatch,
}: {
  settings: AppSettings;
  models: ModelDescriptor[];
  onPatch: SettingsActions["onPatch"];
}) {
  const configured = settings.meeting_model.trim();
  const selected = settings.selected_model;
  const followed = resolveMeetingModelId("", selected, models);
  return (
    <SettingSelect
      label="Meeting model"
      description={
        !followed
          ? "No model can transcribe meetings yet."
          : configured || followed === selected
            ? "The model offered first for a meeting."
            : t(
                "The model offered first for a meeting. Uses {followed} while {selected} cannot transcribe meetings.",
                {
                  followed: formatModelLabel(followed, models),
                  selected: formatModelLabel(selected, models),
                },
              )
      }
      value={
        configured
          ? resolveMeetingModelId(configured, selected, models)
          : FOLLOW_TRANSCRIPTION
      }
      options={[
        { value: FOLLOW_TRANSCRIPTION, label: "Same as transcription" },
        ...groupModelsByLocation(meetingTranscriptionModels(models)).flatMap(
          (group) =>
            group.models.map((model) => ({
              value: model.id,
              label: verbatim(model.display_name),
              group: group.label,
            })),
        ),
      ]}
      onValueChange={(value) =>
        void onPatch({
          meeting_model: value === FOLLOW_TRANSCRIPTION ? "" : value,
        })
      }
    />
  );
}
