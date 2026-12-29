import {
  CircleAlertIcon,
  CircleSlashIcon,
  EyeIcon,
  EyeOffIcon,
  FileTextIcon,
  ScrollTextIcon,
} from "lucide-react";
import { memo } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { IconButton } from "@/components/ui/icon-button";
import {
  isActiveLlmReportRun,
  type ReportListEntry,
} from "@/lib/llm-report-runs";
import {
  countTranscripts,
  describeReport,
  explainReportFailure,
  formatDayRange,
  formatTimeOfDay,
  parseReportPeriod,
  REPORT_STAGE_LABELS,
} from "@/lib/report-text";
import { formatLocalTimestamp } from "@/lib/transcript-history";
import type { LlmReportRunSnapshot } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { ReportActions, RunBlockers } from "./actions";
import { Elapsed } from "./Elapsed";
import { ReportMenu } from "./ReportMenu";

const REVEAL =
  "opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100 group-has-aria-expanded/row:opacity-100";
const CONCEAL =
  "transition-opacity group-hover/row:opacity-0 group-focus-within/row:opacity-0 group-has-aria-expanded/row:opacity-0";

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
    const { run, report } = entry;
    const active = run && isActiveLlmReportRun(run);
    const period = parseReportPeriod((report ?? run)?.date_range);
    const description = describeReport(entry.kind, period, today);
    const title = active ? writingLabel(entry.kind) : (ownTitle ?? description);
    const count = (report ?? run)?.selected_count;
    const facts = [
      !active && ownTitle ? description : null,
      active && period
        ? formatDayRange(period.startDay, period.endDay, today)
        : null,
      count == null ? null : countTranscripts(count),
    ].filter(Boolean);

    return (
      <li
        data-slot="report-row"
        data-key={entry.key}
        data-selected={selected}
        className="group/row relative -mx-3 flex min-h-14 items-center gap-3 rounded-lg px-3 py-2 transition-colors select-none hover:bg-accent data-[selected=true]:bg-primary/10"
      >
        <span className="grid size-5 shrink-0 place-items-center text-muted-foreground *:col-start-1 *:row-start-1 [&_svg]:size-4">
          <span className={selecting ? "opacity-0" : CONCEAL}>
            <EntryIcon entry={entry} />
          </span>
          <Checkbox
            checked={selected}
            aria-label={`Select ${title}`}
            onClick={(event) => onToggle(entry.key, event.shiftKey)}
            className={cn(
              "relative z-10 after:absolute after:-inset-2",
              !selecting && REVEAL,
            )}
          />
        </span>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            data-slot="report-open"
            title={title}
            onClick={() => actions.open(entry.key)}
            className="block w-full truncate text-left text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
          >
            {title}
          </button>
          <p className="truncate text-xs text-muted-foreground tabular-nums">
            {active ? (
              <>
                <span className="text-primary">{stageLabel(run)}</span>
                {passLabel(run)}
              </>
            ) : run ? (
              <RunOutcome run={run} />
            ) : null}
            {run && facts.length > 0 ? " · " : null}
            {facts.join(" · ")}
          </p>
        </div>

        {active ? (
          <div className="relative z-10 flex shrink-0 items-center gap-1.5">
            <span className="mr-1.5 text-xs text-muted-foreground">
              <Elapsed since={run.started_at ?? run.created_at} />
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={cancelling || run.status === "stopping"}
              onClick={() => actions.cancel(run.run_id)}
            >
              {run.status === "stopping" ? "Canceling" : "Cancel"}
            </Button>
            <ReportMenu
              label={`More actions for ${title}`}
              entry={entry}
              hidden={hidden}
              blockers={blockers}
              actions={actions}
            />
          </div>
        ) : (
          <div className="grid shrink-0 items-center justify-items-end *:col-start-1 *:row-start-1">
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
                label={
                  hidden
                    ? `Restore ${title} to the list`
                    : `Hide ${title} from the list`
                }
                tooltip={hidden ? "Restore to list" : "Hide from list"}
                onClick={() => void actions.setHidden([entry], !hidden)}
              >
                {hidden ? <EyeIcon /> : <EyeOffIcon />}
              </IconButton>
              <ReportMenu
                label={`More actions for ${title}`}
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

export function writingLabel(kind: ReportListEntry["kind"]): string {
  return kind === "summary" ? "Writing a summary" : "Writing a detailed report";
}

export function stageLabel(run: LlmReportRunSnapshot): string {
  if (run.status === "stopping") return "Canceling";
  if (run.status === "queued" || !run.stage) return "Waiting to start";
  return REPORT_STAGE_LABELS[run.stage];
}

export function passLabel(run: LlmReportRunSnapshot): string {
  return run.iteration > 0
    ? ` · Pass ${run.iteration} of ${run.max_iterations}`
    : "";
}

function EntryIcon({ entry }: { entry: ReportListEntry }) {
  const status = entry.run?.status;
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
    <ScrollTextIcon aria-hidden="true" />
  );
}

function RunOutcome({ run }: { run: LlmReportRunSnapshot }) {
  if (run.status === "failed") {
    return (
      <>
        <span className="font-medium text-destructive">Failed</span>
        {" · "}
        {explainReportFailure(run.error).reason}
      </>
    );
  }
  return run.status === "cancelled" ? "Canceled" : "Finished";
}
