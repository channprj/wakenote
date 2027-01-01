// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { createElement, memo } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  currentLanguage,
  formatDate,
  rememberedLanguage,
  resolveLanguage,
  setLanguage,
  t,
  translate,
  tx,
  useLanguage,
} from ".";

beforeEach(() => {
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  act(() => setLanguage("en"));
});

const macIn = (language: string) =>
  vi.spyOn(navigator, "language", "get").mockReturnValue(language);

describe("the language of the app", () => {
  it("is the chosen one, or else the one of the Mac", () => {
    macIn("ko-KR");
    expect(resolveLanguage("system")).toBe("ko");
    expect(resolveLanguage("en")).toBe("en");
    macIn("ja-JP");
    expect(resolveLanguage("system")).toBe("en");
    expect(resolveLanguage("ko")).toBe("ko");
  });

  it("is there again for the first paint of the next start", () => {
    macIn("en-US");
    expect(rememberedLanguage()).toBe("en");
    setLanguage("ko");
    expect(rememberedLanguage()).toBe("ko");
    expect(document.documentElement.lang).toBe("ko");
  });

  it("changes what is already on screen", () => {
    const Title = memo(function Title() {
      useLanguage();
      return t("Settings");
    });
    const { container } = render(createElement(Title));
    expect(container.textContent).toBe("Settings");
    act(() => setLanguage("ko"));
    expect(container.textContent).toBe("설정");
  });
});

describe("translation", () => {
  it("fills in the values", () => {
    expect(t("Save {label}", { label: "$& {label}" })).toBe("Save $& {label}");
    setLanguage("ko");
    expect(t("Save {label}", { label: "요약" })).toBe("요약 저장");
  });

  it("does not show what tells two meanings apart", () => {
    expect(t("Recording|now")).toBe("Recording");
    setLanguage("ko");
    expect(t("Recording|now")).toBe("녹음 중");
    expect(t("Recording")).toBe("녹음");
  });

  it("leaves text alone that it does not know", () => {
    setLanguage("ko");
    for (const text of ["Desk | Mic", "constructor", "{braces}", ""]) {
      expect(translate(text)).toBe(text);
    }
  });

  it("puts elements where the language wants them", () => {
    const key = createElement("kbd", null, "⌘K");
    const { container, rerender } = render(tx("Save {label}", { label: key }));
    expect(container.innerHTML).toBe("Save <kbd>⌘K</kbd>");
    setLanguage("ko");
    rerender(tx("Save {label}", { label: key }));
    expect(container.innerHTML).toBe("<kbd>⌘K</kbd> 저장");
  });

  it("writes dates the way the language does", () => {
    const day = new Date("2026-12-30T12:00:00");
    const options = { month: "short", day: "numeric" } as const;
    expect(formatDate(day, options)).toBe("Dec 30");
    setLanguage("ko");
    expect(currentLanguage()).toBe("ko");
    expect(formatDate(day, options)).toBe("12월 30일");
  });
});

describe("the Korean texts", () => {
  const files = Object.entries(
    import.meta.glob<Record<string, Record<string, string>>>("./ko/*.ts", {
      eager: true,
    }),
  ).filter(([path]) => !path.endsWith("/index.ts"));
  const entries = files.flatMap(([path, module]) =>
    Object.values(module).flatMap((texts) =>
      Object.entries(texts).map(([english, korean]) => ({
        path,
        english,
        korean,
      })),
    ),
  );
  const names = (text: string) =>
    [...new Set(text.match(/\{\w+\}/g) ?? [])].sort().join();

  it("have the values of the English ones", () => {
    expect(
      entries.filter(({ english, korean }) => names(english) !== names(korean)),
    ).toEqual([]);
  });

  it("are written once", () => {
    const seen = new Map<string, string>();
    const twice = entries.filter(({ english, path }) => {
      const first = seen.get(english);
      seen.set(english, path);
      return first !== undefined;
    });
    expect(twice).toEqual([]);
  });

  it("have no particle right after a value, whose last sound is not known", () => {
    const particle =
      /\}["'”’)]?(?:은|는|이|가|을|를|와|과|로|으로|아|야)(?![가-힣])/;
    expect(entries.filter(({ korean }) => particle.test(korean))).toEqual([]);
  });
});
