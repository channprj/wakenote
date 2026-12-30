import { describe, expect, it } from "vitest";
// @ts-ignore Vitest runs this CSS assertion in Node; app tsconfig omits Node types.
import { readFileSync } from "node:fs";

const css: string = readFileSync(
  new URL("./theme.css", import.meta.url),
  "utf8",
);

type Vars = Record<string, string>;
type Rgb = [number, number, number];

function declarations(selector: string, from = 0): Vars {
  const start = css.indexOf(`${selector} {`, from);
  expect(start, selector).toBeGreaterThan(-1);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((match) => [
      match[1],
      match[2].replace(/\s+/g, " ").trim(),
    ]),
  );
}

const light = declarations(":root");
const themes: Record<string, Vars> = {
  light,
  dark: { ...light, ...declarations('[data-theme="dark"]') },
};
const accents: Record<string, Vars> = {
  teal: {},
  ...Object.fromEntries(
    ["blue", "violet", "pink", "orange", "graphite"].map((accent) => [
      accent,
      declarations(`[data-accent="${accent}"]`),
    ]),
  ),
};

function oklch(vars: Vars, name: string, backdrop?: Rgb): Rgb {
  const value = vars[name].replace(/var\((--[\w-]+)\)/g, (_, key) => vars[key]);
  const match = value.match(
    /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+)%)?\)$/,
  );
  if (!match) throw new Error(`${name} is not a plain OKLCH color: ${value}`);
  const [lightness, chroma, hue] = match.slice(1, 4).map(Number);
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((channel) => Math.min(1, Math.max(0, channel)));
  const srgb = linear.map((channel) =>
    channel <= 0.0031308
      ? channel * 12.92
      : 1.055 * channel ** (1 / 2.4) - 0.055,
  ) as Rgb;
  const alpha = match[4] ? Number(match[4]) / 100 : 1;
  if (alpha === 1) return srgb;
  if (!backdrop) throw new Error(`${name} needs a backdrop`);
  return over(srgb, backdrop, alpha);
}

function over(color: Rgb, backdrop: Rgb, alpha: number): Rgb {
  return color.map(
    (channel, i) => channel * alpha + backdrop[i] * (1 - alpha),
  ) as Rgb;
}

function luminance(color: Rgb): number {
  const [r, g, b] = color.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(first: Rgb, second: Rgb): number {
  const [high, low] = [luminance(first), luminance(second)].sort(
    (x, y) => y - x,
  );
  return (high + 0.05) / (low + 0.05);
}

const increased = css.indexOf("@media (prefers-contrast: more)");
const increasedThemes: Record<string, Vars> = {
  light: { ...themes.light, ...declarations(":root", increased) },
  dark: {
    ...themes.dark,
    ...declarations('[data-theme="dark"]', increased),
  },
};

describe("increased contrast", () => {
  for (const [theme, vars] of Object.entries(increasedThemes)) {
    it(`strengthens quiet text and edges in ${theme}`, () => {
      const failures: string[] = [];
      for (const surface of [
        "--background",
        "--sidebar",
        "--card",
        "--popover",
      ]) {
        const backdrop = oklch(vars, surface);
        for (const [name, minimum] of [
          ["--muted-foreground", 7],
          ["--faint-foreground", 7],
          ["--input", 3],
          ["--control", 3],
        ] as const) {
          const ratio = contrast(oklch(vars, name, backdrop), backdrop);
          if (ratio < minimum) {
            failures.push(`${name} on ${surface}: ${ratio.toFixed(2)}`);
          }
        }
      }
      expect(failures).toEqual([]);
    });
  }
});

describe("theme contrast", () => {
  for (const [theme, base] of Object.entries(themes)) {
    for (const [accent, override] of Object.entries(accents)) {
      const vars = { ...base, ...override };
      it(`keeps text readable in ${theme} with ${accent}`, () => {
        const failures: string[] = [];
        const check = (text: string, surface: string, minimum = 4.5) => {
          const ratio = contrast(oklch(vars, text), oklch(vars, surface));
          if (ratio < minimum) {
            failures.push(`${text} on ${surface}: ${ratio.toFixed(2)}`);
          }
        };
        for (const surface of [
          "--background",
          "--sidebar",
          "--card",
          "--popover",
          "--muted",
        ]) {
          for (const text of [
            "--foreground",
            "--muted-foreground",
            "--primary",
            "--success",
            "--warning",
            "--destructive",
            "--info",
          ]) {
            check(text, surface);
          }
        }
        for (const surface of ["--background", "--sidebar", "--card"]) {
          check("--faint-foreground", surface);
        }
        check("--primary-foreground", "--primary");
        // Badges put a color on a tint of itself, and a destructive button
        // deepens that tint under the pointer.
        for (const surface of [
          "--background",
          "--sidebar",
          "--card",
          "--popover",
        ]) {
          const backdrop = oklch(vars, surface);
          for (const [tone, tint] of [
            ["--primary", 0.14],
            ["--success", 0.14],
            ["--warning", 0.14],
            ["--destructive", 0.17],
          ] as const) {
            const color = oklch(vars, tone);
            const ratio = contrast(color, over(color, backdrop, tint));
            if (ratio < 4.5) {
              failures.push(`${tone} on its tint: ${ratio.toFixed(2)}`);
            }
          }
          const ring = contrast(oklch(vars, "--focus", backdrop), backdrop);
          if (ring < 3) {
            failures.push(`--focus on ${surface}: ${ring.toFixed(2)}`);
          }
        }
        expect(failures).toEqual([]);
      });
    }
  }
});
