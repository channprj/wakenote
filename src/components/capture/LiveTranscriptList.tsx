import { AudioLinesIcon } from "lucide-react";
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
  listening: "Listening",
  partial: "Live",
  queued: "Refining",
  failed: "Needs review",
};

const PLACEHOLDER: Partial<Record<TranscriptEntryStatus, string>> = {
  listening: "Waiting for speech",
  failed: "This recording has no transcript yet.",
};

/** Newest first, so words being spoken appear right under the waveform. */
export function LiveTranscriptList({
  entries,
  liveActive,
}: {
  entries: readonly TranscriptEntry[];
  liveActive: boolean;
}) {
  const visible = newestLiveTranscriptEntries(entries).reverse();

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
      />
    );
  }

  const sources = new Set(visible.map((entry) => entry.source_label));
  return (
    <ol aria-label="Latest transcripts" className="grid gap-1">
      {visible.map((entry) => (
        <TranscriptRow
          key={
            entry.chunk_id < 0
              ? (entry.audio_path ?? entry.started_at)
              : `${entry.source_key ?? "microphone"}:${entry.chunk_id}:${entry.started_at}`
          }
          entry={entry}
          showSource={sources.size > 1}
        />
      ))}
    </ol>
  );
}

function TranscriptRow({
  entry,
  showSource,
}: {
  entry: TranscriptEntry;
  showSource: boolean;
}) {
  const text = entry.text.trim();
  const recorded = formatLocalTimestamp(entry.recorded_at || entry.started_at);
  const day = recorded.slice(0, 10);
  const today = formatLocalTimestamp(new Date()).slice(0, 10);
  const inProgress = !["final", "failed"].includes(entry.status);
  return (
    <li
      data-status={entry.status}
      className={cn(
        "group/row -mx-3 flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-accent",
        entry.status === "listening" && "animate-row-in",
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
          {inProgress ? (
            <span
              aria-hidden="true"
              className="size-1.5 shrink-0 animate-pulse-dot rounded-full bg-primary"
            />
          ) : null}
          {entry.status === "final" ? (
            <time dateTime={entry.recorded_at} title={recorded}>
              {day === today ? null : `${dayLabel(day, today).title} `}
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
            <span className="truncate">{entry.source_label}</span>
          ) : null}
        </p>
        <p
          className={cn(
            "mt-0.5 max-w-[68ch] text-md prose-text transition-colors duration-180",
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
          className="opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100"
        />
      ) : null}
    </li>
  );
}
