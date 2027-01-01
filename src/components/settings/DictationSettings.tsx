import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  type HotkeyRecorder,
  useHotkeyRecorder,
} from "@/hooks/use-hotkey-recorder";
import { t, translate, verbatim } from "@/i18n";
import { defaultSettings } from "@/lib/app-state";
import { microphoneName } from "@/lib/capture-controls";
import {
  formatModelLabel,
  groupModelsByLocation,
  modelSupportsContext,
  modelSupportsMultipleLanguageHints,
} from "@/lib/models";
import { PROMPT_MODE } from "@/lib/output-modes";
import { textRoute } from "@/lib/text-route";
import type {
  AppSettings,
  AppSnapshot,
  TranscriptionLanguage,
} from "@/lib/types";
import { DictationBubble, DictationSounds } from "./DictationFeedback";
import { HotkeyRow } from "./DictationHotkeys";
import { LanguageHintsRow } from "./LanguageHintsRow";
import { ModeEditor, type ModeEditorTarget } from "./ModeEditor";
import { OutputModeSettings } from "./OutputModeSettings";
import { RecentDictations } from "./RecentDictations";
import { settingId } from "./setting-id";
import {
  OpenSettingButton,
  ProviderNotice,
  SettingNotice,
} from "./SettingNotice";
import {
  type SelectOption,
  SettingRow,
  SettingSelect,
  SettingsGroup,
  SettingsStack,
  SettingSwitch,
} from "./settings-controls";
import { TextOutputSettings } from "./TextOutputSettings";
import { TranslationControls } from "./TranslationControls";
import type { SettingsActions } from "./types";

const DICTATION_LANGUAGES = [
  { value: "auto", label: "Auto-detect" },
  { value: "ko", label: "Korean" },
  { value: "en", label: "English" },
  { value: "ja", label: "Japanese" },
  { value: "zh", label: "Chinese" },
  { value: "es", label: "Spanish" },
  { value: "vi", label: "Vietnamese" },
  { value: "fr", label: "French" },
  { value: "de", label: "German" },
] as const satisfies ReadonlyArray<SelectOption<TranscriptionLanguage>>;

const DEFAULT_DICTATION_MODEL = "__default__";
const USABLE_MODEL_STATUSES = new Set(["ready", "installed", "unloaded"]);

export function dictationMicrophoneSummary(
  inputs: AppSettings["capture_microphones"],
) {
  const devices = inputs.slice(0, 2);
  return {
    label: t(devices.length > 1 ? "Automatic priority" : "Primary only"),
    description:
      devices.map(microphoneName).join(" + ") || t("No microphone selected"),
  };
}

interface SectionProps {
  snapshot: AppSnapshot;
  actions: SettingsActions;
}

export function DictationSettings({ snapshot, actions }: SectionProps) {
  const { settings } = snapshot;
  const savePatch = actions.onSavePatch ?? actions.onPatch;
  const recorder = useHotkeyRecorder({
    save: savePatch,
    suspend: actions.onSuspendDictationShortcut,
    resume: actions.onResumeDictationShortcut,
    pressedModifiers: actions.onPressedModifierShortcut,
    modeShortcuts: settings.mode_shortcuts,
  });
  const [editing, setEditing] = useState<ModeEditorTarget | null>(null);

  return (
    <SettingsStack>
      <DictationShortcuts
        snapshot={snapshot}
        actions={actions}
        recorder={recorder}
      />
      <TypedText snapshot={snapshot} actions={actions} />
      <OutputModeSettings
        snapshot={snapshot}
        actions={actions}
        recorder={recorder}
        onEdit={setEditing}
      />
      <SettingsGroup title="Translate">
        <TranslationControls
          scope="dictation"
          snapshot={snapshot}
          disabled={!settings.dictation_enabled}
          onPatch={actions.onPatch}
        />
      </SettingsGroup>
      <DictationSounds settings={settings} onPatch={actions.onPatch} />
      <DictationBubble settings={settings} onPatch={actions.onPatch} />
      <EnhancedPrompt
        snapshot={snapshot}
        actions={actions}
        recorder={recorder}
        onEdit={setEditing}
      />
      <TextOutputSettings
        settings={settings}
        models={snapshot.models}
        onPatch={actions.onPatch}
      />
      <div
        data-setting={settingId("Recent dictations")}
        className="rounded-xl data-[flash=true]:animate-flash"
      >
        <RecentDictations
          snapshot={snapshot}
          onOpenHistory={actions.onOpenDictationHistory}
        />
      </div>
      <ModeEditor
        target={editing}
        settings={settings}
        recorder={recorder}
        onSave={savePatch}
        onClose={() => {
          void recorder.cancel();
          setEditing(null);
        }}
      />
    </SettingsStack>
  );
}

