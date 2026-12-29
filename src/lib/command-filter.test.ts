import { describe, expect, it } from "vitest";
import { commandFilter } from "./command-filter";

describe("commandFilter", () => {
  it("does not match letters scattered over a name", () => {
    expect(commandFilter("Audio format › Storage", "summarize")).toBe(0);
    expect(commandFilter("Dynamic range", "mic")).toBe(0);
  });

  it("ranks a name before its keywords, and its start first", () => {
    const start = commandFilter("Microphone", "mic");
    const inside = commandFilter("Primary microphone", "mic");
    const keyword = commandFilter("Threshold", "mic", ["microphone"]);
    expect(start).toBeGreaterThan(inside);
    expect(inside).toBeGreaterThan(keyword);
    expect(keyword).toBeGreaterThan(0);
  });

  it("needs every word, wherever each one is", () => {
    const keywords = ["summary", "요약"];
    expect(commandFilter("New report", "report summary", keywords)).toBe(0.4);
    expect(commandFilter("New report", "report audio", keywords)).toBe(0);
  });

  it("finds part of a Korean compound", () => {
    expect(commandFilter("Record meeting", "녹음", ["회의녹음"])).toBe(0.4);
  });
});
