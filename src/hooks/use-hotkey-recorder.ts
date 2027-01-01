import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import {
  dictationShortcutFromKeyboardEvent,
  formatDictationShortcut,
} from "@/lib/dictation-shortcut";
import { setModeShortcut } from "@/lib/output-modes";
import type { AppSettings } from "@/lib/types";

export type HotkeyField =
  | "dictation_shortcut"
  | "dictation_toggle_shortcut"
  | "enhance_prompt_shortcut"
  | "mode_cycle_shortcut"
  /** The shortcut that selects the mode with this id. */
  | `mode_shortcut:${string}`;

const MODE_FIELD = "mode_shortcut:";

interface HotkeyActions {
  save: (patch: Partial<AppSettings>) => void | Promise<void>;
  suspend: () => void | Promise<void>;
  resume: () => void | Promise<void>;
  /** Modifiers held down now, read natively: the webview misses some of them. */
  pressedModifiers: () => Promise<string | null>;
  /** Saved mode shortcuts, which one mode's change is merged into. */
  modeShortcuts: AppSettings["mode_shortcuts"];
}

const NATIVE_POLL_MS = 30;

const message = (caught: unknown) =>
  caught instanceof Error ? caught.message : String(caught);

function isModifierOnly(shortcut: string): boolean {
  return (
    /^(?:left|right)(?:ctrl|alt|shift|cmd)$/.test(shortcut) ||
    shortcut
      .split("+")
      .every((part) => ["ctrl", "alt", "shift", "cmd"].includes(part))
  );
}

/** A global hotkey swallows its key, so plain typing keys need a modifier. */
function blocksTyping(shortcut: string): boolean {
  const parts = shortcut.split("+");
  return (
    !parts.some((part) => ["ctrl", "alt", "cmd"].includes(part)) &&
    !/^(?:f\d+|home|end|pageup|pagedown)$/.test(parts.at(-1)!)
  );
}

/**
 * Records one global hotkey at a time. The saved hotkeys stop listening while
 * recording and listen again after a save, cancel, failure, or unmount.
 */
