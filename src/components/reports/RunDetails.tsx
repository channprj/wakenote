import type { ReactNode } from "react";
import { SettingsDisclosure } from "@/components/settings/settings-controls";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import {
  formatPeriodExact,
  parseReportPeriod,
  REPORT_STAGE_LABELS,
} from "@/lib/report-text";
import { formatLocalTimestamp } from "@/lib/transcript-history";
import type {
  LlmProgressEvent,
  LlmReportHistoryItem,
  LlmReportRunSnapshot,
} from "@/lib/types";
import { cn } from "@/lib/utils";

function formatNumber(value: number | null): string | null {
  return value == null ? null : value.toLocaleString("en-US");
}

function formatCost(value: number | null): string | null {
  if (value == null) return null;
  return t("{value} credits", { value: value.toFixed(value < 0.01 ? 6 : 4) });
}

/** How a report was made, for the few who look for it. */
export function RunDetails({
  report,
  run,
  onOpenIntegrations,
}: {
  report: LlmReportHistoryItem | null;
  /** The run that wrote the report. Reports from before run history have none. */
  run: LlmReportRunSnapshot | null;
  onOpenIntegrations: () => void;
}) {
  const source = report ?? run;
  if (!source) return null;
  const passes = report ? report.iterations_used : run?.iteration;
  const range = source.date_range;
  const period = parseReportPeriod(range);
  const { usage, success_criteria_met: met } = source;
  return (
    <SettingsDisclosure
      title="Run details"
      description={
        report?.legacy
          ? "Written before WakeNote recorded how reports are made."
          : undefined
      }
    >
      <dl className="grid gap-x-8 gap-y-4 px-4 py-4 sm:grid-cols-3">
        <Fact label={t("Model")} value={source.model} wide />
        <Fact
          label={t("Passes")}
          value={
            passes == null || source.max_iterations == null
              ? null
              : t("{pass} of {total}", {
                  pass: passes,
                  total: source.max_iterations,
                })
          }
        />
        <Fact
          label={t("Period")}
          value={period ? formatPeriodExact(period) : range}
          wide
        />
        {source.meeting ? (
          <Fact label={t("Meeting")} value={source.meeting.title} />
        ) : (
          <Fact
            label={t("Transcripts|count")}
            value={formatNumber(source.selected_count)}
          />
        )}
        {usage ? (
          <>
            <Fact
              label={t("Input tokens")}
              value={formatNumber(usage.prompt_tokens)}
            />
            <Fact
              label={t("Output tokens")}
              value={formatNumber(usage.completion_tokens)}
            />
            <Fact
              label={t("Total tokens")}
              value={formatNumber(usage.total_tokens)}
            />
            <Fact label={t("Provider cost")} value={formatCost(usage.cost)} />
            <Fact
              label={t("API requests")}
              value={formatNumber(usage.request_count)}
            />
          </>
        ) : (
          <Fact label={t("Tokens and cost")} value={null} wide />
        )}
        <Fact
          label={t(report ? "Written" : "Started")}
          value={formatLocalTimestamp(source.created_at)}
        />
        {report ? (
          <Fact label={t("File")} value={report.file_name} full />
        ) : null}
      </dl>

      {met != null || source.quality_feedback ? (
        <Section title={t("Quality check")}>
          <p className="text-sm font-medium">
            {t(
              met === true
                ? "Success criteria met"
                : met === false
                  ? "Success criteria not met"
                  : "Not recorded",
            )}
          </p>
          {source.quality_feedback ? (
            <p className="mt-1 text-sm text-muted-foreground prose-text">
              {source.quality_feedback}
            </p>
          ) : null}
        </Section>
      ) : null}

      {run?.error ? (
        <Section title={t("Error message")}>
          <p className="font-mono text-xs overflow-wrap-anywhere select-text">
            {backendText(run.error)}
          </p>
        </Section>
      ) : null}

      {run && run.progress.length > 0 ? (
        <Section title={t("Steps")}>
          <RunSteps events={run.progress} />
        </Section>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
        <p className="min-w-0 text-sm text-muted-foreground">
          {t(
            source.kind === "summary"
              ? "New summaries use the prompt saved in Integrations."
              : "New detailed reports use the prompt saved in Integrations.",
          )}
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onOpenIntegrations}
        >
          {t("Edit prompt")}
        </Button>
      </div>
    </SettingsDisclosure>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="px-4 py-3.5">
      <h3 className="mb-1.5 text-xs text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Fact({
  label,
  value,
  wide = false,
  full = false,
}: {
  label: string;
  /** Null when the run did not record it. */
  value: string | null;
  wide?: boolean;
  full?: boolean;
}) {
  return (
    <div
      className={cn(
        "min-w-0",
        wide && "sm:col-span-2",
        full && "sm:col-span-3",
      )}
    >
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm tabular-nums overflow-wrap-anywhere select-text">
        {value || t("Not recorded")}
      </dd>
    </div>
  );
}

/** What a run has done so far, oldest first. The last step is the live one. */
export function RunSteps({
  events,
  live = false,
}: {
  events: readonly LlmProgressEvent[];
  live?: boolean;
}) {
  return (
    <ol aria-label={t("Report steps")}>
      {events.map((event, index) => {
        const last = index === events.length - 1;
        return (
          <li
            key={`${event.stage}-${event.iteration}-${index}`}
            className="relative grid grid-cols-[0.5rem_minmax(0,1fr)] gap-x-3.5 pb-4 last:pb-0"
          >
            <span
              aria-hidden="true"
              className={cn(
                "relative z-10 mt-1.5 size-2 rounded-full bg-muted-foreground/50",
                live && last && "animate-pulse-dot bg-primary",
                event.stage === "failed" && "bg-destructive",
              )}
            />
            {last ? null : (
              <span
                aria-hidden="true"
                className="absolute top-3.5 bottom-0 left-[3.5px] w-px bg-border"
              />
            )}
            <div className="min-w-0">
              <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
                <span
                  className={cn(
                    "font-medium",
                    live && !last && "text-muted-foreground",
                  )}
                >
                  {t(REPORT_STAGE_LABELS[event.stage])}
                </span>
                {event.iteration > 0 ? (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {t("Pass {pass} of {total}", {
                      pass: event.iteration,
                      total: event.max_iterations,
                    })}
                  </span>
                ) : null}
              </p>
              {event.detail && event.stage !== "failed" ? (
                <p className="mt-0.5 text-sm text-muted-foreground prose-text">
                  {backendText(event.detail)}
                </p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
