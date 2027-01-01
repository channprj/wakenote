// @ts-ignore Vitest runs this CSS source assertion in Node; app tsconfig omits Node types.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./overlay.css", import.meta.url), "utf8");

function ruleBody(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  expect(match, `missing ${selector} rule`).not.toBeNull();
  return match?.[1] ?? "";
}

describe("overlay css", () => {
  it("keeps paged captions within a three-row safety boundary", () => {
    const rule = ruleBody(".overlay-caption__text");
    expect(rule).toContain("white-space: pre-line");
    expect(rule).toContain("word-break: keep-all");
    expect(rule).toContain("overflow-wrap: anywhere");
    expect(rule).toContain("max-height: calc(1.25em * 3)");
    expect(rule).toContain("overflow: hidden");
    expect(rule).not.toContain("text-overflow: ellipsis");
    expect(rule).not.toContain("line-clamp");
  });

  it("lets short captions shrink to their content", () => {
    const rule = ruleBody(".overlay-caption");
    expect(rule).toContain("width: fit-content");
    expect(rule).not.toMatch(/(^|\s)min-width\s*:/);
  });

  it("starts growing captions at one fixed place", () => {
    const rule = ruleBody(".overlay-caption[data-growing]");
    expect(rule).toContain("width: 100%");
    expect(rule).toContain("text-align: start");
    expect(rule).toContain("align-items: flex-start");
  });

  it("puts the caption at its own edge of the window", () => {
    for (const [selector, declaration] of [
      ['[data-position^="top"]', "align-self: flex-start"],
      ['[data-position^="bottom"]', "align-self: flex-end"],
      ['[data-position$="left"]', "margin: 0 auto 0 12px"],
      ['[data-position$="right"]', "margin: 0 12px 0 auto"],
    ]) {
      expect(ruleBody(`.overlay-caption${selector}`)).toContain(declaration);
    }
  });

  it("leaves the caption's color and size to its settings", () => {
    const text = ruleBody(".overlay-caption__text");
    expect(text).not.toMatch(/(^|\s)(color|font-size)\s*:/);
  });

  it("keeps vertical breathing room inside the overlay window", () => {
    expect(ruleBody("#overlay-root")).toMatch(/padding:\s*8px\s+0/);
    expect(ruleBody("#overlay-root")).toContain("box-sizing: border-box");
  });

  it("draws glass with the system material, or with a blur without it", () => {
    expect(ruleBody(".overlay-glass")).toContain("backdrop-filter: blur(");
    expect(ruleBody(".overlay-glass")).toContain("light-dark(");
    expect(css).toMatch(
      /@supports \(-apple-visual-effect: -apple-system-glass-material\) \{\s*\.overlay-glass \{[^}]*background-image: none;[^}]*backdrop-filter: none;[^}]*-apple-visual-effect: -apple-system-glass-material;/,
    );
  });

  it("lets every click through to the app below", () => {
    expect(ruleBody("html,\nbody")).toContain("pointer-events: none");
  });

  it("changes the capsule with opacity and transforms only, but glass with its width", () => {
    const glass =
      ".overlay-dictation[data-morph] > .overlay-dictation__pill {\n  transition: width 220ms var(--ease-out-soft);\n}";
    expect(css).toContain(glass);
    const rest = css.replace(glass, "");
    const animated = [...rest.matchAll(/transition:([^;]*);/g)].flatMap(
      ([, value]) =>
        value.match(/\b(opacity|transform|width|height|all)\b/g) ?? [],
    );
    expect(new Set(animated)).toEqual(new Set(["opacity", "transform"]));
  });

  it("removes all motion when reduced motion is requested", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\*,\s*\*::before \{\s*animation: none !important;\s*transition: none !important;/,
    );
  });

  it("supports instant, fade, and dissolve subtitle transitions", () => {
    for (const [animation, visibility, name] of [
      ["fade", "visible", "subtitle-fade-in"],
      ["fade", "exiting", "subtitle-fade-out"],
      ["dissolve", "visible", "subtitle-dissolve-in"],
      ["dissolve", "exiting", "subtitle-dissolve-out"],
    ]) {
      expect(
        ruleBody(
          `.overlay-caption[data-animation="${animation}"][data-visibility="${visibility}"]`,
        ),
      ).toContain(name);
    }
    expect(css).not.toContain('[data-animation="instant"]');
  });
});