export function useHotkeyRecorder(actions: HotkeyActions) {
  const [recording, setRecording] = useState<HotkeyField | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{
    field: HotkeyField;
    message: string;
  } | null>(null);
  const latest = useRef(actions);
  latest.current = actions;
  const mounted = useRef(true);
  const active = useRef<HotkeyField | null>(null);
  const working = useRef(false);
  const pending = useRef<string | null>(null);
  /** After a refused key, the modifiers still held must not save on release. */
  const ignoreHeld = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (!active.current) return;
      active.current = null;
      void (async () => latest.current.resume())().catch(() => {});
    };
  }, []);

  function setWorking(value: boolean) {
    working.current = value;
    setBusy(value);
  }

  function fail(field: HotkeyField, text: string) {
    setProblem((current) =>
      current?.field === field && current.message === text
        ? current
        : { field, message: text },
    );
  }

  function patchFor(field: HotkeyField, shortcut: string) {
    return field.startsWith(MODE_FIELD)
      ? setModeShortcut(
          { mode_shortcuts: latest.current.modeShortcuts },
          field.slice(MODE_FIELD.length),
          shortcut,
        )
      : { [field]: shortcut };
  }

  function hold(shortcut: string | null) {
    pending.current = shortcut;
    setHeld(shortcut);
  }

  async function start(field: HotkeyField) {
    if (active.current || working.current) return;
    setWorking(true);
    setProblem(null);
    hold(null);
    try {
      await latest.current.suspend();
    } catch (caught) {
      let text = message(caught);
      // A partly failed suspension may already have removed one hotkey.
      try {
        await latest.current.resume();
      } catch (resumeError) {
        text = `${text}; ${message(resumeError)}`;
      }
      fail(field, text);
      setWorking(false);
      return;
    }
    if (!mounted.current) {
      await (async () => latest.current.resume())().catch(() => {});
      return;
    }
    ignoreHeld.current = false;
    active.current = field;
    setRecording(field);
    setWorking(false);
  }

  async function finish(field: HotkeyField, patch?: Partial<AppSettings>) {
    active.current = null;
    setRecording(null);
    hold(null);
    setProblem(null);
    setWorking(true);
    try {
      if (patch) await latest.current.save(patch);
    } catch (caught) {
      fail(field, message(caught));
    }
    try {
      await latest.current.resume();
    } catch (caught) {
      fail(field, message(caught));
    }
    setWorking(false);
  }

  async function cancel() {
    if (active.current) await finish(active.current);
  }

  /** Saves a value without recording, such as clearing or resetting it. */
  async function set(field: HotkeyField, shortcut: string) {
    if (active.current || working.current) return;
    setWorking(true);
    setProblem(null);
    try {
      await latest.current.save(patchFor(field, shortcut));
    } catch (caught) {
      fail(field, message(caught));
    }
    setWorking(false);
  }

  function rememberModifiers(shortcut: string) {
    if (ignoreHeld.current) return;
    const size = (value: string) => value.split("+").length;
    if (!pending.current || size(shortcut) >= size(pending.current)) {
      hold(shortcut);
    }
  }

  async function releaseModifiers(field: HotkeyField, shortcut: string) {
    // Only the two dictation hotkeys can be modifiers alone.
    if (
      field !== "dictation_shortcut" &&
      field !== "dictation_toggle_shortcut"
    ) {
      hold(null);
      fail(field, t("Add a main key, such as Space."));
      return;
    }
    await finish(field, patchFor(field, shortcut));
  }

  useEffect(() => {
    if (!recording) return;
    let cancelled = false;
    let polling = false;
    let seen = false;
    const poll = async () => {
      if (polling) return;
      polling = true;
      try {
        const shortcut = await latest.current.pressedModifiers();
        if (cancelled || active.current !== recording) return;
        if (shortcut) {
          seen = true;
          rememberModifiers(shortcut);
          return;
        }
        ignoreHeld.current = false;
        if (seen && pending.current) {
          await releaseModifiers(recording, pending.current);
        }
        seen = false;
      } catch (caught) {
        if (!cancelled) fail(recording, message(caught));
      } finally {
        polling = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), NATIVE_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [recording]);

  function onKeyDown(event: KeyboardEvent) {
    const field = active.current;
    if (!field) return;
    const { code, key, ctrlKey, altKey, metaKey } = event;
    if (code === "Tab" && !ctrlKey && !altKey && !metaKey) {
      void cancel();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (code === "Escape" || key === "Escape") {
      void cancel();
      return;
    }
    if (event.repeat) return;
    const shortcut = dictationShortcutFromKeyboardEvent(event);
    if (!shortcut) {
      fail(field, t("That key cannot be used. Try another one."));
    } else if (isModifierOnly(shortcut)) {
      rememberModifiers(shortcut);
    } else if (blocksTyping(shortcut)) {
      hold(null);
      ignoreHeld.current = event.shiftKey;
      fail(
        field,
        t(
          "{shortcut} is needed for typing. Hold Control, Option, or Command as well.",
          { shortcut: formatDictationShortcut(shortcut) },
        ),
      );
    } else {
      void finish(field, patchFor(field, shortcut));
    }
  }

  function onKeyUp(event: KeyboardEvent) {
    const field = active.current;
    if (!field) return;
    event.preventDefault();
    event.stopPropagation();
    if (ignoreHeld.current) {
      ignoreHeld.current = event.shiftKey;
    } else if (pending.current) {
      void releaseModifiers(field, pending.current);
    }
  }

  return {
    recording,
    held,
    busy,
    problem,
    start,
    cancel,
    set,
    onKeyDown,
    onKeyUp,
  };
}

export type HotkeyRecorder = ReturnType<typeof useHotkeyRecorder>;
