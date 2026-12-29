/** The loudest peak of an ordinary recording. */
const ORDINARY_PEAK = 0.35;
/** Below this (-60 dBFS) there is nothing to show but noise. */
const SILENT_PEAK = 0.001;

/** Raises a quiet recording, so that its speech can be told from its pauses. */
export function raiseQuietPeaks(peaks: number[]): number[] {
  const loudest = Math.max(0, ...peaks);
  if (loudest <= SILENT_PEAK || loudest >= ORDINARY_PEAK) return peaks;
  return peaks.map((peak) => (peak * ORDINARY_PEAK) / loudest);
}

/** At most `maxBars` values, each the loudest of the peaks it stands for. */
export function displayWaveformPeaks(
  peaks: number[],
  maxBars: number,
): number[] {
  if (peaks.length <= maxBars) return peaks;
  return Array.from({ length: maxBars }, (_, index) => {
    const start = Math.floor((index * peaks.length) / maxBars);
    const end = Math.max(
      start + 1,
      Math.floor(((index + 1) * peaks.length) / maxBars),
    );
    return Math.max(0, ...peaks.slice(start, end));
  });
}
