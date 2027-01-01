import {
  ArrowLeftIcon,
  ChartColumnIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { SettingsDisclosure } from "@/components/settings/settings-controls";
import { Page } from "@/components/shell/Page";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { useTranscriptionCostDetails } from "@/hooks/use-transcription-cost-details";
import { t } from "@/i18n";
import { formatModelLabel } from "@/lib/models";
import {
  aggregateCosts,
  costDateError,
  costFilters,
  type CostQuery,
  type CostTotals,
  defaultCostQuery,
  displayedCost,
  formatCostDuration,
  formatCostRange,
  localDateKey,
  referenceNote,
} from "@/lib/transcription-costs";
import type { ModelDescriptor, TranscriptionCostDetails } from "@/lib/types";
import { TranscriptionCostCharts } from "./TranscriptionCostCharts";
import { TranscriptionCostFilters } from "./TranscriptionCostFilters";
import { CostsByModel, CostsByPeriod } from "./TranscriptionCostTables";

type NamedModel = Pick<ModelDescriptor, "id" | "display_name">;

// Kept while the app runs, so coming back shows the same view.
let lastQuery: CostQuery | null = null;

export default function TranscriptionCostsPage({
  models,
  onBack,
}: {
  /** Records hold model ids only; this names them. */
  models: NamedModel[];
  onBack: () => void;
}) {
  const { data, loading, error, refresh } = useTranscriptionCostDetails();
  const [query, setQuery] = useState(() => lastQuery ?? defaultCostQuery());
  return (
    <TranscriptionCostsView
      details={data}
      models={models}
      loading={loading}
      error={error}
      query={query}
      onQueryChange={(next) => {
        lastQuery = next;
        setQuery(next);
      }}
      onRefresh={() => void refresh()}
      onBack={onBack}
    />
  );
}

export function TranscriptionCostsView({
  details,
  models,
  loading,
  error,
  query,
  onQueryChange,
  onRefresh,
  onBack,
}: {
  details: TranscriptionCostDetails | null;
  models: NamedModel[];
  loading: boolean;
  error: string | null;
  query: CostQuery;
  onQueryChange: (query: CostQuery) => void;
  onRefresh: () => void;
  onBack: () => void;
}) {
  const today = localDateKey(new Date());
  const filters = useMemo(() => costFilters(query, today), [query, today]);
  const entries = details?.entries;
  const result = useMemo(
    () => aggregateCosts(entries ?? [], filters),
    [entries, filters],
  );
  const usedModels = useMemo(() => {
    const used = new Map(
      (entries ?? []).map(({ provider, model_id }) => [
        JSON.stringify([provider, model_id]),
        {
          provider,
          model: model_id,
          label: formatModelLabel(model_id, models),
        },
      ]),
    );
    return [...used.values()].sort(
      (a, b) =>
        a.provider.localeCompare(b.provider) || a.label.localeCompare(b.label),
    );
  }, [entries, models]);
  const chartProviders = useMemo(
    () => [...new Set(result.groups.map((group) => group.provider))].sort(),
    [result],
  );
  const rangeError = costDateError(filters.start, filters.end);
  const missingBefore = details && retentionGap(details, filters.start);

  return (
    <Page
      slot="costs"
      leading={
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="-ml-2"
          onClick={onBack}
        >
          <ArrowLeftIcon data-icon="inline-start" />
          {t("Transcription")}
        </Button>
      }
      title={t("Cloud usage")}
      actions={
        <IconButton
          label={t(loading ? "Refreshing usage" : "Refresh usage")}
          disabled={loading}
          onClick={onRefresh}
        >
          <RefreshCwIcon className={loading ? "animate-spin" : undefined} />
        </IconButton>
      }
      toolbar={
        <TranscriptionCostFilters
          query={query}
          filters={filters}
          today={today}
          usedModels={usedModels}
          rangeError={rangeError}
          onChange={onQueryChange}
        />
      }
    >
      <div className="flex flex-col gap-8">
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>{t("Usage is not up to date")}</AlertTitle>
            <AlertDescription>
              {error}
              {details ? ` ${t("These are the last loaded records.")}` : ""}
            </AlertDescription>
          </Alert>
        ) : null}
        {!details ? (
          loading ? (
            <p className="flex items-center justify-center gap-2 py-24 text-sm text-muted-foreground">
              <Spinner />
              {t("Loading usage…")}
            </p>
          ) : (
            <EmptyState
              icon={ChartColumnIcon}
              title={t("No usage loaded")}
              description={t("The records on this Mac could not be read.")}
              action={
                <Button type="button" variant="outline" onClick={onRefresh}>
                  {t("Try again")}
                </Button>
              }
            />
          )
        ) : rangeError ? null : (
          <>
            {result.entries.length === 0 ? (
              <EmptyState
                icon={ChartColumnIcon}
                title={t("No cloud usage in this period")}
                description={
                  missingBefore
                    ? retentionText(missingBefore, details.entry_limit)
                    : details.entries.length > 0
                      ? t("Choose a longer period or all models.")
                      : t(
                          "Transcriptions made by a cloud model appear here. Models on this Mac cost nothing.",
                        )
                }
                action={
                  details.entries.length > 0 ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => onQueryChange(defaultCostQuery())}
                    >
                      {t("Reset filters")}
                    </Button>
                  ) : null
                }
              />
            ) : (
              <>
                <Overview
                  total={result.total}
                  period={formatCostRange(filters.start, filters.end)}
                  missingBefore={missingBefore}
                  entryLimit={details.entry_limit}
                />
                <TranscriptionCostCharts
                  result={result}
                  providers={chartProviders}
                />
                <CostsByModel
                  groups={result.groups}
                  modelLabel={(id) => formatModelLabel(id, models)}
                />
                <CostsByPeriod
                  resetKey={JSON.stringify(filters)}
                  buckets={result.buckets}
                  granularity={filters.granularity}
                />
              </>
            )}
            <AboutEstimates details={details} />
          </>
        )}
      </div>
    </Page>
  );
}

