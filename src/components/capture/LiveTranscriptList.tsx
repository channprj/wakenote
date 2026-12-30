import { AudioLinesIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { EmptyState } from "@/components/ui/empty-state";
import { dayLabel } from "@/lib/day-label";
import { newestLiveTranscriptEntries } from "@/lib/live-transcripts";
import { formatLocalTimestamp } from "@/lib/transcript-history";
import type {
  TranscriptEntry,
  TranscriptEntryStatus,
} from "@/lib/transcript-log";
import { cn } from "@/lib/utils";

const PROGRESS_LABEL: Record<
  Exclude<TranscriptEntryStatus, "final">,
  string
> = {
  listening: "Recording",
  partial: "Live",
  queued: "Refining",
  failed: "Needs review",
};

const PLACEHOLDER: Partial<Record<TranscriptEntryStatus, string>> = {
  listening: "Text appears here",
  failed: "This recording has no transcript yet.",
};

/** Fits the narrow column of compact rows. The tooltip has the whole date. */
const MONTH_DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

const recordedAt = (entry: TranscriptEntry) =>
  formatLocalTimestamp(entry.recorded_at || entry.started_at);

/** Newest first, so words being spoken appear right under the waveform. */
export function LiveTranscriptList({
  entries,
  limit,
  liveActive,
  onSetUpDictation,
}: {
  entries: readonly TranscriptEntry[];
  /** How many rows show. */
  limit: number;
  liveActive: boolean;
  /** Given while dictation is off, so a new user learns that it exists. */
  onSetUpDictation?: () => void;
}) {
  // One row more than the list shows stays closed at the end. The row that a
  // new one pushes out closes as the new one opens, so the page keeps its
  // height and someone at its end keeps their place.
  const rows = newestLiveTranscriptEntries(entries, limit + 1).reverse();
  const visible = rows.slice(0, limit);
  const opened = useRef(false);
  useEffect(() => {
    opened.current = true;
  }, []);

  if (visible.length === 0) {
    return (
      <EmptyState
        icon={AudioLinesIcon}
        title={liveActive ? "Listening for speech" : "No transcripts yet"}
        description={
          liveActive
            ? "What you say appears here."
            : "Start input and speak. The text appears here."
        }
        action={
          !liveActive && onSetUpDictation ? (
            <p className="text-muted-foreground">
              To type by voice in any app,{" "}
              <Button
                type="button"
                variant="link"
                className="h-auto p-0"
                onClick={onSetUpDictation}
              >
                turn on dictation
              </Button>
              .
            </p>
          ) : undefined
        }
      />
    );
  }

  // Animations wait while the window is covered or closed. Every row that came
  // in the meantime would then open at once when the window is back.
  const moves = opened.current && !document.hidden;
  const sources = new Set(visible.map((entry) => entry.source_label));
  const today = formatLocalTimestamp(new Date()).slice(0, 10);
  const showDay = visible.some(
    (entry) => recordedAt(entry).slice(0, 10) !== today,
  );
  return (
    <ol aria-label="Latest transcripts" className="grid">
      {rows.map((entry, index) => (
        <TranscriptRow
          key={
            entry.chunk_id < 0
              ? (entry.audio_path ?? entry.started_at)
              : `${entry.source_key ?? "microphone"}:${entry.chunk_id}:${entry.started_at}`
          }
          entry={entry}
          today={today}
          showDay={showDay}
          showSource={sources.size > 1}
          closed={index >= limit}
          moves={moves}
        />
      ))}
    </ol>
  );
}

function TranscriptRow({
  entry,
  today,
  showDay,
  showSource,
  closed,
  moves,
}: {
  entry: TranscriptEntry;
  today: string;
  /** Some row is from another day, so the column has room for a date. */
  showDay: boolean;
  showSource: boolean;
  closed: boolean;
  /** Whether the row may ease open or closed. */
  moves: boolean;
}) {
  const [entering, setEntering] = useState(
    moves && entry.status === "listening",
  );
  if (closed && entering) setEntering(false);
  const text = entry.text.trim();
  const recorded = recordedAt(entry);
  const day = recorded.slice(0, 10);
  const inProgress = !["final", "failed"].includes(entry.status);
  return (
    <li
      data-status={entry.status}
      data-entering={entering ? "" : undefined}
      data-open={!closed}
      aria-hidden={closed}
      inert={closed}
      // A row that returns takes the place of one that left at once, so it has
      // to be there at once too.
      className={cn(
        "disclosure -mx-3 data-entering:starting:grid-rows-[0fr]",
        !(moves && (closed || entering)) && "transition-none",
      )}
    >
      <div className="min-h-0 overflow-hidden">
        <div
          className={cn(
            "group/row mb-1 flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-accent compact:mb-0 compact:rounded-md compact:py-0.5",
            entering && "animate-row-in",
          )}
        >
          <div className="min-w-0 flex-1 compact:flex">
            <p
              className={cn(
                "flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums compact:h-5 compact:shrink-0 compact:pr-3 compact:whitespace-nowrap",
                !showSource
                  ? "compact:w-24"
                  : showDay
                    ? "compact:w-38"
                    : "compact:w-30",
              )}
            >
              {inProgress ? (
                <span
                  aria-hidden="true"
                  className="size-1.5 shrink-0 animate-pulse-dot rounded-full bg-primary"
                />
              ) : null}
              {entry.status === "final" ? (
                <time dateTime={entry.recorded_at} title={recorded}>
                  {day === today ? null : (
                    <>
                      <span className="compact:hidden">
                        {dayLabel(day, today).title}{" "}
                      </span>
                      <span className="hidden compact:inline">
                        {MONTH_DAY.format(new Date(`${day}T12:00:00`))}{" "}
                      </span>
                    </>
                  )}
                  {recorded.slice(11, 16)}
                </time>
              ) : (
                <span
                  className={cn(entry.status === "failed" && "text-warning")}
                  title={entry.error ?? undefined}
                >
                  {PROGRESS_LABEL[entry.status]}
                </span>
              )}
              {showSource && entry.source_label ? (
                <span className="truncate" title={entry.source_label}>
                  {entry.source_label}
                </span>
              ) : null}
            </p>
            <p
              className={cn(
                "mt-0.5 max-w-[68ch] text-md prose-text transition-colors duration-180 compact:mt-0 compact:max-w-none compact:min-w-0 compact:text-base/5",
                (inProgress || !text) && "text-muted-foreground",
                entry.status === "partial" && text && "text-foreground",
              )}
            >
              {text || PLACEHOLDER[entry.status]}
            </p>
          </div>
          {text ? (
            <CopyButton
              iconOnly
              size="icon-sm"
              text={text}
              label={`Copy transcript from ${recorded.slice(11, 16)}`}
              className="opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100 compact:-my-0.5 compact:size-6 compact:focus-visible:ring-inset"
            />
          ) : null}
        </div>
      </div>
    </li>
  );
}
