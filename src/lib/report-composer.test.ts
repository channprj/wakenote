import { describe, expect, it } from "vitest";
import {
  REPORT_KINDS,
  defaultSelectedDays,
  describeReportScope,
  periodPresets,
  reportComposerBlockedReason,
  selectedTranscriptCount,
  sortDaysDescending,
  toggleDaySelection,
} from "./report-composer";
import type { TranscriptDay } from "./types";

const days: TranscriptDay[] = [
  { day: "2026-07-23", count: 2 },
  { day: "2026-07-27", count: 4 },
  { day: "2026-07-25", count: 3 },
];

function gate(
  overrides: Partial<Parameters<typeof reportComposerBlockedReason>[0]> = {},
): Parameters<typeof reportComposerBlockedReason>[0] {
  return {
    providerBlockedReason: null,
    hasActiveRun: false,
    selectedTranscriptCount: 4,
    ...overrides,
  };
}

describe("report kinds", () => {
  it("describes exactly the two backend report kinds", () => {
    expect(REPORT_KINDS.map((entry) => entry.kind)).toEqual([
      "summary",
      "detailed_report",
    ]);

    // A detailed report warns that it costs more.
    const detailed = REPORT_KINDS.find(
      (entry) => entry.kind === "detailed_report",
    );
    expect(detailed?.description).toMatch(/costs more/i);
  });
});

describe("sortDaysDescending", () => {
  it("puts the newest day first without mutating the input", () => {
    const sorted = sortDaysDescending(days);

    expect(sorted.map((day) => day.day)).toEqual([
      "2026-07-27",
      "2026-07-25",
      "2026-07-23",
    ]);
    expect(days[0].day).toBe("2026-07-23");
  });
});

describe("selectedTranscriptCount", () => {
  it("sums capture counts of selected days only", () => {
    const cases: Array<[string[], number]> = [
      [["2026-07-27", "2026-07-23"], 6],
      // Nothing selected.
      [[], 0],
      // Selected days that have no captures are ignored.
      [["2099-01-01"], 0],
    ];

    for (const [selection, expected] of cases) {
      expect(
        selectedTranscriptCount(days, new Set(selection)),
        selection.join(","),
      ).toBe(expected);
    }
  });
});

describe("describeReportScope", () => {
  it("describes the report scope for each selection shape", () => {
    const today = "2026-07-27";
    const cases: Array<[string, TranscriptDay[], string[], string | null]> = [
      ["single day", days, ["2026-07-27"], "4 transcripts from today"],
      [
        "singular for one transcript",
        [{ day: "2026-07-25", count: 1 }],
        ["2026-07-25"],
        "1 transcript from Jul 25",
      ],
      [
        "multi-day span",
        days,
        ["2026-07-23", "2026-07-27"],
        "6 transcripts from 2 days, Jul 23 – 27",
      ],
      ["nothing selected", days, [], null],
    ];

    for (const [label, scopeDays, selection, expected] of cases) {
      expect(
        describeReportScope(scopeDays, new Set(selection), today)?.replace(
          /\s/g,
          " ",
        ) ?? null,
        label,
      ).toBe(expected);
    }
  });
});

describe("periodPresets", () => {
  const presets = (available: string[], today: string) =>
    Object.fromEntries(
      periodPresets(
        available.map((day) => ({ day, count: 1 })),
        today,
      ).map((preset) => [preset.label, preset.days.length]),
    );

  it("offers only periods that hold transcripts and differ", () => {
    expect(
      presets(
        ["2026-07-27", "2026-07-26", "2026-07-20", "2026-07-01", "2025-01-01"],
        "2026-07-27",
      ),
    ).toEqual({
      Today: 1,
      Yesterday: 1,
      "Last 7 days": 2,
      "Last 30 days": 4,
      "All days": 5,
    });
    expect(presets(["2026-07-27"], "2026-07-27")).toEqual({ Today: 1 });
    expect(presets([], "2026-07-27")).toEqual({});
  });

  it("offers the latest day when nothing was recorded recently", () => {
    expect(presets(["2026-07-10", "2026-07-08"], "2026-07-27")).toEqual({
      "Latest day": 1,
      "Last 30 days": 2,
    });
  });
});

describe("reportComposerBlockedReason", () => {
  it("explains the first blocker for each generation gate", () => {
    const cases: Array<{
      label: string;
      overrides: Parameters<typeof gate>[0];
      reason: RegExp | null;
    }> = [
      {
        label: "key, free runner, and captures present",
        overrides: {},
        reason: null,
      },
      {
        // A missing OpenRouter key is reported before anything else.
        label: "every blocker at once",
        overrides: {
          providerBlockedReason:
            "Add an OpenRouter API key in Settings › Integrations",
          hasActiveRun: true,
          selectedTranscriptCount: 0,
        },
        reason: /OpenRouter API key/,
      },
      {
        label: "another run active",
        overrides: { hasActiveRun: true },
        reason: /being written/,
      },
      {
        label: "empty selection",
        overrides: { selectedTranscriptCount: 0 },
        reason: /at least one day/,
      },
    ];

    for (const { label, overrides, reason } of cases) {
      if (reason === null) {
        expect(reportComposerBlockedReason(gate(overrides)), label).toBeNull();
      } else {
        expect(reportComposerBlockedReason(gate(overrides)), label).toMatch(
          reason,
        );
      }
    }
  });
});

describe("toggleDaySelection", () => {
  it("toggles a day into a new set without mutating the input", () => {
    const added = toggleDaySelection(new Set(), "2026-07-27");
    expect([...added]).toEqual(["2026-07-27"]);

    expect([...toggleDaySelection(added, "2026-07-27")]).toEqual([]);

    const original = new Set(["2026-07-27"]);
    toggleDaySelection(original, "2026-07-25");
    expect([...original]).toEqual(["2026-07-27"]);
  });
});

describe("defaultSelectedDays", () => {
  it("preselects the newest day when any exist", () => {
    // The dialog opens ready to generate.
    expect([...defaultSelectedDays(days)]).toEqual(["2026-07-27"]);
    expect([...defaultSelectedDays([])]).toEqual([]);
  });
});
