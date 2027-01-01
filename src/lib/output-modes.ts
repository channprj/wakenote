import business from "../assets/modes/business.txt?raw";
import casual from "../assets/modes/casual.txt?raw";
import clean from "../assets/modes/clean.txt?raw";
import concise from "../assets/modes/concise.txt?raw";
import friend from "../assets/modes/friend.txt?raw";
import prompt from "../assets/modes/prompt.txt?raw";
import robot from "../assets/modes/robot.txt?raw";
import unslop from "../assets/modes/unslop.txt?raw";
import writing from "../assets/modes/writing.txt?raw";
import { type Shown, t, translate, verbatim } from "@/i18n";
import type { AppSettings, OutputMode } from "./types";

/** Types the words as they were said, without a language model. */
export const AS_SPOKEN_MODE = "standard";
export const PROMPT_MODE = "prompt";

/** In the default order. */
const BUILT_IN_MODES: readonly OutputMode[] = [
  [AS_SPOKEN_MODE, "As spoken", ""],
  ["clean", "Clean up", clean],
  ["business", "Business", business],
  ["casual", "Casual", casual],
  ["friend", "Friend", friend],
  [PROMPT_MODE, "Prompt", prompt],
  ["writing", "Writing", writing],
  ["concise", "Concise", concise],
  ["unslop", "Unslop", unslop],
  ["robot", "Robot", robot],
].map(([id, name, text]) => ({ id, name, prompt: text.trim() }));

type Definitions = Pick<
  AppSettings,
  "mode_prompts" | "custom_modes" | "mode_order"
>;

export function isBuiltInMode(id: string): boolean {
  return BUILT_IN_MODES.some((mode) => mode.id === id);
}

export function defaultModePrompt(id: string): string {
  return BUILT_IN_MODES.find((mode) => mode.id === id)?.prompt ?? "";
}

/**
 * The name to show: a built-in mode's in the language of the app, and one a
 * person made as it is. Without an id, the name tells which it is.
 */
export function modeName({ id, name }: { id?: string; name: string }): Shown {
  const builtIn = BUILT_IN_MODES.some((mode) =>
    id === undefined ? mode.name === name : mode.id === id,
  );
  return builtIn ? translate(name) : verbatim(name);
}

/** Every mode with the user's edits, in the order the user arranged. */
export function outputModes(settings: Definitions): OutputMode[] {
  const modes = [
    ...BUILT_IN_MODES.map((mode) => ({
      ...mode,
      prompt: settings.mode_prompts[mode.id] ?? mode.prompt,
    })),
    ...settings.custom_modes,
  ];
  // A mode the order does not name, such as a new one, comes last.
  const rank = ({ id }: OutputMode) => {
    const index = settings.mode_order.indexOf(id);
    return index < 0 ? settings.mode_order.length : index;
  };
  return modes.sort((left, right) => rank(left) - rank(right));
}

/** The mode with this id, or As spoken for one that no longer exists. */
export function findMode(settings: Definitions, id: string): OutputMode {
  return (
    outputModes(settings).find((mode) => mode.id === id) ?? BUILT_IN_MODES[0]
  );
}

/** The instructions that are sent: a blank built-in mode uses its default. */
export function effectivePrompt(mode: OutputMode): string {
  return mode.prompt.trim() || defaultModePrompt(mode.id);
}

export function resetModePrompt(
  settings: Definitions,
  id: string,
): Partial<AppSettings> {
  const { [id]: _, ...mode_prompts } = settings.mode_prompts;
  return { mode_prompts };
}

export function setModePrompt(
  settings: Definitions,
  id: string,
  text: string,
): Partial<AppSettings> {
  const next = text.trim();
  if (!isBuiltInMode(id)) {
    return {
      custom_modes: settings.custom_modes.map((mode) =>
        mode.id === id ? { ...mode, prompt: next } : mode,
      ),
    };
  }
  const standard = defaultModePrompt(id);
  // Only an edit is stored, so a better default reaches everyone else.
  if (!standard || !next || next === standard) {
    return resetModePrompt(settings, id);
  }
  return { mode_prompts: { ...settings.mode_prompts, [id]: next } };
}

