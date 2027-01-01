import { AudioLinesIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { EmptyState } from "@/components/ui/empty-state";
import { formatDate, t, translate, tx } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { dayLabel } from "@/lib/day-label";
import { newestLiveTranscriptEntries } from "@/lib/live-transcripts";
import { formatLocalTimestamp } from "@/lib/transcript-history";
import type {
  TranscriptEntry,
  TranscriptEntryStatus,
} from "@/lib/transcript-log";
import { cn } from "@/lib/utils";

const PROGRESS_LABEL = {
  listening: "Recording|now",
  partial: "Live",
  queued: "Refining",
  failed: "Needs review",
} as const satisfies Record<Exclude<TranscriptEntryStatus, "final">, string>;

const PLACEHOLDER = {
  listening: "Text appears here",
  failed: "This recording has no transcript yet.",
} as const satisfies Partial<Record<TranscriptEntryStatus, string>>;

/** Fits the narrow column of compact rows. The tooltip has the whole date. */
const MONTH_DAY = { month: "short", day: "numeric" } as const;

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
        title={liveActive ? t("Listening for speech") : t("No transcripts yet")}
        description={
          liveActive
            ? t("What you say appears here.")
            : t("Start input and speak. The text appears here.")
        }
        action={
          !liveActive && onSetUpDictation ? (
            <p className="text-muted-foreground">
              {tx("To type by voice in any app, {link}.", {
                link: (
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto p-0"
                    onClick={onSetUpDictation}
                  >
                    {t("turn on dictation")}
                  </Button>
                ),
              })}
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
    <ol aria-label={t("Latest transcripts")} className="grid">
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
          <div className="min-w-0 flex-1 columns:flex">
            <p
              className={cn(
                "flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums columns:h-5 columns:shrink-0 columns:pr-3 columns:whitespace-nowrap",
                !showSource
                  ? "columns:w-28"
                  : showDay
                    ? "columns:w-45"
                    : "columns:w-35",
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
                      <span className="columns:hidden">
                        {dayLabel(day, today).title}{" "}
                      </span>
                      <span className="hidden columns:inline">
                        {formatDate(
                          new Date(`${day}T12:00:00`),
                          MONTH_DAY,
                        )}{" "}
                      </span>
                    </>
                  )}
                  {recorded.slice(11, 16)}
                </time>
              ) : (
                <span
                  className={cn(entry.status === "failed" && "text-warning")}
                  title={entry.error ? backendText(entry.error) : undefined}
                >
                  {t(PROGRESS_LABEL[entry.status])}
                </span>
              )}
              {showSource && entry.source_label ? (
                <span
                  className="truncate"
                  title={translate(entry.source_label)}
                >
                  {translate(entry.source_label)}
                </span>
              ) : null}
            </p>
            <p
              className={cn(
                "mt-0.5 max-w-[68ch] text-md prose-text transition-colors duration-180 columns:mt-0 compact:max-w-none columns:min-w-0 compact:text-sm/5",
                (inProgress || !text) && "text-muted-foreground",
                entry.status === "partial" && text && "text-foreground",
              )}
            >
              {text ||
                (entry.status === "listening" || entry.status === "failed"
                  ? t(PLACEHOLDER[entry.status])
                  : null)}
            </p>
          </div>
          {text ? (
            <CopyButton
              iconOnly
              size="icon-sm"
              text={text}
              label={t("Copy transcript from {time}", {
                time: recorded.slice(11, 16),
              })}
              className="opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100 compact:-my-1 compact:size-target compact:focus-visible:ring-inset"
            />
          ) : null}
        </div>
      </div>
    </li>
  );
}
