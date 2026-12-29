import { describe, expect, it } from "vitest";
import { dayLabel } from "./day-label";

describe("dayLabel", () => {
  it("names the last two days and writes out the others", () => {
    expect(dayLabel("2026-12-30", "2026-12-30")).toEqual({
      title: "Today",
      detail: "Wednesday, December 30",
    });
    expect(dayLabel("2026-12-29", "2026-12-30").title).toBe("Yesterday");
    expect(dayLabel("2026-12-24", "2026-12-30")).toEqual({
      title: "Thursday, December 24",
      detail: null,
    });
  });

  it("adds the year only when it differs", () => {
    expect(dayLabel("2026-12-31", "2027-01-01")).toEqual({
      title: "Yesterday",
      detail: "Thursday, December 31, 2026",
    });
  });
});
