import {
  BookTextIcon,
  CircleAlertIcon,
  CircleSlashIcon,
  ClockIcon,
  EyeIcon,
  EyeOffIcon,
  FileTextIcon,
} from "lucide-react";
import { memo } from "react";
import {
  Dot,
  LIST_ROW,
  ROW_ACTIONS,
  ROW_AMOUNT,
  ROW_COLUMNS,
  ROW_DETAILS,
  ROW_TEXT,
  ROW_TITLE,
  ROW_TRUNCATE,
} from "@/components/meetings/MeetingRow";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { IconButton } from "@/components/ui/icon-button";
import { t, useLanguage } from "@/i18n";
import {
  isActiveLlmReportRun,
  type ReportListEntry,
} from "@/lib/llm-report-runs";
import {
  describeReportSource,
  describeReport,
  explainReportFailure,
  formatDayRange,
  formatTimeOfDay,
  parseReportPeriod,
  REPORT_STAGE_LABELS,
  reportKindLabel,
} from "@/lib/report-text";
import { formatLocalTimestamp } from "@/lib/transcript-history";
import type { LlmReportRunSnapshot } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { ReportActions, RunBlockers } from "./actions";
import { Elapsed } from "./Elapsed";
import { ReportMenu } from "./ReportMenu";

const REVEAL =
  "opacity-0 transition-opacity group-hover/row:opacity-100 group-has-focus-visible/row:opacity-100 group-has-aria-expanded/row:opacity-100";
const CONCEAL =
  "transition-opacity group-hover/row:opacity-0 group-has-focus-visible/row:opacity-0 group-has-aria-expanded/row:opacity-0";

export interface ReportRowProps {
  entry: ReportListEntry;
  /** What the report is about, once its text has been read. */
  title: string | null;
  today: string;
  hidden: boolean;
  selected: boolean;
  /** Something is selected, so every row shows its checkbox. */
  selecting: boolean;
  cancelling: boolean;
  blockers: RunBlockers;
  actions: ReportActions;
  onToggle: (entryKey: string, extend: boolean) => void;
}

