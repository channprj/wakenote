import { translate } from "@/i18n";
import type { Label } from "../settings-controls";
import { commandFilter } from "@/lib/command-filter";
import { SETTINGS_SECTIONS, type SettingsSection } from "@/lib/navigation";
import { audioEntries } from "./audio";
import { dictationEntries } from "./dictation";
import { dictionaryEntries } from "./dictionary";
import { generalEntries } from "./general";
import { integrationsEntries } from "./integrations";
import { modelsEntries } from "./models";
import { storageEntries } from "./storage";
import { subtitlesEntries } from "./subtitles";

export interface SettingEntry {
  /** Exactly the label of the `SettingRow`; it is how a jump finds the row. */
  label: Label;
  /** Words people may type instead, separated by spaces. Korean is welcome. */
  keywords?: string;
  /** The setting that decides whether this one is shown, when one does. */
  fallback?: Label;
}

export interface SettingsSearchEntry extends SettingEntry {
  section: SettingsSection;
}

const entriesBySection: Record<SettingsSection, readonly SettingEntry[]> = {
  general: generalEntries,
  audio: audioEntries,
  models: modelsEntries,
  dictation: dictationEntries,
  dictionary: dictionaryEntries,
  subtitles: subtitlesEntries,
  storage: storageEntries,
  integrations: integrationsEntries,
};

/** Every setting, in the order of the settings pages. */
export const SETTINGS_SEARCH: readonly SettingsSearchEntry[] =
  SETTINGS_SECTIONS.flatMap(({ id }) =>
    entriesBySection[id].map((entry) => ({ ...entry, section: id })),
  );

/** The sections by name. No row has that name, so a jump stays at the top. */
const SECTION_SEARCH: readonly SettingsSearchEntry[] = SETTINGS_SECTIONS.map(
  ({ id, label, keywords }) => ({ section: id, label, keywords }),
);

/** The sections, then every setting. */
export const SETTINGS_INDEX = [...SECTION_SEARCH, ...SETTINGS_SEARCH];

/** Say what to do with a setting, not which one. */
const FILLERS = new Set(
  "변경 설정 선택 수정 끄기 켜기 추가 change set choose select edit turn on off to the in at if my setting settings".split(
    " ",
  ),
);

/**
 * Sections and settings that match a typed text, best first, then in page
 * order. When nothing has every word, words such as "change" do not count.
 */
export function searchSettings(query: string): SettingsSearchEntry[] {
  const found = match(query);
  if (found.length > 0) return found;
  const words = query.trim().split(/\s+/);
  const named = words.filter((word) => !FILLERS.has(word.toLowerCase()));
  return named.length > 0 && named.length < words.length
    ? match(named.join(" "))
    : [];
}

function match(query: string): SettingsSearchEntry[] {
  return SETTINGS_INDEX.map((entry) => ({
    entry,
    // The English name keeps finding the setting in every language.
    rank: commandFilter(translate(entry.label), query, [
      entry.label,
      entry.keywords ?? "",
    ]),
  }))
    .filter(({ rank }) => rank > 0)
    .sort((a, b) => b.rank - a.rank)
    .map(({ entry }) => entry);
}

export function settingsSectionLabel(section: SettingsSection) {
  return SETTINGS_SECTIONS.find(({ id }) => id === section)!.label;
}

export const isSettingsSection = ({ section, label }: SettingsSearchEntry) =>
  label === settingsSectionLabel(section);
