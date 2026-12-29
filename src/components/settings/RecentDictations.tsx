import { ArrowUpRightIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { IconButton } from "@/components/ui/icon-button";
import { dayLabel } from "@/lib/day-label";
import { loadRecentDictations } from "@/lib/tauri-client";
import { formatLocalTimestamp } from "@/lib/transcript-history";
import type { AppSnapshot, RecentTranscript } from "@/lib/types";
import { cn } from "@/lib/utils";
import { SettingNotice } from "./SettingNotice";
import { SettingsGroup } from "./settings-controls";

const SHORT_LIST = 5;

/** The last few dictations, for copying one again or checking what was typed. */
export function RecentDictations({
  snapshot,
  onOpenHistory,
}: {
  snapshot: AppSnapshot;
  onOpenHistory?: (entry?: RecentTranscript) => void;
}) {
  const saveRoot = snapshot.settings.save_root;
  const [entries, setEntries] = useState<RecentTranscript[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => setEntries([]), [saveRoot]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void loadRecentDictations(SHORT_LIST)
      .then(
        (next) => {
          if (!active) return;
          setEntries(next);
          setError(null);
        },
        (cause) => {
          if (active) {
            setError(cause instanceof Error ? cause.message : String(cause));
          }
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [saveRoot, snapshot.recent_transcripts, attempt]);

  const today = formatLocalTimestamp(new Date()).slice(0, 10);

  return (
    <SettingsGroup
      title="Recent dictations"
      action={
        onOpenHistory ? (
          <Button
            size="sm"
            variant="ghost"
            aria-label="View all dictations"
            onClick={() => onOpenHistory(entries[0])}
          >
            View all
          </Button>
        ) : undefined
      }
    >
      {error ? (
        <SettingNotice
          action={
            <Button
              size="sm"
              variant="outline"
              disabled={loading}
              onClick={() => setAttempt((value) => value + 1)}
            >
              Try again
            </Button>
          }
        >
          Could not load recent dictations: {error}
        </SettingNotice>
      ) : null}
      {entries.length > 0 ? (
        <ol aria-label="Recent dictations" className="divide-y">
          {entries.map((entry) => {
            const timestamp = formatLocalTimestamp(entry.recorded_at);
            const open = expanded === entry.transcript_path;
            const time = timestamp.slice(11, 16);
            return (
              <li
                key={entry.transcript_path}
                className="flex items-start pr-3 transition-colors hover:bg-accent"
              >
                <button
                  type="button"
                  aria-expanded={open}
                  title={open ? undefined : "Show the full text"}
                  onClick={() =>
                    setExpanded(open ? null : entry.transcript_path)
                  }
                  className="min-w-0 flex-1 py-2.5 pl-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <span
                    className={cn(
                      "block text-sm prose-text",
                      open ? "whitespace-pre-wrap" : "line-clamp-2",
                    )}
                  >
                    {entry.text}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    <time dateTime={entry.recorded_at} title={timestamp}>
                      {timestamp
                        ? `${dayLabel(timestamp.slice(0, 10), today).title}, ${time}`
                        : entry.recorded_at}
                    </time>
                    {entry.device_name ? ` · ${entry.device_name}` : null}
                  </span>
                </button>
                <span className="flex shrink-0 gap-0.5 py-2 pl-3">
                  <CopyButton
                    iconOnly
                    label={`Copy text from ${time}`}
                    text={entry.text}
                  />
                  {onOpenHistory ? (
                    <IconButton
                      label={`View ${time} in Transcripts`}
                      onClick={() => onOpenHistory(entry)}
                    >
                      <ArrowUpRightIcon />
                    </IconButton>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ol>
      ) : loading ? (
        <p role="status" className="px-4 py-3 text-sm text-muted-foreground">
          Loading recent dictations…
        </p>
      ) : error ? null : (
        <p className="px-4 py-3 text-sm text-muted-foreground">
          No recent dictations. What you dictate appears here, ready to copy.
        </p>
      )}
    </SettingsGroup>
  );
}
