import { describe, expect, it } from "vitest";
import { commandFilter } from "./command-filter";

describe("commandFilter", () => {
  it("does not match letters scattered over a name", () => {
    expect(commandFilter("Audio format › Storage", "summarize")).toBe(0);
    expect(commandFilter("Dynamic range", "mic")).toBe(0);
  });

  it("ranks the whole name first, then a word of it, then its keywords", () => {
    const whole = commandFilter("Model", "model");
    const start = commandFilter("Model folder", "model");
    const inside = commandFilter("Transcription model", "model");
    const keyword = commandFilter("Threshold", "mic", ["microphone"]);
    expect(whole).toBeGreaterThan(start);
    expect(start).toBe(inside);
    expect(inside).toBeGreaterThan(keyword);
    expect(keyword).toBeGreaterThan(0);
  });

  it("needs every word, wherever each one is", () => {
    const keywords = ["summary", "요약"];
    expect(commandFilter("New report", "report summary", keywords)).toBe(0.4);
    expect(commandFilter("New report", "report audio", keywords)).toBe(0);
  });

  it("finds the singular of a long word, but not a longer word", () => {
    expect(commandFilter("Start sound", "sounds")).toBe(0.8);
    expect(commandFilter("Show subtitles", "captions", ["caption"])).toBe(0.4);
    expect(commandFilter("Subtitle corner radius", "rounds", ["rounded"])).toBe(
      0,
    );
    expect(commandFilter("Show menu bar icon", "bars")).toBe(0);
  });

  it("finds part of a Korean compound", () => {
    expect(commandFilter("Record meeting", "녹음", ["회의녹음"])).toBe(0.4);
  });
});
