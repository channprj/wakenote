import { describe, expect, it } from "vitest";
import { groupMeetingsByDay, searchMeetings } from "./meeting-days";
import type { MeetingSummary } from "./types";

const meeting = (id: string, local: string, title = id) =>
  ({
    id,
    title,
    source_filename: `${id}.m4a`,
    created_at: new Date(local).toISOString(),
  }) as MeetingSummary;

const today = "2026-12-30";
const meetings = [
  meeting("old", "2026-12-01T09:00:00", "Budget"),
  meeting("late", "2026-12-30T00:10:00"),
  meeting("evening", "2026-12-29T23:50:00"),
  meeting("noon", "2026-12-30T12:00:00"),
];

describe("groupMeetingsByDay", () => {
  it("groups by local day with the newest first", () => {
    expect(
      groupMeetingsByDay(meetings, today).map(({ heading, meetings }) => [
        heading.title,
        meetings.map(({ id }) => id),
      ]),
    ).toEqual([
      ["Today", ["noon", "late"]],
      ["Yesterday", ["evening"]],
      ["Tuesday, December 1", ["old"]],
    ]);
  });
});

describe("searchMeetings", () => {
  const ids = (query: string) =>
    searchMeetings(meetings, query, today).map(({ id }) => id);

  it("matches titles, file names, and days", () => {
    expect(ids("budget")).toEqual(["old"]);
    expect(ids("NOON.m4a")).toEqual(["noon"]);
    expect(ids("yesterday")).toEqual(["evening"]);
    expect(ids("december 1")).toEqual(["old"]);
  });

  it("keeps the same list for a blank query", () => {
    expect(searchMeetings(meetings, "  ", today)).toBe(meetings);
  });
});
