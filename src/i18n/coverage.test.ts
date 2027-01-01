// @ts-ignore Vitest runs this check in Node; app tsconfig omits Node types.
import { readFileSync } from "node:fs";
import ts from "typescript";
import { expect, it } from "vitest";

/** Names that are the same in every language. */
const NAMES =
  /\b(?:WakeNote|macOS|Mac|dB(?:FS)?|API|URL|HTTP|JSON|MB|GB|USD)\b/g;
/** Examples of what to type, a path, and the name of a language in itself. */
const AS_THEY_ARE = new Set([
  "wake note, wake-note",
  "Slack huddle, Discord",
  "https://example.com/transcripts",
  "/logs/",
  "English",
]);
const READ_ALOUD_OR_SHOWN =
  /^(?:aria-label|aria-description|aria-valuetext|aria-roledescription|placeholder|alt)$/;

const files = Object.keys(
  import.meta.glob(["../**/*.{ts,tsx}", "!../**/*.test.*", "!./ko/*"]),
);

const hasWords = (text: string) => /[A-Za-z]{2}/.test(text.replace(NAMES, ""));

/** The texts an expression can become without a call, such as `a ? "x" : "y"`. */
function texts(node: ts.Node): string[] {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isTemplateExpression(node)) {
    return [
      [node.head, ...node.templateSpans.map((span) => span.literal)]
        .map((part) => part.text)
        .join(" "),
    ];
  }
  if (ts.isConditionalExpression(node)) {
    return [...texts(node.whenTrue), ...texts(node.whenFalse)];
  }
  if (ts.isBinaryExpression(node)) return texts(node.right);
  if (ts.isParenthesizedExpression(node) || ts.isJsxExpression(node)) {
    return node.expression ? texts(node.expression) : [];
  }
  return [];
}

function untranslated(path: string, source: string): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const check = (node: ts.Node, shown: string[]) => {
    const { line } = file.getLineAndCharacterOfPosition(node.getStart());
    for (const text of shown.map((part) => part.trim())) {
      if (hasWords(text) && !AS_THEY_ARE.has(text)) {
        found.push(`${path}:${line + 1} ${text}`);
      }
    }
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) check(node, [node.text]);
    if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) {
      check(node, texts(node));
    }
    if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText();
      const element = node.parent.parent.tagName.getText();
      // Components with a `title` of their own take checked text.
      if (
        READ_ALOUD_OR_SHOWN.test(name) ||
        (name === "title" && /^(?:[a-z]|Button$)/.test(element))
      ) {
        check(node, texts(node.initializer));
      }
    }
    if (
      ts.isCallExpression(node) &&
      /^toast(?:\.\w+)?$/.test(node.expression.getText())
    ) {
      check(node, node.arguments.slice(0, 1).flatMap(texts));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

it("finds text that is shown without a translation", () => {
  const source = `
    toast.success("Saved it");
    const a = <p title="Full name">Hello {open ? "there" : t("you")}</p>;
    const b = <Row label="Checked by its type" aria-label={\`Play \${name}\`} />;
    const c = <b className="flex">{t("Fine")} {name} dB</b>;
  `;
  expect(
    untranslated("a.tsx", source).map((hit) => hit.split(" ").slice(1)),
  ).toEqual([
    ["Saved", "it"],
    ["Full", "name"],
    ["Hello"],
    ["there"],
    ["Play"],
  ]);
});

it("shows no English text that the Korean app would keep", () => {
  expect(files.length).toBeGreaterThan(100);
  expect(
    files.flatMap((path) =>
      untranslated(path, readFileSync(new URL(path, import.meta.url), "utf8")),
    ),
  ).toEqual([]);
});
