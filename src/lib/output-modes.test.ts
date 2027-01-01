import { describe, expect, it, vi } from "vitest";
import { setLanguage } from "@/i18n";
import { defaultSettings } from "./app-state";
import {
  addMode,
  defaultModePrompt,
  deleteMode,
  duplicateMode,
  effectivePrompt,
  findMode,
  modeName,
  moveMode,
  normalizeModes,
  outputModes,
  renameMode,
  resetModePrompt,
  setModePrompt,
  setModeShortcut,
} from "./output-modes";
import type { AppSettings } from "./types";

const BUILT_IN_IDS = [
  "standard",
  "clean",
  "business",
  "casual",
  "friend",
  "prompt",
  "writing",
  "concise",
  "unslop",
  "robot",
];

const settings = (patch: Partial<AppSettings> = {}): AppSettings => ({
  ...defaultSettings(),
  ...patch,
});
const apply = (current: AppSettings, patch: Partial<AppSettings>) => ({
  ...current,
  ...patch,
});
const ids = (current: AppSettings) => outputModes(current).map(({ id }) => id);

describe("output modes", () => {
  it("lists the built-ins in their default order, each with instructions", () => {
    const current = settings();
    expect(ids(current)).toEqual(BUILT_IN_IDS);
    expect(current.dictation_mode).toBe("standard");
    expect(current.transcription_mode).toBe("standard");
    for (const mode of outputModes(current)) {
      expect(effectivePrompt(mode) === "").toBe(mode.id === "standard");
    }
    expect(findMode(current, "deleted").name).toBe("As spoken");
  });

  it("stores only an edit of a built-in mode, and resets it", () => {
    let current = settings();
    current = apply(current, setModePrompt(current, "business", " short "));
    expect(current.mode_prompts).toEqual({ business: "short" });
    expect(findMode(current, "business").prompt).toBe("short");

    for (const unchanged of ["  ", defaultModePrompt("business")]) {
      expect(setModePrompt(current, "business", unchanged)).toEqual({
        mode_prompts: {},
      });
    }
    expect(resetModePrompt(current, "business")).toEqual({ mode_prompts: {} });
    // As spoken has no instructions to edit.
    expect(setModePrompt(current, "standard", "x").mode_prompts).toEqual({
      business: "short",
    });
  });

  it("adds, edits, renames and duplicates custom modes", () => {
    let current = settings({ mode_prompts: { friend: "mine" } });
    current = apply(current, addMode(current, " Haiku ", " rhyme ", "a"));
    expect(current.custom_modes).toEqual([
      { id: "a", name: "Haiku", prompt: "rhyme" },
    ]);
    current = apply(current, renameMode(current, "a", "Verse"));
    current = apply(current, setModePrompt(current, "a", "count syllables"));
    expect(findMode(current, "a")).toEqual({
      id: "a",
      name: "Verse",
      prompt: "count syllables",
    });
    expect(renameMode(current, "friend", "Buddy")).toEqual({});

    current = apply(current, duplicateMode(current, "friend", "b"));
    expect(findMode(current, "b")).toEqual({
      id: "b",
      name: "Friend copy",
      prompt: "mine",
    });
    expect(duplicateMode(current, "standard")).toEqual({});
    expect(ids(current)).toEqual([...BUILT_IN_IDS, "a", "b"]);
    expect(addMode(current, "x", "y").custom_modes!.at(-1)!.id).toMatch(/-/);
  });

  it("deletes a custom mode with its place, shortcut and selection", () => {
    const current = settings({
      custom_modes: [{ id: "a", name: "A", prompt: "x" }],
      mode_order: ["a", "clean"],
      mode_shortcuts: { a: "ctrl+alt+a", clean: "ctrl+alt+c" },
      dictation_mode: "a",
      transcription_mode: "clean",
    });
    expect(deleteMode(current, "a")).toEqual({
      custom_modes: [],
      mode_order: ["clean"],
      mode_shortcuts: { clean: "ctrl+alt+c" },
      dictation_mode: "standard",
    });
    expect(deleteMode(current, "writing")).toEqual({});
  });

  it("keeps the arranged order and puts unnamed modes last", () => {
    let current = settings({
      custom_modes: [{ id: "a", name: "A", prompt: "x" }],
      mode_order: ["a", "friend", "deleted", "standard"],
    });
    expect(ids(current).slice(0, 5)).toEqual([
      "a",
      "friend",
      "standard",
      "clean",
      "business",
    ]);
    current = apply(current, moveMode(current, "friend", -1));
    expect(ids(current).slice(0, 3)).toEqual(["friend", "a", "standard"]);
    current = apply(current, moveMode(current, "friend", 1));
    expect(ids(current).slice(0, 2)).toEqual(["a", "friend"]);
    expect(moveMode(current, "a", -1)).toEqual({});
    expect(moveMode(current, "robot", 1)).toEqual({});
    current = apply(current, addMode(current, "B", "y", "b"));
    expect(ids(current).at(-1)).toBe("b");
  });

  it("sets and clears a mode shortcut", () => {
    const current = settings({ mode_shortcuts: { clean: "ctrl+alt+c" } });
    expect(setModeShortcut(current, "standard", "f5")).toEqual({
      mode_shortcuts: { clean: "ctrl+alt+c", standard: "f5" },
    });
    expect(setModeShortcut(current, "clean", "")).toEqual({
      mode_shortcuts: {},
    });
  });

  it("drops what a save drops", () => {
    const saved = normalizeModes(
      settings({
        custom_modes: [
          { id: "a", name: " ", prompt: "" },
          { id: "clean", name: "Impostor", prompt: "x" },
        ],
        mode_prompts: {
          business: defaultModePrompt("business"),
          friend: " ",
          gone: "x",
          robot: "beep",
        },
        mode_order: ["gone", "a"],
        mode_shortcuts: { gone: "f5", a: "", clean: "f6" },
        dictation_mode: "gone",
        transcription_mode: "a",
      }),
    );
    expect(saved).toMatchObject({
      custom_modes: [{ id: "a", name: "New mode", prompt: "" }],
      mode_prompts: { robot: "beep" },
      mode_order: ["a"],
      mode_shortcuts: { clean: "f6" },
      dictation_mode: "standard",
      transcription_mode: "a",
    });
  });
});

it("shows built-in modes in Korean and the names people made as they are", () => {
  vi.stubGlobal("document", { documentElement: {} });
  setLanguage("ko");
  expect(modeName({ id: "clean", name: "Clean up" })).toBe("다듬기");
  expect(modeName({ name: "Business" })).toBe("비즈니스");
  expect(modeName({ id: "mine", name: "Business" })).toBe("Business");
  expect(duplicateMode(settings(), "clean").custom_modes![0].name).toBe(
    "다듬기 복사본",
  );
  setLanguage("en");
  vi.unstubAllGlobals();
});
