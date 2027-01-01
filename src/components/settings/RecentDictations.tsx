import { ArrowUpRightIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { IconButton } from "@/components/ui/icon-button";
import { t, translate } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { dayLabel } from "@/lib/day-label";
import { modeName } from "@/lib/output-modes";
import { loadRecentDictations } from "@/lib/tauri-client";
import { formatLocalTimestamp } from "@/lib/transcript-history";
import type {
  AppSnapshot,
  RecentTranscript,
  TypedDictation,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { SettingNotice } from "./SettingNotice";
import { SettingsGroup } from "./settings-controls";

const SHORT_LIST = 5;

function rewrittenAs({ mode, language }: TypedDictation): string | undefined {
  const name = mode && modeName({ name: mode });
  if (!language) return name;
  const values = { language: translate(language) };
  return name
    ? t("{mode}, to {language}", { mode: name, ...values })
    : t("To {language}", values);
}

/** The last few dictations, for copying one again or checking what was typed. */
export function RecentDictations({
  snapshot,
  onOpenHistory,
}: {
  snapshot: AppSnapshot;
  onOpenHistory?: (entry?: RecentTranscript) => void;
}) {
  const saveRoot = snapshot.settings.save_root;
  const [entries, setEntries] = useState<RecentTranscript[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => setEntries(null), [saveRoot]);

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
            aria-label={t("View all dictations")}
            onClick={() => onOpenHistory(entries?.[0])}
          >
            {t("View all")}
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
              {t("Try again")}
            </Button>
          }
        >
          {t("Could not load recent dictations: {error}", {
            error: backendText(error),
          })}
        </SettingNotice>
      ) : null}
      {entries?.length ? (
        <ol aria-label={t("Recent dictations")} className="divide-y">
          {entries.map((entry) => {
            const timestamp = formatLocalTimestamp(entry.recorded_at);
            const open = expanded === entry.transcript_path;
            const time = timestamp.slice(11, 16);
            const { typed } = entry;
            const text = typed?.text ?? entry.text;
            const details = [
              typed && rewrittenAs(typed),
              entry.device_name,
            ].filter(Boolean);
            return (
              <li
                key={entry.transcript_path}
                className="grid grid-cols-[minmax(0,1fr)_auto] pr-3 transition-colors hover:bg-accent"
              >
                <button
                  type="button"
                  aria-expanded={open}
                  title={
                    open
                      ? undefined
                      : t(typed ? "Show what you said" : "Show the full text")
                  }
                  onClick={() =>
                    setExpanded(open ? null : entry.transcript_path)
                  }
                  className="min-w-0 py-2.5 pl-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <span
                    className={cn(
                      "block text-sm prose-text",
                      open ? "whitespace-pre-wrap" : "line-clamp-2",
                    )}
                  >
                    {text}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    <time dateTime={entry.recorded_at} title={timestamp}>
                      {timestamp
                        ? `${dayLabel(timestamp.slice(0, 10), today).title}, ${time}`
                        : entry.recorded_at}
                    </time>
                    {details.map((detail) => ` · ${detail}`).join("")}
                  </span>
                </button>
                <span className="flex items-start gap-0.5 py-2 pl-3">
                  <CopyButton
                    iconOnly
                    label={t("Copy text from {time}", { time })}
                    text={text}
                  />
                  {onOpenHistory ? (
                    <IconButton
                      label={t("View {time} in Transcripts", { time })}
                      onClick={() => onOpenHistory(entry)}
                    >
                      <ArrowUpRightIcon />
                    </IconButton>
                  ) : null}
                </span>
                {open && typed ? (
                  <>
                    <div className="pb-2.5 pl-4">
                      <p className="text-xs text-muted-foreground">
                        {t("You said")}
                      </p>
                      <p className="mt-0.5 text-sm whitespace-pre-wrap text-muted-foreground prose-text">
                        {entry.text}
                      </p>
                    </div>
                    <span className="pb-2 pl-3">
                      <CopyButton
                        iconOnly
                        label={t("Copy what you said at {time}", { time })}
                        text={entry.text}
                      />
                    </span>
                  </>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : error ? null : entries ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">
          {t(
            "No recent dictations. What you dictate appears here, ready to copy.",
          )}
        </p>
      ) : (
        <p role="status" className="px-4 py-3 text-sm text-muted-foreground">
          {t("Loading recent dictations…")}
        </p>
      )}
    </SettingsGroup>
  );
}