function oldestDay(details: TranscriptionCostDetails): string | null {
  const oldest = details.entries.reduce<string | null>(
    (value, { recorded_at }) =>
      value === null || recorded_at < value ? recorded_at : value,
    null,
  );
  const date = oldest ? new Date(oldest) : null;
  return date && Number.isFinite(date.getTime()) ? localDateKey(date) : null;
}

/** First day still recorded, when the period reaches into removed records. */
function retentionGap(
  details: TranscriptionCostDetails,
  start: string,
): string | null {
  const oldest = oldestDay(details);
  return oldest &&
    details.entries.length >= details.entry_limit &&
    start <= oldest
    ? oldest
    : null;
}

function retentionText(missingBefore: string, entryLimit: number): string {
  return t(
    "This Mac keeps the latest {limit} records. Usage before {date} may be missing.",
    {
      limit: entryLimit.toLocaleString(),
      date: formatCostRange(missingBefore, missingBefore),
    },
  );
}

function Overview({
  total,
  period,
  missingBefore,
  entryLimit,
}: {
  total: CostTotals;
  period: string;
  missingBefore: string | null;
  entryLimit: number;
}) {
  const estimated = referenceNote(total);
  const priced = total.requests
    ? Math.round(((total.requests - total.unpriced) / total.requests) * 100)
    : 0;
  return (
    <section aria-label={t("Totals for the period")}>
      <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
        <div className="mr-auto">
          <h2 className="text-sm text-muted-foreground">
            {t("Estimated cost")}
          </h2>
          <p className="text-3xl font-semibold tracking-[-0.02em]">
            {displayedCost(total)}
          </p>
          <p className="text-xs text-muted-foreground">{period}</p>
        </div>
        <Stat label={t("Audio")} value={formatCostDuration(total.duration)} />
        <Stat label={t("Requests")} value={total.requests.toLocaleString()} />
        <Stat label={t("With a price")} value={`${priced}%`} />
      </div>
      <ul className="mt-3 flex flex-col gap-1 text-xs text-muted-foreground empty:hidden">
        {estimated ? <li className="prose-text">{estimated}</li> : null}
        {total.unpriced > 0 ? (
          <Warning>
            {t(
              total.unpriced === 1
                ? "{count} request came without a price, so the real cost is higher."
                : "{count} requests came without a price, so the real cost is higher.",
              { count: total.unpriced.toLocaleString("en-US") },
            )}
          </Warning>
        ) : null}
        {missingBefore ? (
          <Warning>{retentionText(missingBefore, entryLimit)}</Warning>
        ) : null}
      </ul>
    </section>
  );
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-1.5">
      <TriangleAlertIcon
        aria-hidden="true"
        className="mt-0.5 size-3.5 shrink-0 text-warning"
      />
      <span className="prose-text">{children}</span>
    </li>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <h3 className="text-xs text-muted-foreground">{label}</h3>
      <p className="text-lg font-semibold">{value}</p>
    </div>
  );
}

function AboutEstimates({ details }: { details: TranscriptionCostDetails }) {
  const oldest = oldestDay(details);
  return (
    <SettingsDisclosure
      title={t("About these numbers")}
      description={t("Estimates made on this Mac, not an invoice.")}
    >
      <ul className="flex list-disc flex-col gap-1.5 py-3 pr-4 pl-8 text-xs text-muted-foreground prose-text marker:text-faint">
        <li>
          {t(
            "Only usage WakeNote recorded on this Mac counts. Check the provider's billing page for the final charge.",
          )}
        </li>
        <li>
          {t(
            "Failed requests that left no record, and other apps, are not included. A meeting counts on the day it was last saved.",
          )}
        </li>
        <li>
          {t(
            "A request without a price is not free. The price per audio hour appears only when every request of a model has one.",
          )}
        </li>
        <li>
          {t(
            "Soniox bills by tokens. Its reference rates are hourly equivalents from soniox.com/pricing, checked on November 21, 2026, and the real charge can differ.",
          )}
        </li>
        <li>
          {t(
            "Days follow this Mac's time zone, and weeks start on Monday. The first and last week or month can be partial.",
          )}
        </li>
        <li>
          {t(
            details.entries.length === 1
              ? "{count} record saved, up to {limit}."
              : "{count} records saved, up to {limit}.",
            {
              count: details.entries.length.toLocaleString("en-US"),
              limit: details.entry_limit.toLocaleString(),
            },
          )}
          {oldest
            ? ` ${t("The oldest is from {date}.", { date: formatCostRange(oldest, oldest) })}`
            : ""}
        </li>
      </ul>
    </SettingsDisclosure>
  );
}
