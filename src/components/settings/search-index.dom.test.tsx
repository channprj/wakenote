// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import { SETTINGS_SECTIONS } from "@/lib/navigation";
import { SETTINGS_SEARCH, searchSettings } from "./search";
import { SettingsSectionContent } from "./SettingsPage";
import { settingId } from "./setting-id";
import type { SettingsActions } from "./types";

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as typeof ResizeObserver;
});
afterEach(cleanup);

const actions = new Proxy({} as SettingsActions, {
  get: () => vi.fn().mockResolvedValue(null),
});

const found = (text: string) => searchSettings(text).map(({ label }) => label);

describe("settings search index", () => {
  it.each(SETTINGS_SECTIONS.map(({ id }) => id))(
    "finds every row on the %s page",
    (section) => {
      const { container } = render(
        <SettingsSectionContent
          section={section}
          snapshot={mockSnapshot()}
          actions={actions}
        />,
      );
      const indexed = new Set(
        SETTINGS_SEARCH.filter((entry) => entry.section === section).map(
          ({ label }) => settingId(label),
        ),
      );
      const missing = [...container.querySelectorAll("[data-setting]")]
        .map((row) => row.getAttribute("data-setting")!)
        .filter((id) => !indexed.has(id));

      expect(missing).toEqual([]);
    },
  );

  it.each(SETTINGS_SECTIONS.map(({ id }) => id))(
    "leads every entry of the %s page to a row",
    (section) => {
      const { container } = render(
        <SettingsSectionContent
          section={section}
          snapshot={mockSnapshot()}
          actions={actions}
        />,
      );
      const has = (label: string | undefined) =>
        label !== undefined &&
        container.querySelector(`[data-setting="${settingId(label)}"]`);
      const lost = SETTINGS_SEARCH.filter(
        (entry) =>
          entry.section === section &&
          !has(entry.label) &&
          !has(entry.fallback),
      ).map(({ label }) => label);

      expect(lost).toEqual([]);
    },
  );

  it("uses each label once per page, so a jump reaches the right row", () => {
    const ids = SETTINGS_SEARCH.map(
      ({ section, label }) => `${section}/${settingId(label)}`,
    );
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  });

  it.each([
    ["mute", "Cue volume"],
    ["음소거", "Cue volume"],
    ["silent", "Cue volume"],
    ["beep", "Start sound"],
    ["price", "Cloud usage"],
    ["usage", "Cloud usage"],
    ["spending", "Cloud usage"],
    ["cost", "Cloud usage"],
    ["cost limit", "Cloud usage"],
    ["비용 한도", "Cloud usage"],
    ["bill", "Cloud usage"],
    ["비용", "Cloud usage"],
    ["요금", "Cloud usage"],
    ["사용량", "Cloud usage"],
    ["background noise", "Hide low-confidence transcripts"],
    ["own server", "OpenAI-compatible speech server"],
    ["내 서버", "OpenAI-compatible speech server"],
    ["disk space", "Audio format"],
    ["디스크 공간", "Audio format"],
    ["old audio", "Don't keep audio files"],
    ["larger", "Text size"],
    ["글자 크기", "Text size"],
    ["compact", "Density"],
    ["컴팩트", "Density"],
    ["크게", "Subtitle font size"],
    ["type in english", "Dictation translation language"],
    ["meeting", "Meeting model"],
    ["recent dictations", "Recent dictations"],
    ["dictation history", "Recent dictations"],
    ["받아쓰기 기록", "Recent dictations"],
    ["spelling", "Add Dictionary entry"],
    ["correct", "Add Dictionary entry"],
    ["typo", "Add Dictionary entry"],
    ["오타", "Add Dictionary entry"],
    ["맞춤법", "Add Dictionary entry"],
    ["단어", "Add Dictionary entry"],
    ["glossary", "Add Dictionary entry"],
    ["폰트", "Text size"],
    ["autostart", "Launch at login"],
    ["마이크", "Primary microphone"],
    ["마이크 권한", "Permissions"],
    ["airpods", "Primary microphone"],
    ["민감도", "Threshold"],
    ["first word cut off", "Keep before the start"],
    ["silence duration", "End after silence of"],
    ["auto capture", "Capture system audio"],
    ["위스퍼", "Transcription model"],
    ["환각", "Hide low-confidence transcripts"],
    ["출력 모드", "Output mode"],
    ["존댓말", "Output mode"],
    ["통역", "Translate dictation"],
    ["핸즈프리", "Toggle dictation shortcut"],
    ["알림음", "Cue volume"],
    ["floating window", "Bubble position"],
    ["captions", "Show subtitles"],
    ["icloud", "Save folder"],
    ["슬랙", "Enable webhook"],
    ["speaker labels", "Meeting model"],
    ["speakers", "Meeting model"],
    ["자막 초기화", "Reset subtitle style"],
    ["받아쓰기 언어", "Dictation language"],
    ["붙여넣기", "Copy result to clipboard"],
    ["띄어쓰기", "Remove trailing space"],
    ["다크모드", "Theme"],
    ["강조색", "Accent color"],
    ["글자크기", "Text size"],
    // Named by the start of another setting, too.
    ["microphone", "Primary microphone"],
    ["model", "Transcription model"],
    ["menu bar", "Show menu bar icon"],
    ["sounds", "Start sound"],
    ["reports", "Detailed report provider"],
    // Words that only say what to do with a setting.
    ["change microphone", "Primary microphone"],
    ["모델 변경", "Transcription model"],
    ["turn on captions", "Show subtitles"],
  ])("answers %j with %j first", (text, label) => {
    expect(found(text)[0]).toBe(label);
  });

  it.each(["english", "영어"])("finds every language setting by %j", (text) => {
    expect(found(text).sort()).toEqual([
      "App language",
      "Dictation language",
      "Dictation translation language",
      "Subtitles translation language",
      "Transcription language",
      "Transcripts translation language",
    ]);
  });

  // Words added for one setting must not push an obvious one down.
  it.each([
    ["모델", "Transcription model"],
    ["language", "App language"],
    ["언어", "App language"],
    ["save", "Save folder"],
    ["background", "Bubble background"],
    ["배경", "Bubble background"],
    ["sound", "Start sound"],
    ["volume", "Primary input volume"],
    ["noise", "Threshold"],
    ["translate", "Translate transcripts"],
    ["server", "OpenAI-compatible speech server"],
    ["limit", "Fallback model"],
    ["rounds", "Maximum report passes"],
  ])("still answers %j with %j first", (text, label) => {
    expect(found(text)[0]).toBe(label);
  });

  it.each([
    ["general", "General", "general"],
    ["일반", "General", "general"],
    ["audio", "Audio", "audio"],
    ["storage", "Storage", "storage"],
    ["integrations", "Integrations", "integrations"],
    ["받아쓰기", "Dictation", "dictation"],
    ["dictionary", "Dictionary", "dictionary"],
  ])("answers %j with the section first", (text, label, section) => {
    expect(searchSettings(text)[0]).toMatchObject({ label, section });
  });

  it.each(["변경", "turn on", "change zzqq"])(
    "finds nothing for %j, which names no setting",
    (text) => {
      expect(found(text)).toEqual([]);
    },
  );

  it.each(["Hold-to-dictate shortcut", "Toggle dictation shortcut"])(
    "finds %j by hotkey",
    (label) => {
      expect(found("hotkey")).toContain(label);
    },
  );
});
