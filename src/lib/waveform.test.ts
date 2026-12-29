import { describe, expect, it } from "vitest";
import { displayWaveformPeaks } from "./waveform";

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
