// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  accentFromColor,
  applyAppearance,
  rememberedAppearance,
  resolveTheme,
} from "./appearance";

beforeEach(() => {
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  });
});

afterEach(() => vi.unstubAllGlobals());

function stubSystemTheme(initial: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    matches: initial,
    addEventListener: (_: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) =>
      listeners.delete(listener),
  };
  vi.stubGlobal("matchMedia", () => query);
  return {
    listeners,
    change(dark: boolean) {
      query.matches = dark;
      listeners.forEach((listener) => listener());
    },
  };
}

describe("appearance", () => {
  it("follows macOS only while the mode is system and stops cleanly", () => {
    const system = stubSystemTheme(false);
    const stop = applyAppearance({ mode: "system", accent: "blue" });
    expect(document.documentElement.dataset).toMatchObject({
      theme: "light",
      accent: "blue",
    });
    system.change(true);
    expect(document.documentElement.dataset.theme).toBe("dark");
    stop();
    expect(system.listeners.size).toBe(0);

    applyAppearance({ mode: "light", accent: "teal" });
    expect(system.listeners.size).toBe(0);
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("remembers the last appearance for the first paint and rejects bad data", () => {
    stubSystemTheme(true);
    applyAppearance({ mode: "light", accent: "violet" });
    expect(rememberedAppearance()).toEqual({ mode: "light", accent: "violet" });
    localStorage.setItem("wakenote.appearance", '{"mode":"sepia","accent":3}');
    expect(rememberedAppearance()).toEqual({ mode: "dark", accent: "teal" });
    localStorage.setItem("wakenote.appearance", "{broken");
    expect(rememberedAppearance()).toEqual({ mode: "dark", accent: "teal" });
  });

  it("reads unknown stored colors as the default accent", () => {
    expect(accentFromColor("#000")).toBe("teal");
    expect(accentFromColor("pink")).toBe("pink");
    expect(accentFromColor("#ff0000")).toBe("teal");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
});
