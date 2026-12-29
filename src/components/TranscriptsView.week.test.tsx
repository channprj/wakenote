// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addDays,
  nextWeekDisabledReason,
  previousWeekDisabledReason,
  weekStartFor,
} from "./DatePagePicker";
import { TranscriptsView } from "./TranscriptsView";
import {
  installDomStubs,
  transcript,
  viewProps,
} from "./transcripts/test-helpers";

installDomStubs();
afterEach(cleanup);

const today = new Date("2026-05-14T12:00:00+09:00");
const isDisabled = (name: string) =>
  (screen.getByRole("button", { name }) as HTMLButtonElement).disabled;

describe("week strip of the transcripts page", () => {
  it("opens on today and offers the week from Sunday to Saturday", () => {
    render(
      <TranscriptsView
        {...viewProps({
          "2026-05-13": [transcript({ text: "yesterday transcript" })],
          "2026-05-14": [transcript({ text: "today transcript" })],
        })}
        today={today}
      />,
    );
    expect(screen.getByText("today transcript")).toBeTruthy();
    expect(screen.queryByText("yesterday transcript")).toBeNull();
    expect(screen.getByRole("heading", { name: "Today" })).toBeTruthy();
    const days = screen.getAllByRole("button", { name: /^Go to / });
    expect(days.map((day) => day.textContent)).toEqual([
      "Sun10",
      "Mon11",
      "Tue12",
      "Wed13",
      "Thu14",
      "Fri15",
      "Sat16",
    ]);
    expect(days[4].getAttribute("aria-current")).toBe("page");
    expect(isDisabled("Go to 2026-05-15 transcripts")).toBe(true);
    expect(isDisabled("Next week")).toBe(true);
    expect(isDisabled("Previous week")).toBe(true);
  });

  it("stays on today when only an older day has transcripts", () => {
    const onOpenDay = vi.fn();
    render(
      <TranscriptsView
        {...viewProps({
          "2026-05-10": [transcript({ text: "older saved transcript" })],
          "2026-05-14": [],
        })}
        today={today}
        onOpenDay={onOpenDay}
      />,
    );
    expect(screen.getByText("No transcripts on this day")).toBeTruthy();
    expect(screen.queryByText("older saved transcript")).toBeNull();
    expect(isDisabled("Go to 2026-05-10 transcripts")).toBe(false);
    expect(onOpenDay.mock.calls).toEqual([["2026-05-14"]]);
  });
});

describe("weekStartFor", () => {
  it("returns the Sunday of the week containing the given date", () => {
    expect(weekStartFor("2026-05-14")).toBe("2026-05-10");
    expect(weekStartFor("2026-05-10")).toBe("2026-05-10");
    expect(weekStartFor("2026-05-16")).toBe("2026-05-10");
  });
});

describe("addDays", () => {
  it("shifts a YYYY-MM-DD day, crossing month boundaries", () => {
    expect(addDays("2026-05-10", 7)).toBe("2026-05-17");
    expect(addDays("2026-05-10", -7)).toBe("2026-05-03");
    expect(addDays("2026-05-31", 1)).toBe("2026-06-01");
  });
});

describe("week navigation disabled reasons", () => {
  it("derives Previous/Next week disabled reasons", () => {
    const cases: Array<
      [
        "previous" | "next",
        (weekStart: string, bound: string) => string | null,
        string,
        string,
        string | null,
      ]
    > = [
      [
        "previous",
        previousWeekDisabledReason,
        "2026-05-10",
        "2026-05-13",
        "Already on the earliest week",
      ],
      [
        "previous",
        previousWeekDisabledReason,
        "2026-05-03",
        "2026-05-13",
        "Already on the earliest week",
      ],
      [
        "previous",
        previousWeekDisabledReason,
        "2026-05-10",
        "2026-05-01",
        null,
      ],
      [
        "next",
        nextWeekDisabledReason,
        "2026-05-10",
        "2026-05-14",
        "Already on this week",
      ],
      [
        "next",
        nextWeekDisabledReason,
        "2026-05-17",
        "2026-05-14",
        "Already on this week",
      ],
      ["next", nextWeekDisabledReason, "2026-05-03", "2026-05-14", null],
    ];

    for (const [direction, reason, weekStart, bound, expected] of cases) {
      expect(
        reason(weekStart, bound),
        `${direction} week from ${weekStart} vs ${bound}`,
      ).toBe(expected);
    }
  });
});
