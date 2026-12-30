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
  label: string;
  /** Words people may type instead, separated by spaces. Korean is welcome. */
  keywords?: string;
  /** The setting that decides whether this one is shown, when one does. */
  fallback?: string;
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

/** Settings that match a typed text, best first, then in page order. */
export function searchSettings(query: string): SettingsSearchEntry[] {
  return SETTINGS_SEARCH.map((entry) => ({
    entry,
    rank: commandFilter(entry.label, query, entry.keywords?.split(" ")),
  }))
    .filter(({ rank }) => rank > 0)
    .sort((a, b) => b.rank - a.rank)
    .map(({ entry }) => entry);
}

export function settingsSectionLabel(section: SettingsSection): string {
  return SETTINGS_SECTIONS.find(({ id }) => id === section)!.label;
}
