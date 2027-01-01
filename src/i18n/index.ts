import {
  createElement,
  Fragment,
  type ReactElement,
  type ReactNode,
  useSyncExternalStore,
} from "react";
import type { AppLanguage } from "@/lib/types";
import { ko } from "./ko";

/**
 * The language of menus and messages. English is written where it is shown, as
 * `t("Theme")`, and is the key of the Korean text in `ko/`. A text that is not
 * there does not compile.
 */
export type Language = "en" | "ko";

/**
 * English text that has a Korean one. Where one English word needs two Korean
 * ones, a note after `|` tells the keys apart: "Recording|now". It is not shown.
 */
export type Text = keyof typeof ko;

/** Text ready to be shown: translated, or a name that no language changes. */
export type Shown = string & { readonly __shown: true };

type Names<T extends string> = T extends `${string}{${infer Name}}${infer Rest}`
  ? Name | Names<Rest>
  : never;
type Values = Record<string, string | number>;

const STORAGE_KEY = "wakenote.language";
const KOREAN = new Map<string, string>(Object.entries(ko));
const PLACEHOLDER = /\{(\w+)\}/;

export function resolveLanguage(choice: AppLanguage): Language {
  if (choice !== "system") return choice;
  return navigator.language.toLowerCase().startsWith("ko") ? "ko" : "en";
}

/** The last language, so the first paint does not flash another one. */
export function rememberedLanguage(): Language {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "ko") return stored;
  } catch {
    // Fall through to the language of the Mac.
  }
  return resolveLanguage("system");
}

let language = rememberedLanguage();
const listeners = new Set<() => void>();

export function setLanguage(next: Language) {
  document.documentElement.lang = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Without storage the window only opens in the other language for a moment.
  }
  if (next === language) return;
  language = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const currentLanguage = () => language;

/**
 * Draws the component again when the language changes. Everything below `App`
 * follows `App`; only what is wrapped in `memo`, or keeps translated text in
 * `useMemo`, has to ask.
 */
export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, currentLanguage, currentLanguage);
}

function lookUp(text: string): string {
  const korean = KOREAN.get(text);
  if (korean === undefined) return text;
  return language === "ko" ? korean : text.split("|")[0];
}

/** `t` for text that only the running app knows. Unknown text stays as it is. */
export function translate(text: string, values: Values = {}): Shown {
  return lookUp(text).replace(/\{(\w+)\}/g, (placeholder, name) =>
    Object.hasOwn(values, name) ? String(values[name]) : placeholder,
  ) as Shown;
}

export function t<T extends Text>(
  text: T,
  ...values: [Names<T>] extends [never]
    ? []
    : [values: Record<Names<T>, string | number>]
): Shown {
  return translate(text, values[0]);
}

/** `t` for a text with elements in it, such as a key or a link. */
export function tx<T extends Text>(
  text: T,
  values: Record<Names<T>, ReactNode>,
): ReactElement {
  const parts = lookUp(text)
    .split(PLACEHOLDER)
    .map((part, index) =>
      // Every second part is the name of a placeholder.
      index % 2 ? (values as Record<string, ReactNode>)[part] : part,
    );
  return createElement(Fragment, null, ...parts);
}

/** A name that is the same in every language, such as one the user gave. */
export const verbatim = (name: string) => name as Shown;

/** Content of a component that translates its own texts. */
export function show(content: ReactNode): ReactNode {
  return typeof content === "string" ? translate(content) : content;
}

export const locale = () => (language === "ko" ? "ko-KR" : "en-US");

const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** Keeps the formatters, which are slow to make and used once per row. */
export function formatDate(
  date: Date | number,
  options: Intl.DateTimeFormatOptions,
): Shown {
  const key = language + JSON.stringify(options);
  let format = dateFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale(), options);
    dateFormats.set(key, format);
  }
  return format.format(date) as Shown;
}
