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
  ])("answers %j with %j first", (text, label) => {
    expect(found(text)[0]).toBe(label);
  });

  it.each(["english", "영어"])("finds every language setting by %j", (text) => {
    expect(found(text).sort()).toEqual([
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
    ["language", "Transcription language"],
    ["언어", "Transcription language"],
    ["save", "Save folder"],
    ["storage", "Save folder"],
    ["background", "Bubble background"],
    ["배경", "Bubble background"],
    ["sound", "Start sound"],
    ["volume", "Primary input volume"],
    ["noise", "Threshold"],
    ["translate", "Translate transcripts"],
    ["audio", "Audio format"],
    ["server", "OpenAI-compatible speech server"],
    ["limit", "Fallback model"],
    ["rounds", "Maximum report passes"],
  ])("still answers %j with %j first", (text, label) => {
    expect(found(text)[0]).toBe(label);
  });

  it.each(["Hold-to-dictate shortcut", "Toggle dictation shortcut"])(
    "finds %j by hotkey",
    (label) => {
      expect(found("hotkey")).toContain(label);
    },
  );
});
