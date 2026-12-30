import type { TourLanguage } from "./tour-copy";

const LANGUAGE_KEY = "wakenote.tour-language";
const STEP_KEY = "wakenote.tour-step";

// Without storage the tour starts over, and works all the same.
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // See above.
  }
}

/** The language chosen last, or else the one of the Mac. */
export function initialTourLanguage(): TourLanguage {
  const stored = read(LANGUAGE_KEY);
  if (stored === "en" || stored === "ko") return stored;
  return navigator.language.toLowerCase().startsWith("ko") ? "ko" : "en";
}

export function rememberTourLanguage(language: TourLanguage) {
  write(LANGUAGE_KEY, language);
}

/**
 * Where a tour that nobody ended goes on. macOS restarts the app once Screen
 * Recording is allowed, which the last step asks for.
 */
export function unfinishedTourStep(): string | null {
  return read(STEP_KEY);
}

/** Null once the tour has ended. */
export function rememberTourStep(step: string | null) {
  write(STEP_KEY, step);
}
