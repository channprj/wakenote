import { currentLanguage, formatDate, t, translate } from "@/i18n";
import type { TranscriptionCostEntry } from "./types";

export type CostGranularity = "day" | "week" | "month";
export interface CostFilters {
  start: string;
  end: string;
  granularity: CostGranularity;
  provider: string;
  model: string;
  includeReferenceEstimates?: boolean;
}
export interface CostTotals {
  cost: number;
  duration: number;
  requests: number;
  unpriced: number;
  pricedEntries: number;
  referenceRequests: number;
  referenceCost: number;
}
export interface CostGroup extends CostTotals {
  provider: string;
  model: string;
}
export interface CostBucket extends CostTotals {
  date: string;
  end: string;
  cumulative: number;
  providers: Record<string, number | null>;
}

export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// Calendar arithmetic uses local dates, not fixed 24-hour milliseconds. This
// keeps midnight, DST transitions, leap days and Monday weeks consistent.
export function parseCostDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return localDateKey(date) === value ? date : null;
}

export function shiftCostDate(value: string, days: number): string {
  const date = parseCostDate(value)!;
  date.setDate(date.getDate() + days);
  return localDateKey(date);
}

export function costDateError(start: string, end: string): string | null {
  if (!parseCostDate(start) || !parseCostDate(end))
    return t("Choose a valid start and end date.");
  if (start > end) return t("Start date must be on or before end date.");
  if (end > shiftCostDate(start, 731))
    return t("Choose a range of up to two years (732 days).");
  return null;
}

export function defaultCostFilters(now = new Date()): CostFilters {
  const end = localDateKey(now);
  return {
    start: shiftCostDate(end, -29),
    end,
    granularity: "day",
    provider: "all",
    model: "all",
    includeReferenceEstimates: true,
  };
}

const empty = (): CostTotals => ({
  cost: 0,
  duration: 0,
  requests: 0,
  unpriced: 0,
  pricedEntries: 0,
  referenceRequests: 0,
  referenceCost: 0,
});
const nonnegative = (value: number) =>
  Number.isFinite(value) ? Math.max(0, value) : 0;
// Soniox publishes approximate audio-hour equivalents for token-based billing.
// These are comparison estimates, never recorded charges or ledger mutations.
// Source: https://soniox.com/pricing, checked 2026-11-21 (Asia/Seoul).
export const SONIOX_REFERENCE_RATES = { async: 0.1, realtime: 0.12 } as const;
export function sonioxReferenceCost(
  entry: TranscriptionCostEntry,
): number | null {
  if (
    entry.provider !== "Soniox" ||
    entry.estimated_cost_usd !== null ||
    !Number.isFinite(entry.audio_duration_ms) ||
    entry.audio_duration_ms <= 0
  )
    return null;
  const rate =
    entry.model_id === "soniox-async-v5"
      ? SONIOX_REFERENCE_RATES.async
      : entry.model_id === "soniox-realtime-v5"
        ? SONIOX_REFERENCE_RATES.realtime
        : null;
  return rate === null ? null : (entry.audio_duration_ms / 3_600_000) * rate;
}

export function entryTotals(
  entry: TranscriptionCostEntry,
  includeReferenceEstimates = false,
): CostTotals {
  const requests = Math.floor(nonnegative(entry.request_count));
  const reference = includeReferenceEstimates
    ? sonioxReferenceCost(entry)
    : null;
  const cost = reference ?? entry.estimated_cost_usd;
  const priced = cost !== null && Number.isFinite(cost) && cost >= 0;
  return {
    cost: priced ? cost! : 0,
    duration: nonnegative(entry.audio_duration_ms),
    requests,
    unpriced:
      reference !== null
        ? 0
        : priced
          ? Math.min(
              requests,
              Math.floor(nonnegative(entry.unpriced_request_count)),
            )
          : requests,
    pricedEntries: Number(priced),
    referenceRequests: reference !== null ? requests : 0,
    referenceCost: reference ?? 0,
  };
}

