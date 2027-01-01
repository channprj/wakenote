import { CircleAlertIcon, CircleSlashIcon, RotateCcwIcon } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useKeptScroll } from "@/hooks/use-kept-scroll";
import { t } from "@/i18n";
import {
  isActiveLlmReportRun,
  type ReportListEntry,
} from "@/lib/llm-report-runs";
import {
  describeReportSource,
  describeReport,
  explainReportFailure,
  localDay,
  parseReportPeriod,
  type ReportFailure,
} from "@/lib/report-text";
import { cn } from "@/lib/utils";
import type { ReportActions, RunBlockers } from "./actions";
import { Elapsed } from "./Elapsed";
import { ReportMenu } from "./ReportMenu";
import { ReaderPage } from "./ReportReader";
import { passLabel, stageLabel, unfinishedLabel } from "./ReportRow";
import { RunDetails, RunSteps } from "./RunDetails";

export type ReportRunEntry = Extract<ReportListEntry, { report: null }>;

/** A report that is being written, or that never got finished. */
export function ReportRunView({
  entry,
  opening,
  pending,
  hidden,
  blockers,
  actions,
  onBack,
}: {
  entry: ReportRunEntry;
  /** The finished report is about to replace this screen. */
  opening: boolean;
  pending: boolean;
  hidden: boolean;
  blockers: RunBlockers;
  actions: ReportActions;
  onBack: () => void;
}) {
  const { run } = entry;
  const body = useRef<HTMLDivElement>(null);
  useKeptScroll(body, entry.key);
  const active = isActiveLlmReportRun(run);
  const waiting = run.status === "queued";
  const description = [
    describeReport(
      run.kind,
      parseReportPeriod(run.date_range),
      localDay(new Date()),
    ),
    describeReportSource(run),
  ].join(" · ");

  return (
    <ReaderPage
      onBack={onBack}
      bodyRef={body}
      title={active || opening ? unfinishedLabel(run) : description}
      actions={
        <>
          {active ? (
            <Button
              type="button"
              variant="outline"
              disabled={pending || run.status === "stopping"}
              onClick={() => actions.cancel(run.run_id)}
            >
              {t(run.status === "stopping" ? "Canceling" : "Cancel")}
            </Button>
          ) : null}
          <ReportMenu
            size="icon"
            entry={entry}
            hidden={hidden}
            blockers={blockers}
            actions={actions}
          />
        </>
      }
    >
      {active ? (
        <>
          <p className="text-sm text-muted-foreground tabular-nums">
            {description}
          </p>
          <div className="mt-6 flex items-baseline justify-between gap-4">
            <p role="status" className="text-xl font-semibold">
              {stageLabel(run)}
              <span className="font-normal text-muted-foreground">
                {passLabel(run)}
              </span>
            </p>
            {waiting ? null : (
              <span className="text-sm text-muted-foreground">
                <Elapsed since={run.started_at ?? run.created_at} />
              </span>
            )}
          </div>
          {run.progress.length > 0 ? (
            <div className="mt-6">
              <RunSteps events={run.progress} live />
            </div>
          ) : null}
          <p
            className={cn(
              "text-sm text-muted-foreground prose-text",
              waiting ? "mt-2" : "mt-8",
            )}
          >
            {waiting
              ? `${t("It starts when the report before it is done.")} `
              : null}
            {t(
              "You can leave this screen. The report opens from the list when it is ready.",
            )}
          </p>
        </>
      ) : opening ? (
        <p
          role="status"
          className="flex items-center gap-2.5 text-sm text-muted-foreground"
        >
          <Spinner role="presentation" aria-label={undefined} />
          {t("Opening the report")}
        </p>
      ) : (
        <Unfinished
          entry={entry}
          pending={pending}
          blockers={blockers}
          actions={actions}
        />
      )}
    </ReaderPage>
  );
}

function Unfinished({
  entry: { run },
  pending,
  blockers,
  actions,
}: {
  entry: ReportRunEntry;
  pending: boolean;
  blockers: RunBlockers;
  actions: ReportActions;
}) {
  const failed = run.status === "failed";
  const { reason, advice, setup }: ReportFailure = failed
    ? explainReportFailure(run.error)
    : run.status === "cancelled"
      ? {
          reason: t("You canceled this report"),
          advice: t("Nothing was saved. Run it again to start over."),
        }
      : {
          reason: t("The report file is missing"),
          advice: t(
            "It was written, but it is no longer in the reports folder. Run it again to write a new one.",
          ),
        };
  const blocked = blockers[run.kind];
  const Icon = failed ? CircleAlertIcon : CircleSlashIcon;
  return (
    <>
      <div className="flex items-start gap-3">
        <Icon
          aria-hidden="true"
          className={
            failed
              ? "mt-1 size-5 shrink-0 text-destructive"
              : "mt-1 size-5 shrink-0 text-muted-foreground"
          }
        />
        <div className="min-w-0">
          <h2 className="text-xl font-semibold">{reason}</h2>
          <p className="mt-1 text-base text-muted-foreground prose-text">
            {advice}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {blocked ? (
              <p className="basis-full text-sm text-muted-foreground prose-text">
                {blocked.reason}
              </p>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={pending}
                onClick={() => actions.runAgain(run.run_id)}
              >
                <RotateCcwIcon data-icon="inline-start" />
                {t("Run again")}
              </Button>
            )}
            {setup || blocked ? (
              <Button
                type="button"
                size="sm"
                variant={blocked ? "default" : "outline"}
                onClick={actions.openIntegrations}
              >
                {t("Open Integrations")}
              </Button>
            ) : null}
          </div>
        </div>
      </div>
      <div className="mt-10">
        <RunDetails
          report={null}
          run={run}
          onOpenIntegrations={actions.openIntegrations}
        />
      </div>
    </>
  );
}
