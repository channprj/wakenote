import { ChevronLeft, ChevronRight } from "lucide-react";
import { t } from "@/i18n";
import { IconButton } from "./ui/icon-button";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export type HistorySortOrder = "newest" | "oldest";

export function formatLocalDay(date: Date): string {
  if (Number.isNaN(date.getTime())) {
    return formatLocalDay(new Date());
  }

  return [
    date.getFullYear(),
    pad2(date.getMonth() + 1),
    pad2(date.getDate()),
  ].join("-");
}

export function isYearMonthDayLabel(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function parseDay(day: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
}

export function addDays(day: string, count: number): string {
  const date = parseDay(day);
  date.setDate(date.getDate() + count);
  return formatLocalDay(date);
}

export function weekStartFor(day: string): string {
  const date = parseDay(day);
  date.setDate(date.getDate() - date.getDay());
  return formatLocalDay(date);
}

export function previousWeekDisabledReason(
  weekStart: string,
  earliestDay: string,
): string | null {
  if (weekStart <= weekStartFor(earliestDay)) {
    return "Already on the earliest week";
  }
  return null;
}

export function nextWeekDisabledReason(
  weekStart: string,
  todayDay: string,
): string | null {
  if (weekStart >= weekStartFor(todayDay)) {
    return "Already on this week";
  }
  return null;
}

export function DatePagePicker({
  activeDay,
  availableDays,
  todayDay,
  weekStart,
  earliestDay,
  itemLabel,
  onSelectDay,
  onPrevWeek,
  onNextWeek,
}: {
  activeDay: string;
  availableDays: ReadonlySet<string>;
  todayDay: string;
  weekStart: string;
  earliestDay: string;
  itemLabel: "Activity" | "Transcript";
  onSelectDay: (day: string) => void;
  onPrevWeek: () => void;
  onNextWeek: () => void;
}) {
  const previousReason = previousWeekDisabledReason(weekStart, earliestDay);
  const nextReason = nextWeekDisabledReason(weekStart, todayDay);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const itemLabelLower = itemLabel.toLowerCase();
  const transcriptDays = itemLabel === "Transcript";

  return (
    <nav
      data-slot={`${itemLabelLower}-week-picker`}
      className="flex min-w-0 items-center gap-1 narrow:w-full"
      aria-label={t(
        transcriptDays ? "Transcript date pages" : "Activity date pages",
      )}
    >
      <IconButton
        label={t("Previous week")}
        disabled={previousReason !== null}
        onClick={onPrevWeek}
      >
        <ChevronLeft />
      </IconButton>
      <div className="flex min-w-0 gap-0.5 narrow:flex-1">
        {weekDays.map((day, dayOfWeek) => {
          const hasEntries = availableDays.has(day);
          const isToday = day === todayDay;
          const selectable = day <= todayDay && (hasEntries || isToday);

          return (
            <button
              key={day}
              aria-current={activeDay === day ? "page" : undefined}
              aria-label={t(
                transcriptDays
                  ? "Go to {day} transcripts"
                  : "Go to {day} Activity",
                { day },
              )}
              title={day}
              data-day-of-week={dayOfWeek}
              data-has-entries={hasEntries ? "true" : undefined}
              data-today={isToday ? "true" : undefined}
              disabled={!selectable}
              onClick={() => onSelectDay(day)}
              type="button"
              className="group/day flex h-11 w-10 flex-col items-center justify-center rounded-lg compact:h-9 compact:w-9 compact:rounded-md transition-colors narrow:min-w-0 narrow:flex-1 outline-none not-disabled:not-aria-[current=page]:hover:bg-accent focus-visible:ring-3 focus-visible:ring-focus disabled:opacity-40 aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground"
            >
              <span className="text-2xs text-muted-foreground group-aria-[current=page]/day:text-primary-foreground compact:leading-3.5">
                {t(DAY_LABELS[dayOfWeek])}
              </span>
              <span className="text-sm font-semibold tabular-nums group-not-aria-[current=page]/day:group-data-[today=true]/day:text-primary compact:leading-4">
                {Number(day.slice(8))}
              </span>
            </button>
          );
        })}
      </div>
      <IconButton
        label={t("Next week")}
        disabled={nextReason !== null}
        onClick={onNextWeek}
      >
        <ChevronRight />
      </IconButton>
    </nav>
  );
}
