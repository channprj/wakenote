import { describe, expect, it } from "vitest";
import { displayWaveformPeaks, raiseQuietPeaks } from "./waveform";

describe("displayWaveformPeaks", () => {
  it("keeps the loudest peak of each bar", () => {
    expect(displayWaveformPeaks([0.1, 0.9, 0.2, 0.3, 0.8, 0.4], 3)).toEqual([
      0.9, 0.3, 0.8,
    ]);
  });

  it("leaves short waveforms alone", () => {
    expect(displayWaveformPeaks([0.1, 0.2], 5)).toEqual([0.1, 0.2]);
  });
});

describe("raiseQuietPeaks", () => {
  it("draws a quiet recording as large as an ordinary one", () => {
    const raised = raiseQuietPeaks([0.0035, 0.0007, 0]);
    expect(raised[0]).toBeCloseTo(0.35);
    expect(raised[1]).toBeCloseTo(0.07);
    expect(raised[2]).toBe(0);
  });

  it("leaves ordinary, loud, and silent recordings as they are", () => {
    for (const peaks of [[0.4, 0.1], [1, 0.2], [0.0008, 0.0002], []]) {
      expect(raiseQuietPeaks(peaks)).toBe(peaks);
    }
  });
});
