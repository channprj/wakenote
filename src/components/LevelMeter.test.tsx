import { describe, expect, it } from "vitest";
import { formatDbfs, levelPercent } from "./LevelMeter";

describe("level scale", () => {
  it("spans the threshold's range and clamps what is outside", () => {
    expect(levelPercent(-90)).toBe(0);
    expect(levelPercent(-50)).toBe(50);
    expect(levelPercent(-10)).toBe(100);
    expect(levelPercent(-120)).toBe(0);
    expect(levelPercent(0)).toBe(100);
    expect(levelPercent(Number.NaN)).toBe(0);
  });

  it("writes levels as whole numbers with a minus sign", () => {
    expect(formatDbfs(-22.4)).toBe("−22 dBFS");
  });
});
