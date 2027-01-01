import { locale, t } from "@/i18n";
import { formatLocalTimestamp } from "./transcript-history";
import type { LlmProgressStage, LlmReportKind, ReportMeeting } from "./types";

const DAY_MS = 86_400_000;

export function reportKindLabel(kind: LlmReportKind): string {
  return t(kind === "summary" ? "Summary" : "Detailed report");
}

/** Headings that name a part of a report rather than the report itself. */
const SECTION_NAME =
  /^(?:(?:one[- ]line|executive|detailed|transcript)?\s*(?:summary|report)|overview|context|background|(?:한\s*줄|핵심|전체|상세)?\s*(?:요약|보고서)|개요|배경)$/i;
const LEAD_LABEL =
  /^(?:one[- ]line summary|summary|한\s*줄\s*요약|요약)\s*(?::|：|—|–|-)\s*/i;
/** Lines that repeat the prompt's facts, such as "Date range: ...". */
const FACT_LINE =
  /^(?:date range|period|date|selected transcripts|transcripts|model|대상 기간|기간|날짜|일시|트랜스크립트|선택된? 트랜스크립트|모델)(?:\s*[:：]|\s+\d)/i;

function plainText(line: string): string {
  return line
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:>\s*)*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)?/, "")
    .replace(/^\[[ x]\]\s+/i, "")
    .replace(/\\?(\*\*|__|\*|~~|`)/g, (mark) =>
      mark.startsWith("\\") ? mark.slice(1) : "",
    )
    .replace(/\\([\\`*_{}[\]()#+\-.!~|>])/g, "$1")
    // The times of the passages that a meeting's report rests on.
    .replace(/\s*\[\d+:\d{2}(?::\d{2})?\]/g, "")
    .trim();
}

/**
 * What a report is about, read from its Markdown: its own title, or else its
 * first sentence, which prompts ask to be a one-line summary.
 */
export function reportTitle(markdown: string): string | null {
  let first = true;
  let fenced = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    const isRule = /^\s*(?:[-*_]\s*){3,}$/.test(line);
    const text = plainText(line);
    if (fenced || isRule || !text || /^\s*\|/.test(line)) continue;
    const isHeading = /^\s{0,3}#{1,6}\s/.test(line);
    const name = text.replace(/[\s:：.]+$/, "");
    if (isHeading) {
      if (first && !SECTION_NAME.test(name)) return name;
      first = false;
      continue;
    }
    first = false;
    if (SECTION_NAME.test(name) || FACT_LINE.test(text)) continue;
    return text.replace(LEAD_LABEL, "") || null;
  }
  return null;
}

/** A local `YYYY-MM-DD` day. */
export function localDay(date: Date): string {
  return formatLocalTimestamp(date).slice(0, 10);
}

export interface ReportPeriod {
  startDay: string;
  endDay: string;
  /** Exact times, when the report recorded them. */
  start: Date | null;
  end: Date | null;
}

/** Reads a recorded range: one or two timestamps or days. */
export function parseReportPeriod(
  range: string | null | undefined,
): ReportPeriod | null {
  const found = range?.match(/\d{4}-\d{2}-\d{2}(?:T[^\s~]+)?/g);
  if (!found) return null;
  const read = (value: string) => {
    if (!value.includes("T")) return { day: value, at: null };
    const at = new Date(value);
    return Number.isNaN(at.getTime())
      ? { day: value.slice(0, 10), at: null }
      : { day: localDay(at), at };
  };
  const start = read(found[0]);
  const end = read(found[found.length - 1]);
  return {
    startDay: start.day,
    endDay: end.day,
    start: start.at,
    end: end.at,
  };
}

/** "today", "yesterday", "Dec 28", or "Dec 28 – 29". */
export function formatDayRange(
  startDay: string,
  endDay: string,
  today: string,
): string {
  const [start, end, now] = [startDay, endDay, today].map(
    (day) => new Date(`${day}T12:00:00`),
  );
  if (startDay === endDay) {
    const daysAgo = Math.round((now.getTime() - end.getTime()) / DAY_MS);
    if (daysAgo === 0) return t("today");
    if (daysAgo === 1) return t("yesterday");
  }
  const thisYear =
    start.getFullYear() === now.getFullYear() &&
    end.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat(locale(), {
    month: "short",
    day: "numeric",
    ...(thisYear ? {} : { year: "numeric" }),
  }).formatRange(start, end);
}

export function formatPeriodExact(period: ReportPeriod): string {
  const timed = period.start && period.end;
  return new Intl.DateTimeFormat(locale(), {
    dateStyle: "medium",
    ...(timed ? { timeStyle: "short", hourCycle: "h23" } : {}),
  }).formatRange(
    period.start ?? new Date(`${period.startDay}T12:00:00`),
    period.end ?? new Date(`${period.endDay}T12:00:00`),
  );
}

/** "Summary of Dec 28 – 29". */
export function describeReport(
  kind: LlmReportKind,
  period: ReportPeriod | null,
  today: string,
): string {
  if (!period) return reportKindLabel(kind);
  const range = formatDayRange(period.startDay, period.endDay, today);
  return t(
    kind === "summary" ? "Summary of {range}" : "Detailed report of {range}",
    { range },
  );
}