/** One report: what it is about, what it covers, and when it was written. */
export const ReportRow = memo(
  function ReportRow({
    entry,
    title: ownTitle,
    today,
    hidden,
    selected,
    selecting,
    cancelling,
    blockers,
    actions,
    onToggle,
  }: ReportRowProps) {
    useLanguage();
    const { run, report } = entry;
    const active = run && isActiveLlmReportRun(run);
    const period = parseReportPeriod((report ?? run)?.date_range);
    const description = describeReport(entry.kind, period, today);
    const source = report ?? run;
    // Several can wait at once, so the title says what each one covers and the
    // line below only what is left to say.
    const waitingFor = run?.status === "queued" ? run : null;
    const title = waitingFor
      ? waitingFor.meeting
        ? t(
            entry.kind === "summary"
              ? "Summary of {title}"
              : "Detailed report of {title}",
            { title: waitingFor.meeting.title },
          )
        : description
      : active
        ? unfinishedLabel(run)
        : (ownTitle ?? description);
    const madeFrom =
      source && !waitingFor?.meeting ? describeReportSource(source) : null;
    // A title of its own leaves what it covers to the details.
    const covers = !active && ownTitle ? description : null;
    const days =
      active && period && (!waitingFor || waitingFor.meeting)
        ? formatDayRange(period.startDay, period.endDay, today)
        : null;

    return (
      <li
        data-slot="report-row"
        data-key={entry.key}
        data-selected={selected || undefined}
        className={cn(LIST_ROW, "select-none")}
      >
        <span className="grid size-4 shrink-0 place-items-center text-muted-foreground *:col-start-1 *:row-start-1 [&_svg]:size-4">
          <span className={selecting ? "opacity-0" : CONCEAL}>
            <EntryIcon entry={entry} />
          </span>
          <Checkbox
            checked={selected}
            aria-label={t("Select {title}", { title })}
            onClick={(event) => onToggle(entry.key, event.shiftKey)}
            className={cn(
              "relative z-10 after:absolute after:-inset-2",
              !selecting && REVEAL,
            )}
          />
        </span>

        <div className={ROW_TEXT}>
          <button
            type="button"
            data-slot="report-open"
            title={title}
            onClick={() => actions.open(entry.key)}
            className={cn(
              "block w-full truncate text-left text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-3 focus-visible:after:ring-focus",
              ROW_TITLE,
            )}
          >
            {title}
          </button>
          {active ? (
            <p className={ROW_DETAILS}>
              <span className={waitingFor ? undefined : "text-primary"}>
                {stageLabel(run)}
              </span>
              {passLabel(run)}
              {days ? ` · ${days}` : null}
              {madeFrom ? ` · ${madeFrom}` : null}
            </p>
          ) : (
            <p className={cn(ROW_DETAILS, ROW_COLUMNS)}>
              {run ? (
                <span className={cn("compact:order-1", ROW_TRUNCATE)}>
                  <RunOutcome run={run} />
                </span>
              ) : null}
              {run && (covers || madeFrom) ? <Dot /> : null}
              {covers ? (
                <span className={cn("compact:order-2", ROW_TRUNCATE)}>
                  {covers}
                </span>
              ) : null}
              {covers && madeFrom ? <Dot /> : null}
              {/* A count is a column, kept when empty. A meeting title is not
                  one: it needs more room, and an empty column follows it. */}
              <span
                className={cn(
                  "compact:order-3",
                  source?.meeting
                    ? ROW_TRUNCATE
                    : cn("compact:truncate", ROW_AMOUNT),
                )}
              >
                {madeFrom}
              </span>
              {source?.meeting ? (
                <span className={cn("compact:order-4", ROW_AMOUNT)} />
              ) : null}
            </p>
          )}
        </div>

        {active ? (
          <div className="relative z-10 flex shrink-0 items-center gap-1.5">
            {run.status === "queued" ? null : (
              <span className="mr-1.5 text-xs text-muted-foreground">
                <Elapsed since={run.started_at ?? run.created_at} />
              </span>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={cancelling || run.status === "stopping"}
              onClick={() => actions.cancel(run.run_id)}
            >
              {t(run.status === "stopping" ? "Canceling" : "Cancel")}
            </Button>
            <ReportMenu
              label={t("More actions for {title}", { title })}
              entry={entry}
              hidden={hidden}
              blockers={blockers}
              actions={actions}
            />
          </div>
        ) : (
          <div
            className={cn(
              "grid shrink-0 items-center justify-items-end *:col-start-1 *:row-start-1",
              ROW_ACTIONS,
            )}
          >
            <time
              dateTime={entry.createdAt}
              title={formatLocalTimestamp(entry.createdAt)}
              className={cn(
                "text-xs text-muted-foreground tabular-nums",
                CONCEAL,
              )}
            >
              {formatTimeOfDay(entry.createdAt)}
            </time>
            <div className={cn("z-10 -mr-1.5 flex items-center", REVEAL)}>
              <IconButton
                label={t(
                  hidden
                    ? "Restore {title} to the list"
                    : "Hide {title} from the list",
                  { title },
                )}
                tooltip={t(hidden ? "Restore to list" : "Hide from list")}
                onClick={() => void actions.setHidden([entry], !hidden)}
              >
                {hidden ? <EyeIcon /> : <EyeOffIcon />}
              </IconButton>
              <ReportMenu
                label={t("More actions for {title}", { title })}
                entry={entry}
                hidden={hidden}
                blockers={blockers}
                actions={actions}
              />
            </div>
          </div>
        )}
      </li>
    );
  },
  // Every run event rebuilds the entries; only a changed one needs a render.
  ({ entry: a, ...before }, { entry: b, ...after }) =>
    a.key === b.key &&
    a.run === b.run &&
    a.report === b.report &&
    a.sourceRun === b.sourceRun &&
    (Object.keys(before) as (keyof typeof before)[]).every(
      (name) => before[name] === after[name],
    ),
);

/** Names a report that has not ended yet. */
export function unfinishedLabel({
  kind,
  status,
}: Pick<LlmReportRunSnapshot, "kind" | "status">): string {
  if (status === "queued") return reportKindLabel(kind);
  return t(
    kind === "summary" ? "Writing a summary" : "Writing a detailed report",
  );
}

export function stageLabel(run: LlmReportRunSnapshot): string {
  if (run.status === "stopping") return t("Canceling");
  if (run.status === "queued") return t("Waiting");
  return t(REPORT_STAGE_LABELS[run.stage ?? "preparing"]);
}

export function passLabel(run: LlmReportRunSnapshot): string {
  if (run.iteration <= 0) return "";
  const values = { pass: run.iteration, total: run.max_iterations };
  return ` · ${t("Pass {pass} of {total}", values)}`;
}

function EntryIcon({ entry }: { entry: ReportListEntry }) {
  const status = entry.run?.status;
  if (status === "queued") return <ClockIcon aria-hidden="true" />;
  if (entry.run && isActiveLlmReportRun(entry.run)) {
    return (
      <span
        aria-hidden="true"
        className="block size-3.5 animate-spin rounded-full border-2 border-primary/25 border-t-primary"
      />
    );
  }
  if (status === "failed") {
    return <CircleAlertIcon aria-hidden="true" className="text-destructive" />;
  }
  if (status === "cancelled") return <CircleSlashIcon aria-hidden="true" />;
  return entry.kind === "summary" ? (
    <FileTextIcon aria-hidden="true" />
  ) : (
    <BookTextIcon aria-hidden="true" />
  );
}

function RunOutcome({ run }: { run: LlmReportRunSnapshot }) {
  if (run.status === "failed") {
    return (
      <>
        <span className="font-medium text-destructive">{t("Failed")}</span>
        {" · "}
        {explainReportFailure(run.error).reason}
      </>
    );
  }
  return t(run.status === "cancelled" ? "Canceled" : "Finished");
}
