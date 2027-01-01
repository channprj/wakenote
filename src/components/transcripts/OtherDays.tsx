import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { t } from "@/i18n";
import { shortDay } from "@/lib/day-label";
import { findInTranscripts } from "@/lib/transcript-reading";
import type { RecentTranscript } from "@/lib/types";
import { useTranscriptSearch } from "./use-transcript-search";

const SHOWN_DAYS = 3;

/** Whether one text can become the other by typing on, or by one Backspace. */
function isSameWord(left: string, right: string): boolean {
  return (
    left.startsWith(right.slice(0, -1)) || right.startsWith(left.slice(0, -1))
  );
}

/** Leads from a find in one day to the other days with the same words. */
export function OtherDays({
  query,
  day,
  todayDay,
  foundHere,
  visibleByDay,
  reloadingDay = null,
  onOpenDay,
}: {
  query: string;
  day: string;
  todayDay: string;
  /** The open day has a match. */
  foundHere: boolean;
  /** The days that were read, without hidden transcripts. */
  visibleByDay: ReadonlyMap<string, readonly RecentTranscript[]>;
  /** The day that is being fetched from iCloud. It has more to search then. */
  reloadingDay?: string | null;
  onOpenDay: (day: string) => void;
}) {
  const { active, needle, answered, searching, ...search } =
    useTranscriptSearch(query, 0, reloadingDay);
  // Days and counts of another word would read as those of the new one.
  const kept = !searching || isSameWord(needle, answered);
  const found = kept ? search.found : null;
  const [answeredHere, setAnsweredHere] = useState(foundHere);
  if (!searching && answeredHere !== foundHere) setAnsweredHere(foundHere);
  const days = useMemo(() => {
    if (!found) return [];
    const counts = new Map(found.days.map((item) => [item.day, item.count]));
    // Only a day that was read can have changed since the search, for example
    // because a transcript was hidden or moved to the Trash.
    for (const [read, entries] of visibleByDay) {
      counts.set(read, findInTranscripts(entries, answered).length);
    }
    counts.delete(day);
    return [...counts]
      .filter(([, count]) => count > 0)
      .sort(([left], [right]) => right.localeCompare(left));
  }, [found, answered, visibleByDay, day]);
  if (!active) return null;

  const inCloud = found?.in_icloud ?? 0;
  const inCloudNote = t(
    inCloud === 1
      ? "{count} in iCloud was not searched"
      : "{count} in iCloud were not searched",
    { count: inCloud },
  );
  const rest = days.slice(SHOWN_DAYS);
  return (
    <div className="mt-2 flex h-7 items-center gap-1 text-sm text-muted-foreground">
      <span role="status" className="mr-1 shrink-0">
        {days.length > 0
          ? answeredHere
            ? t("Also on")
            : t("Found on")
          : searching
            ? t("Looking through the other days…")
            : search.failed
              ? t("Could not search the other days")
              : inCloud > 0
                ? t("Not on any other day on this Mac")
                : foundHere
                  ? t("Only on this day")
                  : t("Not on any other day")}
      </span>
      {days.slice(0, SHOWN_DAYS).map(([other, count]) => (
        <Button
          key={other}
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onOpenDay(other)}
        >
          {shortDay(other, todayDay)}{" "}
          <span className="text-muted-foreground tabular-nums">{count}</span>
        </Button>
      ))}
      {rest.length > 0 ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="sm" variant="ghost">
              {t(rest.length === 1 ? "{count} more day" : "{count} more days", {
                count: rest.length,
              })}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="max-h-80 min-w-44">
            {rest.map(([other, count]) => (
              <DropdownMenuItem key={other} onSelect={() => onOpenDay(other)}>
                <span className="flex-1">{shortDay(other, todayDay)}</span>{" "}
                <span className="text-muted-foreground tabular-nums">
                  {count}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {inCloud > 0 ? (
        <span
          title={inCloudNote}
          className="ml-auto min-w-0 truncate pl-2 text-xs"
        >
          {inCloudNote}
        </span>
      ) : null}
    </div>
  );
}