function add(total: CostTotals, entry: CostTotals) {
  total.cost += entry.cost;
  total.duration += entry.duration;
  total.requests += entry.requests;
  total.unpriced += entry.unpriced;
  total.pricedEntries += entry.pricedEntries;
  total.referenceRequests += entry.referenceRequests;
  total.referenceCost += entry.referenceCost;
}

function bucketDate(date: Date, granularity: CostGranularity): string {
  const next = new Date(date);
  if (granularity === "week")
    next.setDate(next.getDate() - ((next.getDay() + 6) % 7));
  if (granularity === "month") next.setDate(1);
  return localDateKey(next);
}

export function aggregateCosts(
  entries: TranscriptionCostEntry[],
  filters: CostFilters,
) {
  const total = empty();
  const groups = new Map<string, CostGroup>();
  const buckets = new Map<string, CostBucket>();
  const selected: TranscriptionCostEntry[] = [];
  if (costDateError(filters.start, filters.end))
    return { total, groups: [], buckets: [], entries: [] };
  const start = parseCostDate(filters.start)!;
  const endExclusive = parseCostDate(shiftCostDate(filters.end, 1))!;
  for (
    const cursor = new Date(start);
    cursor < endExclusive;
    cursor.setDate(cursor.getDate() + 1)
  ) {
    const key = bucketDate(cursor, filters.granularity);
    const existing = buckets.get(key);
    if (existing) existing.end = localDateKey(cursor);
    else
      buckets.set(key, {
        ...empty(),
        date: localDateKey(cursor),
        end: localDateKey(cursor),
        cumulative: 0,
        providers: Object.create(null) as Record<string, number | null>,
      });
  }
  for (const entry of entries) {
    const date = new Date(entry.recorded_at);
    if (
      !Number.isFinite(date.getTime()) ||
      date < start ||
      date >= endExclusive
    )
      continue;
    if (filters.provider !== "all" && entry.provider !== filters.provider)
      continue;
    if (filters.model !== "all" && entry.model_id !== filters.model) continue;
    const value = entryTotals(entry, filters.includeReferenceEstimates);
    selected.push(entry);
    add(total, value);
    const key = JSON.stringify([entry.provider, entry.model_id]);
    const group = groups.get(key) ?? {
      ...empty(),
      provider: entry.provider,
      model: entry.model_id,
    };
    add(group, value);
    groups.set(key, group);
    const bucket = buckets.get(bucketDate(date, filters.granularity))!;
    add(bucket, value);
    // Unknown charges remain null. An API used without a known rate must not
    // look like a free provider in the chart or comparison table.
    const previous = bucket.providers[entry.provider];
    bucket.providers[entry.provider] = value.pricedEntries
      ? (previous ?? 0) + value.cost
      : (previous ?? null);
  }
  let cumulative = 0;
  for (const bucket of buckets.values()) {
    cumulative += bucket.cost;
    bucket.cumulative = cumulative;
  }
  return {
    total,
    groups: [...groups.values()].sort(
      (a, b) =>
        b.cost - a.cost ||
        b.duration - a.duration ||
        a.provider.localeCompare(b.provider) ||
        a.model.localeCompare(b.model),
    ),
    buckets: [...buckets.values()],
    entries: selected.sort((a, b) =>
      b.recorded_at.localeCompare(a.recorded_at),
    ),
  };
}

/** Totals for today, this week, and this month, up to now. */
export interface CostSummary {
  today: CostTotals;
  week: CostTotals;
  month: CostTotals;
  entry_count: number;
}

/** Uses the filters of the usage page, so both show the same amounts. */
export function summarizeCosts(
  entries: TranscriptionCostEntry[],
  now = new Date(),
): CostSummary {
  const since = (granularity: CostGranularity) =>
    aggregateCosts(entries, {
      ...defaultCostFilters(now),
      start: bucketDate(now, granularity),
      granularity,
    }).total;
  return {
    today: since("day"),
    week: since("week"),
    month: since("month"),
    entry_count: entries.length,
  };
}