export function addMode(
  settings: Definitions,
  name: string,
  text: string,
  id: string = crypto.randomUUID(),
): Partial<AppSettings> {
  return {
    custom_modes: [
      ...settings.custom_modes,
      { id, name: name.trim(), prompt: text.trim() },
    ],
  };
}

export function renameMode(
  settings: Definitions,
  id: string,
  name: string,
): Partial<AppSettings> {
  if (isBuiltInMode(id)) return {};
  return {
    custom_modes: settings.custom_modes.map((mode) =>
      mode.id === id ? { ...mode, name: name.trim() } : mode,
    ),
  };
}

/** Copies any mode that has instructions into a new custom mode. */
export function duplicateMode(
  settings: Definitions,
  id: string,
  copyId?: string,
): Partial<AppSettings> {
  if (id === AS_SPOKEN_MODE) return {};
  const mode = findMode(settings, id);
  const name = t("{name} copy", { name: modeName(mode) });
  return addMode(settings, name, effectivePrompt(mode), copyId);
}

export function deleteMode(
  settings: Definitions &
    Pick<
      AppSettings,
      "mode_shortcuts" | "dictation_mode" | "transcription_mode"
    >,
  id: string,
): Partial<AppSettings> {
  if (isBuiltInMode(id)) return {};
  const { [id]: _, ...mode_shortcuts } = settings.mode_shortcuts;
  return {
    custom_modes: settings.custom_modes.filter((mode) => mode.id !== id),
    mode_order: settings.mode_order.filter((other) => other !== id),
    mode_shortcuts,
    ...(settings.dictation_mode === id && { dictation_mode: AS_SPOKEN_MODE }),
    ...(settings.transcription_mode === id && {
      transcription_mode: AS_SPOKEN_MODE,
    }),
  };
}

export function moveMode(
  settings: Definitions,
  id: string,
  offset: -1 | 1,
): Partial<AppSettings> {
  const ids = outputModes(settings).map((mode) => mode.id);
  const from = ids.indexOf(id);
  const to = from + offset;
  if (from < 0 || to < 0 || to >= ids.length) return {};
  [ids[from], ids[to]] = [ids[to], ids[from]];
  return { mode_order: ids };
}

/** A blank shortcut clears it. */
export function setModeShortcut(
  settings: Pick<AppSettings, "mode_shortcuts">,
  id: string,
  shortcut: string,
): Partial<AppSettings> {
  const { [id]: _, ...rest } = settings.mode_shortcuts;
  return { mode_shortcuts: shortcut ? { ...rest, [id]: shortcut } : rest };
}

/** Keeps only what exists and differs from the default, as a save does. */
export function normalizeModes(settings: AppSettings): AppSettings {
  const ids = new Set(BUILT_IN_MODES.map((mode) => mode.id));
  const custom_modes = settings.custom_modes.flatMap((mode) => {
    const id = mode.id.trim();
    if (!id || ids.has(id)) return [];
    ids.add(id);
    return [
      {
        id,
        name: mode.name.trim() || "New mode",
        prompt: mode.prompt.trim(),
      },
    ];
  });
  const mode_prompts = Object.fromEntries(
    Object.entries(settings.mode_prompts)
      .map(([id, text]) => [id, text.trim()])
      .filter(([id, text]) => {
        const standard = defaultModePrompt(id);
        return standard && text && text !== standard;
      }),
  );
  const selected = (id: string) => (ids.has(id) ? id : AS_SPOKEN_MODE);
  return {
    ...settings,
    custom_modes,
    mode_prompts,
    mode_order: settings.mode_order.filter((id) => ids.has(id)),
    mode_shortcuts: Object.fromEntries(
      Object.entries(settings.mode_shortcuts).filter(
        ([id, shortcut]) => ids.has(id) && shortcut.trim(),
      ),
    ),
    dictation_mode: selected(settings.dictation_mode),
    transcription_mode: selected(settings.transcription_mode),
  };
}
