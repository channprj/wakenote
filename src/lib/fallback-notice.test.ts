import { describe, expect, it } from "vitest";
import { fallbackNoticeDue } from "./fallback-notice";

describe("fallbackNoticeDue", () => {
  it("is due at first, then once an hour", () => {
    const hour = 60 * 60 * 1_000;
    expect(fallbackNoticeDue(undefined, 0)).toBe(true);
    expect(fallbackNoticeDue(0, hour - 1)).toBe(false);
    expect(fallbackNoticeDue(0, hour)).toBe(true);
  });
});
