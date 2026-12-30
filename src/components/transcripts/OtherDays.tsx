import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { shortDay } from "@/lib/day-label";
import { transcriptDay } from "@/lib/transcript-history";
import { useTranscriptSearch } from "./use-transcript-search";

const SEARCH_LIMIT = 200;
const SHOWN_DAYS = 3;

/** Leads from a find in one day to the other days with the same words. */
export function OtherDays({
  query,
  day,
  todayDay,
  foundHere,
  onOpenDay,
}: {
  query: string;
  day: string;
  todayDay: string;
  /** The open day has a match. */
  foundHere: boolean;
  onOpenDay: (day: string) => void;
}) {
  const { active, found, searching } = useTranscriptSearch(query, SEARCH_LIMIT);
  const days = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of found) {
      const other = transcriptDay(entry);
      if (other !== day) counts.set(other, (counts.get(other) ?? 0) + 1);
    }
    return [...counts];
  }, [found, day]);
  if (!active) return null;

  const rest = days.slice(SHOWN_DAYS);
  return (
    <div className="mt-2 flex h-7 items-center gap-1 text-sm text-muted-foreground">
      <span role="status" className="mr-1 shrink-0">
        {days.length > 0
          ? foundHere
            ? "Also on"
            : "Found on"
          : searching
            ? "Looking through the other days…"
            : foundHere
              ? "Only on this day"
              : "Not on any other day"}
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
              {rest.length} more {rest.length === 1 ? "day" : "days"}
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
            {found.length >= SEARCH_LIMIT ? (
              <DropdownMenuLabel>
                Only the newest {SEARCH_LIMIT} matches are listed
              </DropdownMenuLabel>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}
