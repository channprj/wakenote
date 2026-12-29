import { LanguageHintsControl } from "@/components/LanguageHintsControl";
import { Button } from "@/components/ui/button";
import {
  type HotkeyRecorder,
  useHotkeyRecorder,
} from "@/hooks/use-hotkey-recorder";
import { defaultSettings } from "@/lib/app-state";
import {
  formatModelLabel,
  groupModelsByLocation,
  modelSupportsContext,
  modelSupportsMultipleLanguageHints,
} from "@/lib/models";
import { textRoute } from "@/lib/text-route";
import type {
  AppSettings,
  AppSnapshot,
  TranscriptionLanguage,
} from "@/lib/types";
import { AutomaticEditing } from "./AutomaticEditing";
import { DictationBubble, DictationSounds } from "./DictationFeedback";
import { HotkeyRow } from "./DictationHotkeys";
import { DictionarySettingsCard } from "./DictionarySettingsCard";
import { RecentDictations } from "./RecentDictations";
import { settingId } from "./setting-id";
import {
  OpenSectionButton,
  ProviderNotice,
  SettingNotice,
} from "./SettingNotice";
import {
  type SelectOption,
  SettingRow,
  SettingsDisclosure,
  SettingSelect,
  SettingsGroup,
  SettingsStack,
  SettingSwitch,
} from "./settings-controls";
import { SettingsTextEditor } from "./SettingsTextEditor";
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
    label: devices.length > 1 ? "Automatic priority" : "Primary only",
    description:
      devices.map((device) => device.label).join(" + ") ||
      "No microphone selected",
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
  });

  return (
    // Positioned, so that hidden status texts scroll with the page.
    <div className="relative">
      <SettingsStack>
        <DictationShortcuts
          snapshot={snapshot}
          actions={actions}
          recorder={recorder}
        />
        <TypedText snapshot={snapshot} actions={actions} />
        <AutomaticEditing snapshot={snapshot} actions={actions} />
        <SettingsGroup title="Translate">
          <TranslationControls
            scope="dictation"
            snapshot={snapshot}
            disabled={!settings.dictation_enabled}
            onPatch={actions.onPatch}
          />
        </SettingsGroup>
        <EnhancedPrompt
          snapshot={snapshot}
          actions={actions}
          recorder={recorder}
        />
        <DictionarySettingsCard
          settings={settings}
          status={snapshot.dictionary_file_status}
          onPatch={savePatch}
          onOpenFile={actions.onOpenDictionaryFile}
          onReloadFile={actions.onReloadDictionaryFile}
        />
        <RecentDictations
          snapshot={snapshot}
          onOpenHistory={actions.onOpenDictationHistory}
        />
        <DictationSounds settings={settings} onPatch={actions.onPatch} />
        <DictationBubble settings={settings} onPatch={actions.onPatch} />
        <TextOutputSettings
          settings={settings}
          models={snapshot.models}
          onPatch={actions.onPatch}
        />
      </SettingsStack>
    </div>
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
            ? "Press the keys, speak, and the text appears at your cursor in any app."
            : "Press keys, speak, and the text appears at your cursor in any app. Turn this on to change the dictation settings below."
        }
        help="To cancel, press Escape in WakeNote or choose Cancel Current Operation from the menu bar."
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
              Allow access
            </Button>
          }
        >
          WakeNote cannot hear you without Microphone access.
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
              Allow access
            </Button>
          }
        >
          WakeNote cannot type for you without Accessibility access.
        </SettingNotice>
      ) : null}
      <HotkeyRow
        field="dictation_shortcut"
        label="Hold-to-dictate hotkey"
        description="Hold while you speak. Let go to type."
        value={settings.dictation_shortcut}
        resetTo={defaultSettings().dictation_shortcut}
        recorder={recorder}
        disabled={!on}
      />
      <HotkeyRow
        field="dictation_toggle_shortcut"
        label="Toggle dictation hotkey"
        description="Press once to start, and again to type."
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
    { value: DEFAULT_DICTATION_MODEL, label: "Default transcription model" },
    ...groupModelsByLocation(
      models.filter(
        (model) =>
          USABLE_MODEL_STATUSES.has(model.status) &&
          modelSupportsContext(model, "dictation"),
      ),
    ).flatMap((group) =>
      group.models.map((model) => ({
        value: model.id,
        label: model.display_name,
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
          <LanguageHintsControl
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
            : `Uses ${formatModelLabel(settings.selected_model, models)}, as set in Transcription.`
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
        description={`${microphones.description} · ${microphones.label}`}
        help="Dictation uses the Primary and optional Secondary microphone chosen in Audio. With two, it keeps the cleaner signal by itself."
      >
        <OpenSectionButton section="audio" label="Change in Audio" />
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
}: SectionProps & { recorder: HotkeyRecorder }) {
  const { settings } = snapshot;
  const { blockedReason } = textRoute(snapshot, "text_transform");
  const disabled = !settings.dictation_enabled;
  return (
    <SettingsGroup
      title="Enhanced Prompt"
      description="Hold a separate shortcut and describe a task. A prompt for an AI assistant is typed."
    >
      <SettingSwitch
        label="Enhanced Prompt mode"
        checked={settings.enhance_prompt_enabled}
        disabled={disabled}
        onCheckedChange={(enhance_prompt_enabled) =>
          void actions.onPatch({ enhance_prompt_enabled })
        }
      />
      {!disabled && settings.enhance_prompt_enabled && blockedReason ? (
        <ProviderNotice feature="Enhanced Prompt" reason={blockedReason} />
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
      <SettingsDisclosure
        title="Prompt instructions"
        description="How your words are rewritten. The AI prompt writing style uses them too."
      >
        <div
          data-setting={settingId("Enhanced Prompt system prompt")}
          className="data-[flash=true]:animate-flash"
        >
          <SettingsTextEditor
            label="Enhanced Prompt system prompt"
            value={settings.enhance_prompt_system_prompt}
            defaultValue={defaultSettings().enhance_prompt_system_prompt}
            onSave={(enhance_prompt_system_prompt) =>
              (actions.onSavePatch ?? actions.onPatch)({
                enhance_prompt_system_prompt,
              })
            }
          />
        </div>
      </SettingsDisclosure>
    </SettingsGroup>
  );
}
