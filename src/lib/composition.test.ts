// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { isComposingKey } from "./composition";

const press = (key: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent("keydown", { key, ...init });

describe("isComposingKey", () => {
  it("knows the keys that browsers mark", () => {
    expect(isComposingKey(press("Escape", { isComposing: true }))).toBe(true);
    expect(isComposingKey(press("Enter", { keyCode: 229 }))).toBe(true);
    expect(isComposingKey(press("Escape", { keyCode: 27 }))).toBe(false);
  });

  it("knows the Escape that ended a word, which WebKit reports after it", async () => {
    const escape = press("Escape", { keyCode: 27 });
    // Enter ends a Korean word and acts at once, as in other Mac apps.
    const enter = press("Enter", { keyCode: 13 });
    window.dispatchEvent(new CompositionEvent("compositionend"));
    expect(isComposingKey(escape)).toBe(true);
    expect(isComposingKey(enter)).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 2));
    expect(isComposingKey(press("Escape", { keyCode: 27 }))).toBe(false);
  });
});
