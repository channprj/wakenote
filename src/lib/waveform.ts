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
