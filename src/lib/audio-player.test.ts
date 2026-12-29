import { describe, expect, it } from "vitest";
import { amplitudeToDisplay, dbfsToDisplay } from "./audio-player";
import type { AudioRange } from "./types";

const ranges: AudioRange[] = [
  { start: 3, end: 8 },
  { start: 15, end: 20 },
];

describe("dbfsToDisplay", () => {
  it("maps dBFS onto the 0..1 waveform display scale", () => {
    // `exact` rows pin the clamped endpoints with toBe; the rest scale linearly.
    const cases: Array<{
      args: Parameters<typeof dbfsToDisplay>;
      expected: number;
      exact?: true;
    }> = [
      // Full scale maps to 1.
      { args: [0], expected: 1, exact: true },
      // Anything at or below the floor collapses to 0.
      { args: [-60], expected: 0, exact: true },
      { args: [-80], expected: 0, exact: true },
      // Linear between the floor and 0 dBFS.
      { args: [-30], expected: 0.5 },
      { args: [-15], expected: 0.75 },
      // Custom floor.
      { args: [-40, -80], expected: 0.5 },
      // Non-finite input or non-negative floors collapse to 0.
      { args: [Number.NaN], expected: 0, exact: true },
      { args: [-20, 0], expected: 0, exact: true },
      // Values above 0 dBFS clamp to 1.
      { args: [3], expected: 1, exact: true },
    ];

    for (const { args, expected, exact } of cases) {
      const label = `dbfsToDisplay(${args.join(", ")})`;
      if (exact) {
        expect(dbfsToDisplay(...args), label).toBe(expected);
      } else {
        expect(dbfsToDisplay(...args), label).toBeCloseTo(expected, 5);
      }
    }
  });
});

describe("amplitudeToDisplay", () => {
  it("maps amplitude onto the dB display scale", () => {
    // Rows without `digits` are exact.
    const cases: Array<{
      label: string;
      amplitude: number;
      expected: number;
      digits?: number;
    }> = [
      { label: "silence", amplitude: 0, expected: 0 },
      { label: "full scale", amplitude: 1, expected: 1 },
      { label: "non-finite input", amplitude: Number.NaN, expected: 0 },
      {
        label: "quiet signal on the dB scale",
        amplitude: 0.1,
        expected: (20 * Math.log10(0.1) + 60) / 60,
        digits: 4,
      },
      {
        label: "negative amplitude folds through abs()",
        amplitude: -0.5,
        expected: amplitudeToDisplay(0.5),
        digits: 6,
      },
    ];

    for (const { label, amplitude, expected, digits } of cases) {
      if (digits === undefined) {
        expect(amplitudeToDisplay(amplitude), label).toBe(expected);
      } else {
        expect(amplitudeToDisplay(amplitude), label).toBeCloseTo(
          expected,
          digits,
        );
      }
    }
    // Quiet signals stay readable via the dB scale.
    expect(amplitudeToDisplay(0.1)).toBeGreaterThan(0.6);
  });
});