function DictationShortcuts({
  snapshot,
  actions,
  recorder,
}: SectionProps & { recorder: HotkeyRecorder }) {
  const { settings, permissions } = snapshot;
  const on = settings.dictation_enabled;
  return (
    <SettingsGroup>
      <SettingSwitch
        label="Dictate with a shortcut"
        description={
          on
            ? "Press the keys, speak, and the text appears at your cursor in any app. Press Esc to cancel."
            : "Press keys, speak, and the text appears at your cursor in any app. Turn this on to change the dictation settings below."
        }
        checked={on}
        onCheckedChange={(dictation_enabled) =>
          void actions.onPatch({ dictation_enabled })
        }
      />
      {on && permissions.microphone.status !== "granted" ? (
        <SettingNotice
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={actions.onRequestMicrophonePermission}
            >
              {t("Allow access")}
            </Button>
          }
        >
          {t("WakeNote cannot hear you without Microphone access.")}
        </SettingNotice>
      ) : null}
      {on && permissions.accessibility.status !== "granted" ? (
        <SettingNotice
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={actions.onRequestAccessibilityPermission}
            >
              {t("Allow access")}
            </Button>
          }
        >
          {t("WakeNote cannot type for you without Accessibility access.")}
        </SettingNotice>
      ) : null}
      <HotkeyRow
        field="dictation_shortcut"
        label="Hold-to-dictate shortcut"
        description="Hold while you speak. Let go to type."
        value={settings.dictation_shortcut}
        resetTo={defaultSettings().dictation_shortcut}
        recorder={recorder}
        disabled={!on}
      />
      <HotkeyRow
        field="dictation_toggle_shortcut"
        label="Toggle dictation shortcut"
        description="Press once to start, and again to type. Up to 10 minutes."
        value={settings.dictation_toggle_shortcut}
        resetTo=""
        recorder={recorder}
        disabled={!on}
      />
    </SettingsGroup>
  );
}

