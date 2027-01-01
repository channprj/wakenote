import { t } from "@/i18n";
import { formatDayRange, localDay } from "./report-text";
import type { LlmReportKind, TranscriptDay } from "./types";

export const REPORT_KINDS = [
  {
    kind: "summary",
    label: "Summary",
    description: "A short read: key points, decisions, and action items.",
  },
  {
    kind: "detailed_report",
    label: "Detailed report",
    description:
      "A full write-up with a timeline, risks, and evidence. Costs more.",
  },
] as const satisfies ReadonlyArray<{
  kind: LlmReportKind;
  label: string;
  description: string;
}>;

/** Days newest-first, which is the order a user scans them in. */
export function sortDaysDescending(
  days: readonly TranscriptDay[],
): TranscriptDay[] {
  return [...days].sort((left, right) => right.day.localeCompare(left.day));
}

export function selectedTranscriptCount(
  days: readonly TranscriptDay[],
  selectedDays: ReadonlySet<string>,
): number {
  return days.reduce(
    (total, day) => (selectedDays.has(day.day) ? total + day.count : total),
    0,
  );
}

/** "4 transcripts from today", or null when nothing is selected. */
export function describeReportScope(
  days: readonly TranscriptDay[],
  selectedDays: ReadonlySet<string>,
  today: string,
): string | null {
  const selected = sortDaysDescending(
    days.filter((day) => selectedDays.has(day.day)),
  );
  if (selected.length === 0) return null;
  const count = selectedTranscriptCount(days, selectedDays);
  const range = formatDayRange(
    selected[selected.length - 1].day,
    selected[0].day,
    today,
  );
  const values = { count: count.toLocaleString("en-US"), range };
  if (selected.length === 1) {
    return t(
      count === 1
        ? "{count} transcript from {range}"
        : "{count} transcripts from {range}",
      values,
    );
  }
  return t(
    count === 1
      ? "{count} transcript from {days} days, {range}"
      : "{count} transcripts from {days} days, {range}",
    { ...values, days: selected.length },
  );
}

export interface PeriodPreset {
  label:
    | "Today"
    | "Yesterday"
    | "Latest day"
    | "Last 7 days"
    | "Last 30 days"
    | "All days";
  days: string[];
}

/**
 * One-click periods that hold transcripts. A period equal to an earlier one is
 * left out, so every choice does something different.
 */
export function periodPresets(
  days: readonly TranscriptDay[],
  today: string,
): PeriodPreset[] {
  const available = sortDaysDescending(days).map((day) => day.day);
  if (available.length === 0) return [];
  const daysBack = (count: number) => {
    const date = new Date(`${today}T12:00:00`);
    date.setDate(date.getDate() - count);
    return localDay(date);
  };
  const newest = available[0];
  const candidates: PeriodPreset[] = [
    { label: "Today", days: available.filter((day) => day === today) },
    {
      label: "Yesterday",
      days: available.filter((day) => day === daysBack(1)),
    },
    ...(newest < daysBack(1)
      ? [{ label: "Latest day" as const, days: [newest] }]
      : []),
    {
      label: "Last 7 days",
      days: available.filter((day) => day > daysBack(7)),
    },
    {
      label: "Last 30 days",
      days: available.filter((day) => day > daysBack(30)),
    },
    { label: "All days", days: available },
  ];
  const seen = new Set<string>();
  return candidates.filter(({ days: covered }) => {
    const id = covered.join();
    if (covered.length === 0 || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export interface ReportComposerGate {
  /** Set while the selected report kind's provider cannot run. */
  providerBlockedReason: string | null;
  selectedTranscriptCount: number;
}

/**
 * Why generation is blocked, or null when it can proceed. Order matters: the
 * most fundamental blocker wins so the user fixes causes before symptoms.
 */
export function reportComposerBlockedReason(
  gate: ReportComposerGate,
): string | null {
  if (gate.providerBlockedReason) {
    return `${gate.providerBlockedReason}.`;
  }
  if (gate.selectedTranscriptCount === 0) {
    return t("Choose at least one day.");
  }
  return null;
}

export function toggleDaySelection(
  selectedDays: ReadonlySet<string>,
  day: string,
): Set<string> {
  const next = new Set(selectedDays);
  if (next.has(day)) {
    next.delete(day);
  } else {
    next.add(day);
  }
  return next;
}

/** Preselects the most recent day so the dialog opens ready to generate. */
export function defaultSelectedDays(
  days: readonly TranscriptDay[],
): Set<string> {
  const newest = sortDaysDescending(days)[0];
  return new Set(newest ? [newest.day] : []);
}