const dollars = (fractionDigits: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
const wholeCents = dollars(2);
const partCents = dollars(4);

/** Cents, or parts of a cent below a dollar, where single requests differ. */
export function formatCost(value: number): string {
  return (value === 0 || value >= 1 ? wholeCents : partCents).format(value);
}

export function formatCostTick(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumSignificantDigits: 3,
  }).format(value);
}
export function displayedCost(total: CostTotals): string {
  return total.requests > 0 && total.pricedEntries === 0
    ? t("Not priced")
    : formatCost(total.cost);
}
export function hourlyCost(total: CostTotals): number | null {
  return total.unpriced === 0 && total.pricedEntries > 0 && total.duration > 0
    ? total.cost / (total.duration / 3_600_000)
    : null;
}
/** "0.4 min", "12 min", "2h 5m" */
export function formatCostDuration(milliseconds: number): string {
  const minutes = milliseconds / 60_000;
  if (minutes > 0 && minutes < 1) {
    return t("{count} min", {
      count: Math.max(0.1, Math.round(minutes * 10) / 10),
    });
  }
  const whole = Math.round(minutes);
  if (whole < 60) return t("{count} min", { count: whole });
  const rest = whole % 60;
  const hours = Math.floor(whole / 60).toLocaleString("en-US");
  return rest
    ? t("{hours}h {minutes}m", { hours, minutes: rest })
    : t("{hours}h", { hours });
}

/** "1 request", "1,240 requests" */
export function plural(count: number, noun: "request"): string {
  return t(count === 1 ? `{count} ${noun}` : `{count} ${noun}s`, {
    count: count.toLocaleString("en-US"),
  });
}

/** Names the part of a total that no provider reported. */
export function referenceNote(
  total: CostTotals,
  period?: string,
): string | null {
  if (total.referenceRequests <= 0) return null;
  const one = total.referenceRequests === 1;
  const values = {
    cost: formatCost(total.referenceCost),
    count: total.referenceRequests.toLocaleString("en-US"),
  };
  return period
    ? t(
        one
          ? "{period} includes {cost} for {count} Soniox request, estimated from audio length."
          : "{period} includes {cost} for {count} Soniox requests, estimated from audio length.",
        { ...values, period: translate(period) },
      )
    : t(
        one
          ? "Includes {cost} for {count} Soniox request, estimated from audio length."
          : "Includes {cost} for {count} Soniox requests, estimated from audio length.",
        values,
      );
}

const fullDates = (locale: string) =>
  new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const FULL_DATES = { en: fullDates("en-US"), ko: fullDates("ko-KR") };

/** "Dec 30" for a chart axis. */
export function formatCostDay(date: string): string {
  return formatDate(parseCostDate(date)!, { month: "short", day: "numeric" });
}

/** "Dec 30, 2026" or "Dec 1 – 30, 2026" */
export function formatCostRange(start: string, end: string): string {
  return FULL_DATES[currentLanguage()].formatRange(
    parseCostDate(start)!,
    parseCostDate(end)!,
  );
}

/** Days before today, today included, or two chosen dates. */
export type CostRange = 7 | 30 | 90 | 365 | "custom";

/** What the usage page shows. A preset range moves along with today. */
export interface CostQuery extends CostFilters {
  range: CostRange;
}

export function defaultCostQuery(now = new Date()): CostQuery {
  return { ...defaultCostFilters(now), range: 30 };
}

export function costFilters(query: CostQuery, today: string): CostFilters {
  const { range, ...filters } = query;
  return range === "custom"
    ? filters
    : { ...filters, start: shiftCostDate(today, 1 - range), end: today };
}

/** A year reads by month; leaving it goes back to days. */
export function chooseCostRange(
  query: CostQuery,
  range: CostRange,
  today: string,
): CostQuery {
  return {
    // Custom starts from the dates on screen.
    ...costFilters(query, today),
    range,
    granularity:
      range === 365
        ? "month"
        : query.range === 365 && range !== "custom"
          ? "day"
          : query.granularity,
  };
}