export function countTranscripts(count: number): string {
  return t(count === 1 ? "{count} transcript" : "{count} transcripts", {
    count: count.toLocaleString("en-US"),
  });
}

/** What a report was written from: `Weekly design sync` or `4 transcripts`. */
export function describeReportSource(source: {
  meeting?: ReportMeeting | null;
  selected_count: number | null;
}): string | null {
  if (source.meeting) return source.meeting.title;
  return source.selected_count === null
    ? null
    : countTranscripts(source.selected_count);
}

export function formatTimeOfDay(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : new Intl.DateTimeFormat(locale(), {
        timeStyle: "short",
        hourCycle: "h23",
      }).format(date);
}

export const REPORT_STAGE_LABELS = {
  preparing: "Preparing transcripts",
  generating: "Writing the draft",
  evaluating: "Checking quality",
  refining: "Improving the draft",
  saving: "Saving",
  completed: "Finished",
  max_iterations_reached: "Stopped at the pass limit",
  stopped_early: "Stopped early, draft kept",
  failed: "Failed",
  cancelled: "Canceled",
} as const satisfies Record<LlmProgressStage, string>;

export interface ReportFailure {
  reason: string;
  advice: string;
  /** The fix is made in Integrations. */
  setup?: boolean;
}

/** One text for each provider, since a translated name cannot fill a gap. */
const PROVIDER_FAILURES = {
  key: {
    chat: "The chat server rejected the API key",
    openrouter: "OpenRouter rejected the API key",
    other: "The provider rejected the API key",
  },
  credits: {
    chat: "The chat server account is out of credits",
    openrouter: "The OpenRouter account is out of credits",
    other: "The provider account is out of credits",
  },
  model: {
    chat: "The chat server does not offer this model",
    openrouter: "OpenRouter does not offer this model",
    other: "The provider does not offer this model",
  },
  limit: {
    chat: "The chat server is limiting requests",
    openrouter: "OpenRouter is limiting requests",
    other: "The provider is limiting requests",
  },
  server: {
    chat: "The chat server had a problem on its side",
    openrouter: "OpenRouter had a problem on its side",
    other: "The provider had a problem on its side",
  },
  network: {
    chat: "The chat server could not be reached",
    openrouter: "OpenRouter could not be reached",
    other: "The provider could not be reached",
  },
  incomplete: {
    chat: "The chat server stopped before the report was complete",
    openrouter: "OpenRouter stopped before the report was complete",
    other: "The provider stopped before the report was complete",
  },
} as const;

/** Turns a recorded run error into what happened and what to do about it. */
export function explainReportFailure(error: string | null): ReportFailure {
  const provider = /^Chat endpoint/.test(error ?? "")
    ? "chat"
    : /^OpenRouter/.test(error ?? "")
      ? "openrouter"
      : "other";
  const status = Number(error?.match(/(?:HTTP|returned) (\d{3})/)?.[1]);
  if (status === 401 || status === 403) {
    return {
      reason: t(PROVIDER_FAILURES.key[provider]),
      advice: t("Check the key in Integrations, then run the report again."),
      setup: true,
    };
  }
  if (status === 402) {
    return {
      reason: t(PROVIDER_FAILURES.credits[provider]),
      advice: t("Add credits, then run the report again."),
    };
  }
  if (status === 404) {
    return {
      reason: t(PROVIDER_FAILURES.model[provider]),
      advice: t(
        "Choose another model in Integrations, then start a new report.",
      ),
      setup: true,
    };
  }
  if (status === 429) {
    return {
      reason: t(PROVIDER_FAILURES.limit[provider]),
      advice: t("Wait a minute, then run the report again."),
    };
  }
  if (status >= 500) {
    return {
      reason: t(PROVIDER_FAILURES.server[provider]),
      advice: t("Wait a minute, then run the report again."),
    };
  }
  if (error && /check the server and connection/i.test(error)) {
    return {
      reason: t(PROVIDER_FAILURES.network[provider]),
      advice: t("Check your connection, then run the report again."),
    };
  }
  if (error && /in Settings → Integrations/.test(error)) {
    return {
      reason: t("No provider was set up when its turn came"),
      advice: t("Set one up in Integrations, then run the report again."),
      setup: true,
    };
  }
  if (error && /meeting was deleted/i.test(error)) {
    return {
      reason: t("The meeting was deleted before its turn came"),
      advice: t("Run the report again to write it anyway."),
    };
  }
  if (error && /incomplete or filtered/i.test(error)) {
    return {
      reason: t(PROVIDER_FAILURES.incomplete[provider]),
      advice: t("Run it again, or cover a shorter period."),
    };
  }
  if (error && /interrupted|closed/i.test(error)) {
    return {
      reason: t("WakeNote closed before the report was finished"),
      advice: t("Run the report again to start over."),
    };
  }
  return {
    reason: t("The report could not be finished"),
    advice: t("Run it again. The error message is in Run details."),
  };
}
