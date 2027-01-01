import type { AppSettings, InterfaceDensity, ThemeMode } from "./types";

/** Accent choices. `value` is what `theme_primary_color` stores. */
export const ACCENTS = [
  { id: "teal", label: "Teal", value: "#000" },
  { id: "blue", label: "Blue", value: "blue" },
  { id: "violet", label: "Violet", value: "violet" },
  { id: "pink", label: "Pink", value: "pink" },
  { id: "orange", label: "Orange", value: "orange" },
  { id: "graphite", label: "Graphite", value: "graphite" },
] as const;

export type AccentId = (typeof ACCENTS)[number]["id"];

export interface Appearance {
  mode: ThemeMode;
  accent: AccentId;
  density: InterfaceDensity;
}

/** Percentages of the "Text size" setting, as `INTERFACE_ZOOM_*` in settings.rs. */
export const INTERFACE_ZOOM = { min: 50, max: 300, step: 10 } as const;

const STORAGE_KEY = "wakenote.appearance";
const DEFAULT_APPEARANCE: Appearance = {
  mode: "dark",
  accent: "teal",
  density: "comfortable",
};

export function accentFromColor(color: string): AccentId {
  return ACCENTS.find((accent) => accent.value === color)?.id ?? "teal";
}

export function appearanceFromSettings(
  settings: Pick<
    AppSettings,
    "theme_mode" | "theme_primary_color" | "interface_density"
  >,
): Appearance {
  return {
    mode: settings.theme_mode,
    accent: accentFromColor(settings.theme_primary_color),
    density: settings.interface_density,
  };
}

export function resolveTheme(
  mode: ThemeMode,
  systemPrefersDark: boolean,
): "light" | "dark" {
  if (mode === "system") return systemPrefersDark ? "dark" : "light";
  return mode;
}

/**
 * Applies the appearance to the document and keeps following macOS while the
 * mode is `system`. Returns the function that stops following.
 */
export function applyAppearance(appearance: Appearance): () => void {
  const root = document.documentElement;
  const query = window.matchMedia?.("(prefers-color-scheme: dark)");
  const apply = () => {
    root.dataset.theme = resolveTheme(appearance.mode, query?.matches ?? true);
    root.dataset.accent = appearance.accent;
    root.dataset.density = appearance.density;
  };
  apply();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appearance));
  } catch {
    // Without storage the window only opens in the default theme for a moment.
  }
  if (appearance.mode !== "system" || !query) return () => {};
  query.addEventListener("change", apply);
  return () => query.removeEventListener("change", apply);
}

/** The last appearance, so the first paint does not flash another theme. */
export function rememberedAppearance(): Appearance {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (stored && typeof stored === "object") {
      return {
        mode: ["light", "dark", "system"].includes(stored.mode)
          ? stored.mode
          : DEFAULT_APPEARANCE.mode,
        accent: ACCENTS.some((accent) => accent.id === stored.accent)
          ? stored.accent
          : DEFAULT_APPEARANCE.accent,
        density: stored.density === "compact" ? "compact" : "comfortable",
      };
    }
  } catch {
    // Fall through to the default.
  }
  return DEFAULT_APPEARANCE;
}
