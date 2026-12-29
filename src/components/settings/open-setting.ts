import { createContext, useContext } from "react";
import type { SettingsSection } from "@/lib/navigation";

/** Goes to a settings page and, when `label` is given, to that setting on it. */
export type OpenSetting = (section: SettingsSection, label?: string) => void;

/** Lets a setting link to another page without passing the action through every row. */
export const OpenSettingContext = createContext<OpenSetting>(() => {});

export function useOpenSetting(): OpenSetting {
  return useContext(OpenSettingContext);
}
