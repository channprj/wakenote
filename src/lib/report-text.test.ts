import { describe, expect, it } from "vitest";
import {
  describeReport,
  explainReportFailure,
  formatDayRange,
  formatPeriodExact,
  localDay,
  parseReportPeriod,
  reportKindLabel,
  reportTitle,
} from "./report-text";

const today = "2026-07-27";
/** Intl separates ranges with thin spaces. */
const plain = (text: string) => text.replace(/\s/g, " ");

describe("reportTitle", () => {
  it("reads what the report is about", () => {
    const cases: Array<[string, string, string | null]> = [
      [
        "its own heading",
        "\n# 오전 스탠드업 요약\n\n본문",
        "오전 스탠드업 요약",
      ],
      [
        "the first sentence when the heading only names a section",
        "# Summary\n\nThe team chose **Friday**.\n\n# Context\n\nMore.",
        "The team chose Friday.",
      ],
      [
        "the one-line summary of the default summary prompt",
        "- **One-line summary**: Search ships `first`.\n- **Key points**\n  - A",
        "Search ships first.",
      ],
      [
        "a Korean one-line summary under its own label",
        "**대상 기간** 2026-07-26\n\n## 한 줄 요약\n\n검색을 먼저 낸다.",
        "검색을 먼저 낸다.",
      ],
      [
        "link text without the address",
        "See [the plan](https://example.com/plan) today",
        "See the plan today",
      ],
      [
        "text after tables, rules, and code",
        "| a | b |\n| --- | --- |\n\n---\n\n```\ncode\n```\n\nActual text",
        "Actual text",
      ],
      [
        "a sentence without the time of its passage",
        "# Summary\n\nThe team ships search first. [4:16] [1:02:03]",
        "The team ships search first.",
      ],
      ["escaped marks as written", "Use snake\\_case\\*", "Use snake_case*"],
      ["nothing", "\n\n", null],
    ];
    for (const [label, markdown, title] of cases) {
      expect(reportTitle(markdown), label).toBe(title);
    }
  });
});

describe("report periods", () => {
  it("reads both the timestamps the app records and plain days", () => {
    const start = new Date(2026, 6, 26, 9, 5);
    const end = new Date(2026, 6, 27, 10, 0);
    // The backend records UTC, so a day must be read in local time.
    const recorded = parseReportPeriod(
      `${start.toISOString()} - ${end.toISOString()}`,
    );

    expect(recorded).toMatchObject({
      startDay: "2026-07-26",
      endDay: "2026-07-27",
    });
    expect(plain(formatPeriodExact(recorded!))).toBe(
      "Jul 26, 2026, 09:05 – Jul 27, 2026, 10:00",
    );
    expect(parseReportPeriod("2026-07-26")).toMatchObject({
      startDay: "2026-07-26",
      endDay: "2026-07-26",
      start: null,
    });
    expect(parseReportPeriod("No transcript timestamps")).toBeNull();
    expect(parseReportPeriod(null)).toBeNull();
  });

  it("names a period the way a person would", () => {
    const cases: Array<[string, string, string]> = [
      [today, today, "today"],
      ["2026-07-26", "2026-07-26", "yesterday"],
      ["2026-07-20", "2026-07-20", "Jul 20"],
      ["2026-07-25", "2026-07-26", "Jul 25 – 26"],
      ["2025-12-31", "2025-12-31", "Dec 31, 2025"],
    ];
    for (const [start, end, label] of cases) {
      expect(plain(formatDayRange(start, end, today))).toBe(label);
    }
    expect(
      describeReport("detailed_report", parseReportPeriod(today), today),
    ).toBe("Detailed report of today");
    expect(describeReport("summary", null, today)).toBe("Summary");
  });

  it("formats a local day and a kind", () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(reportKindLabel("detailed_report")).toBe("Detailed report");
  });
});

describe("explainReportFailure", () => {
  it("says what happened for each recorded error", () => {
    const cases: Array<[string | null, string, boolean]> = [
      [
        "OpenRouter request failed with HTTP 401",
        "OpenRouter rejected the API key",
        true,
      ],
      [
        "Add an OpenRouter API key in Settings → Integrations",
        "No provider was set up when its turn came",
        true,
      ],
      [
        "The meeting was deleted before this report started",
        "The meeting was deleted before its turn came",
        false,
      ],
      [
        "OpenRouter request failed with HTTP 402",
        "The OpenRouter account is out of credits",
        false,
      ],
      [
        "Chat endpoint request failed with HTTP 404",
        "The chat server does not offer this model",
        true,
      ],
      [
        "OpenRouter request failed with HTTP 429",
        "OpenRouter is limiting requests",
        false,
      ],
      [
        "Chat endpoint request failed with HTTP 503",
        "The chat server had a problem on its side",
        false,
      ],
      [
        "OpenRouter request failed. Check the server and connection.",
        "OpenRouter could not be reached",
        false,
      ],
      [
        "Chat response was incomplete or filtered by the provider",
        "The provider stopped before the report was complete",
        false,
      ],
      [
        "WakeNote closed before this report finished",
        "WakeNote closed before the report was finished",
        false,
      ],
      ["disk is full", "The report could not be finished", false],
      [null, "The report could not be finished", false],
    ];
    for (const [error, reason, setup] of cases) {
      const failure = explainReportFailure(error);
      expect(failure.reason, String(error)).toBe(reason);
      expect(Boolean(failure.setup), String(error)).toBe(setup);
    }
  });
});
