// @vitest-environment jsdom

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@/i18n";
import { formatDuration } from "./meeting-progress";
import { shownSpeakerName, transcriptText } from "./meeting-transcript";

beforeAll(() => setLanguage("ko"));
afterAll(() => setLanguage("en"));

describe("a meeting in Korean", () => {
  it("translates a made-up speaker name and keeps a given one", () => {
    expect(shownSpeakerName("speaker_1", "Speaker 1")).toBe("화자 1");
    expect(shownSpeakerName("A", "Speaker B")).toBe("Speaker B");

    const block = {
      key: "0",
      speaker: "A",
      name: "Speaker A",
      part: 1,
      lettersRestart: false,
      lines: [{ index: 0, startMs: 0, text: "안녕하세요." }],
    };
    expect(transcriptText([block])).toBe("화자 A: 안녕하세요.");
  });

  it("puts hours before minutes in a length", () => {
    expect(formatDuration(68 * 60_000)).toBe("1시간 8분");
  });
});