function TypedText({ snapshot, actions }: SectionProps) {
  const { settings, models } = snapshot;
  const disabled = !settings.dictation_enabled;
  const microphones = dictationMicrophoneSummary(settings.capture_microphones);
  const modelOptions: SelectOption[] = [
    { value: DEFAULT_DICTATION_MODEL, label: "Same as transcription" },
    ...groupModelsByLocation(
      models.filter(
        (model) =>
          USABLE_MODEL_STATUSES.has(model.status) &&
          modelSupportsContext(model, "dictation"),
      ),
    ).flatMap((group) =>
      group.models.map((model) => ({
        value: model.id,
        label: translate(model.display_name),
        group: group.label,
      })),
    ),
  ];
  return (
    <SettingsGroup title="Typed text">
      {modelSupportsMultipleLanguageHints(
        settings.dictation_model || settings.selected_model,
      ) ? (
        <div
          data-setting={settingId("Dictation language")}
          className="data-[flash=true]:animate-flash"
        >
          <LanguageHintsRow
            label="Dictation language hints"
            description="Shared with Transcription and Meetings. Without hints, the language is detected."
            value={settings.transcription_language_hints}
            disabled={disabled}
            onChange={(transcription_language_hints) =>
              actions.onPatch({ transcription_language_hints })
            }
          />
        </div>
      ) : (
        <SettingSelect
          label="Dictation language"
          description="The language you speak."
          value={settings.dictation_language}
          options={DICTATION_LANGUAGES}
          disabled={disabled}
          onValueChange={(dictation_language) =>
            void actions.onPatch({ dictation_language })
          }
        />
      )}
      <SettingSelect
        label="Dictation model"
        description={
          settings.dictation_model
            ? undefined
            : t("Uses {model}, as set in Transcription.", {
                model: formatModelLabel(settings.selected_model, models),
              })
        }
        value={settings.dictation_model || DEFAULT_DICTATION_MODEL}
        options={modelOptions}
        disabled={disabled}
        onValueChange={(value) =>
          void actions.onPatch({
            dictation_model: value === DEFAULT_DICTATION_MODEL ? "" : value,
          })
        }
      />
      <SettingRow
        label="Dictation microphones"
        description={verbatim(
          `${microphones.description} · ${microphones.label}`,
        )}
        help="Dictation uses the Primary and optional Secondary microphone chosen in Audio. With two, it keeps the cleaner signal by itself."
      >
        <OpenSettingButton section="audio" setting="Primary microphone">
          {t("Change in Audio")}
        </OpenSettingButton>
      </SettingRow>
      <SettingSwitch
        label="Copy result to clipboard"
        description={
          settings.dictation_copy_to_clipboard
            ? "The typed text stays on the clipboard."
            : "Your clipboard comes back after the text is typed."
        }
        checked={settings.dictation_copy_to_clipboard}
        disabled={disabled}
        onCheckedChange={(dictation_copy_to_clipboard) =>
          void actions.onPatch({ dictation_copy_to_clipboard })
        }
      />
      <SettingSwitch
        label="Remove trailing space"
        description="Drops spaces at the end of the text."
        checked={settings.dictation_remove_trailing_space}
        disabled={disabled}
        onCheckedChange={(dictation_remove_trailing_space) =>
          void actions.onPatch({ dictation_remove_trailing_space })
        }
      />
    </SettingsGroup>
  );
}

function EnhancedPrompt({
  snapshot,
  actions,
  recorder,
  onEdit,
}: SectionProps & {
  recorder: HotkeyRecorder;
  onEdit: (target: ModeEditorTarget) => void;
}) {
  const { settings } = snapshot;
  const { blockedReason } = textRoute(snapshot, "text_transform");
  const disabled = !settings.dictation_enabled;
  return (
    <SettingsGroup
      title="Enhanced Prompt"
      description="Hold a separate shortcut and describe a task. A prompt for an AI assistant is typed."
    >
      <SettingSwitch
        label="Use the Enhanced Prompt shortcut"
        checked={settings.enhance_prompt_enabled}
        disabled={disabled}
        onCheckedChange={(enhance_prompt_enabled) =>
          void actions.onPatch({ enhance_prompt_enabled })
        }
      />
      {!disabled && settings.enhance_prompt_enabled && blockedReason ? (
        <ProviderNotice
          feature="Enhanced Prompt"
          reason={translate(blockedReason)}
        />
      ) : null}
      <HotkeyRow
        field="enhance_prompt_shortcut"
        label="Enhanced Prompt shortcut"
        description="Hold while you speak. Let go to type the prompt."
        recordingHint="Press the new keys, with a main key such as Space. Esc cancels."
        value={settings.enhance_prompt_shortcut}
        resetTo={defaultSettings().enhance_prompt_shortcut}
        recorder={recorder}
        disabled={disabled}
      />
      <SettingRow
        label="Prompt mode instructions"
        description="Enhanced Prompt rewrites your words with the Prompt mode's instructions."
      >
        <Button
          size="sm"
          variant="outline"
          onClick={(event) =>
            onEdit({ id: PROMPT_MODE, opener: event.currentTarget })
          }
        >
          {t("Edit instructions")}
        </Button>
      </SettingRow>
    </SettingsGroup>
  );
}
