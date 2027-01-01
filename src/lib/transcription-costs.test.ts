// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "@/i18n";
import {
  aggregateCosts,
  chooseCostRange,
  costDateError,
  costFilters,
  defaultCostFilters,
  defaultCostQuery,
  displayedCost,
  entryTotals,
  hourlyCost,
  localDateKey,
  parseCostDate,
  shiftCostDate,
  sonioxReferenceCost,
  formatCost,
  formatCostDuration,
  formatCostRange,
  formatCostTick,
  plural,
  referenceNote,
  summarizeCosts,
  type CostFilters,
} from "./transcription-costs";
import type { TranscriptionCostEntry } from "./types";

const filters: CostFilters = {
  start: "2026-09-01",
  end: "2026-09-30",
  granularity: "day",
  provider: "all",
  model: "all",
};
function entry(
  day: string,
  overrides: Partial<TranscriptionCostEntry> = {},
): TranscriptionCostEntry {
  return {
    source_id: day,
    recorded_at: `${day}T12:00:00`,
    provider: "OpenAI",
    model_id: "openai-gpt-transcribe",
    estimated_cost_usd: 0.006,
    audio_duration_ms: 60_000,
    request_count: 1,
    unpriced_request_count: 0,
    ...overrides,
  };
}

describe("transcription cost analytics", () => {
  it("optionally estimates supported Soniox models without modifying historical records", () => {
    const realtime = entry("2026-09-01", {
      provider: "Soniox",
      model_id: "soniox-realtime-v5",
      estimated_cost_usd: null,
      audio_duration_ms: 3_600_000,
    });
    const asyncEntry = { ...realtime, model_id: "soniox-async-v5" };
    expect(sonioxReferenceCost(realtime)).toBeCloseTo(0.12);
    expect(sonioxReferenceCost(asyncEntry)).toBeCloseTo(0.1);
    const included = aggregateCosts([realtime, asyncEntry], {
      ...filters,
      includeReferenceEstimates: true,
    });
    expect(included.total.cost).toBeCloseTo(0.22);
    expect(included.total.referenceCost).toBeCloseTo(0.22);
    expect(included.total.referenceRequests).toBe(2);
    expect(included.total.unpriced).toBe(0);
    expect(
      aggregateCosts([realtime], {
        ...filters,
        includeReferenceEstimates: false,
      }).total.unpriced,
    ).toBe(1);
    expect(realtime.estimated_cost_usd).toBeNull();
  });
  it("never replaces recorded charges or invents rates for unknown models and missing duration", () => {
    const realtime = entry("2026-09-01", {
      provider: "Soniox",
      model_id: "soniox-realtime-v5",
      estimated_cost_usd: null,
    });
    expect(
      sonioxReferenceCost({ ...realtime, estimated_cost_usd: 0 }),
    ).toBeNull();
    expect(
      sonioxReferenceCost({ ...realtime, estimated_cost_usd: 0.5 }),
    ).toBeNull();
    expect(
      sonioxReferenceCost({ ...realtime, model_id: "soniox-future-v9" }),
    ).toBeNull();
    expect(
      sonioxReferenceCost({ ...realtime, audio_duration_ms: 0 }),
    ).toBeNull();
    expect(
      sonioxReferenceCost({ ...realtime, audio_duration_ms: NaN }),
    ).toBeNull();
    expect(
      sonioxReferenceCost({ ...realtime, provider: "OpenRouter" }),
    ).toBeNull();
    expect(
      entryTotals(
        { ...realtime, estimated_cost_usd: 0.5, unpriced_request_count: 1 },
        true,
      ).referenceRequests,
    ).toBe(0);
  });
  it("keeps sub-cent prices distinguishable on chart axes", () => {
    expect(formatCostTick(0.006)).toBe("$0.006");
    expect(formatCostTick(0.0002)).toBe("$0.0002");
  });
  it("shows cents, and parts of a cent below a dollar", () => {
    expect([0, 0.0004, 0.012, 1.2345, 1234.5].map(formatCost)).toEqual([
      "$0.00",
      "$0.0004",
      "$0.0120",
      "$1.23",
      "$1,234.50",
    ]);
  });
  it("formats durations without rounding short usage to nothing", () => {
    const minute = 60_000;
    expect(
      [0, 1, 0.4 * minute, 12 * minute, 59.6 * minute, 125 * minute].map(
        formatCostDuration,
      ),
    ).toEqual(["0 min", "0.1 min", "0.4 min", "12 min", "1h", "2h 5m"]);
  });
  it("names a period once when both dates share a day or month", () => {
    // Intl puts thin spaces around the dash.
    const range = (start: string, end: string) =>
      formatCostRange(start, end).replace(/\s/g, " ");
    expect(range("2026-12-30", "2026-12-30")).toBe("Dec 30, 2026");
    expect(range("2026-12-01", "2026-12-30")).toBe("Dec 1 – 30, 2026");
    expect([1, 1240].map((count) => plural(count, "request"))).toEqual([
      "1 request",
      "1,240 requests",
    ]);
  });
  it("moves a preset range along with today but keeps chosen dates", () => {
    const query = defaultCostQuery(new Date(2026, 11, 30));
    expect(costFilters(query, "2026-12-31")).toMatchObject({
      start: "2026-12-02",
      end: "2026-12-31",
    });
    const custom = chooseCostRange(query, "custom", "2026-12-31");
    expect(costFilters(custom, "2027-03-01")).toMatchObject({
      start: "2026-12-02",
      end: "2026-12-31",
    });
  });
  it("reads a year by month and goes back to days after it", () => {
    const today = "2026-12-30";
    const query = defaultCostQuery(new Date(2026, 11, 30));
    const year = chooseCostRange(query, 365, today);
    expect(year.granularity).toBe("month");
    expect(chooseCostRange(year, 30, today).granularity).toBe("day");
    expect(chooseCostRange(year, "custom", today).granularity).toBe("month");
    const weekly = { ...query, granularity: "week" as const };
    expect(chooseCostRange(weekly, 90, today).granularity).toBe("week");
  });
  it("includes local boundary instants and excludes invalid or out-of-range records", () => {
    const result = aggregateCosts(
      [
        entry("2026-09-01", { recorded_at: "2026-09-01T00:00:00" }),
        entry("2026-09-30", { recorded_at: "2026-09-30T23:59:59.999" }),
        entry("2026-08-31"),
        entry("2026-10-01"),
        entry("invalid"),
      ],
      filters,
    );
    expect(result.total.requests).toBe(2);
    expect(result.total.cost).toBeCloseTo(0.012);
    expect(result.buckets).toHaveLength(30);
    expect(result.buckets[1].requests).toBe(0);
    expect(result.buckets.at(-1)?.cumulative).toBeCloseTo(0.012);
  });
  it("uses Monday weeks across year boundaries and clips partial periods", () => {
    const result = aggregateCosts(
      [entry("2025-12-31"), entry("2026-01-04"), entry("2026-01-05")],
      {
        ...filters,
        start: "2025-12-31",
        end: "2026-01-06",
        granularity: "week",
      },
    );
    expect(
      result.buckets.map(({ date, end, requests }) => [date, end, requests]),
    ).toEqual([
      ["2025-12-31", "2026-01-04", 2],
      ["2026-01-05", "2026-01-06", 1],
    ]);
  });
  it("handles leap days, short months, and empty months", () => {
    const result = aggregateCosts([entry("2024-02-29"), entry("2024-04-01")], {
      ...filters,
      start: "2024-02-15",
      end: "2024-04-02",
      granularity: "month",
    });
    expect(
      result.buckets.map(({ date, end, requests }) => [date, end, requests]),
    ).toEqual([
      ["2024-02-15", "2024-02-29", 1],
      ["2024-03-01", "2024-03-31", 0],
      ["2024-04-01", "2024-04-02", 1],
    ]);
  });
  it("treats an unknown price differently from a recorded zero price", () => {
    const unknown = entryTotals(
      entry("2026-09-01", {
        estimated_cost_usd: null,
        request_count: 3,
        unpriced_request_count: 0,
      }),
    );
    expect(unknown.unpriced).toBe(3);
    expect(displayedCost(unknown)).toBe("Not priced");
    expect(hourlyCost(unknown)).toBeNull();
    const zero = entryTotals(entry("2026-09-01", { estimated_cost_usd: 0 }));
    expect(displayedCost(zero)).toBe("$0.00");
    expect(hourlyCost(zero)).toBe(0);
    // Invalid costs are not presented as a price either.
    for (const cost of [NaN, Infinity, -3]) {
      const invalid = entryTotals(
        entry("2026-09-01", { estimated_cost_usd: cost }),
      );
      expect(displayedCost(invalid), String(cost)).toBe("Not priced");
    }
  });
  it("preserves known charges in partially priced meeting aggregates without claiming an hourly rate", () => {
    const result = aggregateCosts(
      [
        entry("2026-09-01", {
          estimated_cost_usd: 0.02,
          request_count: 4,
          unpriced_request_count: 2,
        }),
      ],
      filters,
    );
    expect(result.total.cost).toBe(0.02);
    expect(result.total.unpriced).toBe(2);
    expect(hourlyCost(result.total)).toBeNull();
  });
  it("filters providers and models independently and groups identical model IDs by provider", () => {
    const entries = [
      entry("2026-09-01"),
      entry("2026-09-02", { model_id: "other" }),
      entry("2026-09-03", { provider: "Proxy" }),
    ];
    expect(aggregateCosts(entries, filters).groups).toHaveLength(3);
    expect(
      aggregateCosts(entries, { ...filters, provider: "OpenAI" }).total
        .requests,
    ).toBe(2);
    expect(
      aggregateCosts(entries, { ...filters, model: "other" }).total.requests,
    ).toBe(1);
    expect(
      aggregateCosts(entries, { ...filters, provider: "Proxy", model: "other" })
        .total.requests,
    ).toBe(0);
  });
  it("sums provider costs without turning all-unknown buckets into zero charges", () => {
    const result = aggregateCosts(
      [
        entry("2026-09-01", { provider: "Soniox", estimated_cost_usd: null }),
        entry("2026-09-01"),
        entry("2026-09-01"),
      ],
      filters,
    );
    expect(result.buckets[0].providers.Soniox).toBeNull();
    expect(result.buckets[0].providers.OpenAI).toBeCloseTo(0.012);
    expect(
      hourlyCost(result.groups.find((group) => group.provider === "OpenAI")!),
    ).toBeCloseTo(0.36);
  });
  it("handles unusual provider names without inherited object keys", () => {
    const result = aggregateCosts(
      [
        entry("2026-09-01", { provider: "__proto__" }),
        entry("2026-09-01", { provider: "constructor" }),
      ],
      filters,
    );
    expect(result.buckets[0].providers["__proto__"]).toBe(0.006);
    expect(result.buckets[0].providers.constructor).toBe(0.006);
  });
  it("validates impossible, reversed and excessive ranges before allocating buckets", () => {
    expect(parseCostDate("2026-02-29")).toBeNull();
    expect(costDateError("", "2026-09-01")).toMatch(/valid/);
    expect(costDateError("2026-09-02", "2026-09-01")).toMatch(/before/);
    expect(costDateError("2020-01-01", "2026-09-01")).toMatch(/two years/);
    expect(
      aggregateCosts([], { ...filters, start: "2020-01-01" }).buckets,
    ).toEqual([]);
  });
  it("uses calendar days through daylight-saving boundaries", () => {
    expect(shiftCostDate("2026-03-08", 1)).toBe("2026-03-09");
    expect(shiftCostDate("2026-11-01", 1)).toBe("2026-11-02");
    expect(defaultCostFilters(new Date(2026, 2, 10)).start).toBe("2026-02-09");
    expect(localDateKey(parseCostDate("2024-02-29")!)).toBe("2024-02-29");
  });
  it("keeps totals consistent across daily, weekly and monthly grouping", () => {
    const entries = [
      entry("2026-09-01"),
      entry("2026-09-07"),
      entry("2026-09-30", { estimated_cost_usd: null }),
    ];
    const daily = aggregateCosts(entries, filters);
    for (const granularity of ["week", "month"] as const)
      expect(
        aggregateCosts(entries, { ...filters, granularity }).total,
      ).toEqual(daily.total);
  });
  it("gives the summary periods the totals of the same range on the usage page", () => {
    const soniox = {
      provider: "Soniox",
      model_id: "soniox-async-v5",
      estimated_cost_usd: null,
      audio_duration_ms: 3_600_000,
      unpriced_request_count: 1,
    };
    // Friday, October 2: the week starts in September.
    const now = new Date(2026, 9, 2, 15);
    const entries = [
      entry("2026-10-02", soniox),
      entry("2026-10-01"),
      entry("2026-09-28", { model_id: "future", estimated_cost_usd: null }),
      entry("2026-09-27"),
    ];
    const summary = summarizeCosts(entries, now);
    const page = (start: string) =>
      aggregateCosts(entries, {
        ...defaultCostFilters(now),
        start,
        end: "2026-10-02",
      }).total;
    expect(summary.today).toEqual(page("2026-10-02"));
    expect(summary.week).toEqual(page("2026-09-28"));
    expect(summary.month).toEqual(page("2026-10-01"));
    expect(summary.month).toMatchObject({
      cost: expect.closeTo(0.106),
      requests: 2,
      unpriced: 0,
    });
    expect(summary.week).toMatchObject({ requests: 3, unpriced: 1 });
  });
  it("says how much of a total is estimated from audio length", () => {
    const total = entryTotals(
      entry("2026-09-01", {
        provider: "Soniox",
        model_id: "soniox-async-v5",
        estimated_cost_usd: null,
        audio_duration_ms: 3_600_000,
      }),
      true,
    );
    expect(referenceNote(total)).toBe(
      "Includes $0.1000 for 1 Soniox request, estimated from audio length.",
    );
    expect(referenceNote(entryTotals(entry("2026-09-01"), true))).toBeNull();
  });
});

describe("costs in Korean", () => {
  afterEach(() => setLanguage("en"));

  it("orders amounts, dates and the named period the Korean way", () => {
    setLanguage("ko");
    expect(formatCostDuration(7_500_000)).toBe("2시간 5분");
    expect(
      formatCostRange("2026-12-01", "2026-12-30").replace(/\s/g, " "),
    ).toContain("12월 1일");
    expect(
      referenceNote(
        { ...entryTotals(entry("2026-09-01")), referenceRequests: 2 },
        "This week",
      ),
    ).toMatch(/^이번 주 금액에는 .*Soniox 요청 2건/);
  });
});
