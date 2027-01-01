import { translate } from "@/i18n";
import { textRoute } from "@/lib/text-route";
import type {
  AppSettings,
  AppSnapshot,
  TranscriptionLanguage,
} from "@/lib/types";
import { ProviderNotice } from "./SettingNotice";
import {
  SettingSelect,
  SettingSwitch,
  type SelectOption,
} from "./settings-controls";

export const TRANSLATION_LANGUAGES = [
  { value: "ko", label: "Korean" },
  { value: "en", label: "English" },
  { value: "ja", label: "Japanese" },
  { value: "zh", label: "Chinese" },
  { value: "es", label: "Spanish" },
  { value: "vi", label: "Vietnamese" },
  { value: "fr", label: "French" },
  { value: "de", label: "German" },
] as const satisfies ReadonlyArray<SelectOption<TranscriptionLanguage>>;

const TEXTS = {
  subtitle: {
    language: "Subtitles translation language",
    enable: "Translate subtitles",
  },
  transcription: {
    language: "Transcripts translation language",
    enable: "Translate transcripts",
  },
  dictation: {
    language: "Dictation translation language",
    enable: "Translate dictation",
  },
} as const;

/** Target language, then the switch that uses it. */
export function TranslationControls({
  scope,
  snapshot,
  disabled = false,
  onPatch,
}: {
  scope: "subtitle" | "transcription" | "dictation";
  snapshot: AppSnapshot;
  disabled?: boolean;
  onPatch: (patch: Partial<AppSettings>) => void;
}) {
  const { settings } = snapshot;
  const route = textRoute(snapshot, "text_transform");
  const enabled = `${scope}_translation_enabled` as const;
  const language = `${scope}_translation_language` as const;
  const target = settings[language];
  const hasTarget = target !== null && target !== "auto";
  return (
    <>
      <SettingSelect
        label={TEXTS[scope].language}
        value={hasTarget ? target : "none"}
        disabled={disabled}
        options={
          scope === "transcription"
            ? [{ value: "none", label: "Not set" }, ...TRANSLATION_LANGUAGES]
            : TRANSLATION_LANGUAGES
        }
        onValueChange={(value) => {
          if (scope === "transcription" && value === "none") {
            onPatch({
              transcription_translation_language: null,
              transcription_translation_enabled: false,
            });
          } else {
            onPatch({ [language]: value });
          }
        }}
      />
      <SettingSwitch
        label={TEXTS[scope].enable}
        checked={settings[enabled] && hasTarget}
        disabled={disabled || !hasTarget}
        description={
          !hasTarget
            ? "Choose a translation language first. Original transcripts are preserved."
            : route.provider === "custom"
              ? "Sends text to your chat server. Provider charges may apply. Original transcripts are preserved."
              : "Sends text to your OpenRouter model. Provider charges may apply. Original transcripts are preserved."
        }
        onCheckedChange={(value) => onPatch({ [enabled]: value })}
      />
      {settings[enabled] && hasTarget && !disabled && route.blockedReason ? (
        <ProviderNotice
          feature="Translation"
          reason={translate(route.blockedReason)}
        />
      ) : null}
    </>
  );
}
