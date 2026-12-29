// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { isComposingKey } from "./composition";

const press = (key: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent("keydown", { key, ...init });

afterEach(() => void vi.useRealTimers());

describe("isComposingKey", () => {
  it("knows the keys that browsers mark", () => {
    expect(isComposingKey(press("Escape", { isComposing: true }))).toBe(true);
    expect(isComposingKey(press("Enter", { keyCode: 229 }))).toBe(true);
    expect(isComposingKey(press("Escape", { keyCode: 27 }))).toBe(false);
  });

  it("takes an Escape right after the word ended as the key that ended it", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    window.dispatchEvent(new CompositionEvent("compositionend"));
    expect(isComposingKey(press("Escape", { keyCode: 27 }))).toBe(true);
    // Enter ends a Korean word and acts at once, as in other Mac apps.
    expect(isComposingKey(press("Enter", { keyCode: 13 }))).toBe(false);
    vi.advanceTimersByTime(150);
    expect(isComposingKey(press("Escape", { keyCode: 27 }))).toBe(false);
  });
});
