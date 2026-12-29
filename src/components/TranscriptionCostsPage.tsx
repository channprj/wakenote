import {
  ArrowLeftIcon,
  ChartColumnIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { SettingsDisclosure } from "@/components/settings/settings-controls";
import { Page } from "@/components/shell/Page";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { useTranscriptionCostDetails } from "@/hooks/use-transcription-cost-details";
import { formatModelLabel } from "@/lib/models";
import { loadSnapshot } from "@/lib/tauri-client";
import {
  aggregateCosts,
  costDateError,
  costFilters,
  type CostQuery,
  type CostTotals,
  defaultCostQuery,
  displayedCost,
  formatCost,
  formatCostDuration,
  formatCostRange,
  localDateKey,
  plural,
} from "@/lib/transcription-costs";
import type { ModelDescriptor, TranscriptionCostDetails } from "@/lib/types";
import { TranscriptionCostCharts } from "./TranscriptionCostCharts";
import { TranscriptionCostFilters } from "./TranscriptionCostFilters";
import { CostsByModel, CostsByPeriod } from "./TranscriptionCostTables";

type NamedModel = Pick<ModelDescriptor, "id" | "display_name">;

// Kept while the app runs, so coming back shows the same view.
let lastQuery: CostQuery | null = null;

export default function TranscriptionCostsPage({
  onBack,
}: {
  onBack: () => void;
}) {
  const { data, loading, error, refresh } = useTranscriptionCostDetails();
  const [query, setQuery] = useState(() => lastQuery ?? defaultCostQuery());
  // Records hold model ids only. Without the names the ids are still readable.
  const [models, setModels] = useState<NamedModel[]>([]);
  useEffect(() => {
    let disposed = false;
    loadSnapshot()
      .then((snapshot) => {
        if (!disposed) setModels(snapshot.models);
      })
      .catch(() => {});
    return () => {
      disposed = true;
    };
  }, []);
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
          Transcription
        </Button>
      }
      title="Cloud usage"
      actions={
        <IconButton
          label={loading ? "Refreshing usage" : "Refresh usage"}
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
            <AlertTitle>Usage is not up to date</AlertTitle>
            <AlertDescription>
              {error}
              {details ? " These are the last loaded records." : ""}
            </AlertDescription>
          </Alert>
        ) : null}
        {!details ? (
          loading ? (
            <p className="flex items-center justify-center gap-2 py-24 text-sm text-muted-foreground">
              <Spinner />
              Loading usage…
            </p>
          ) : (
            <EmptyState
              icon={ChartColumnIcon}
              title="No usage loaded"
              description="The records on this Mac could not be read."
              action={
                <Button type="button" variant="outline" onClick={onRefresh}>
                  Try again
                </Button>
              }
            />
          )
        ) : rangeError ? null : (
          <>
            {result.entries.length === 0 ? (
              <EmptyState
                icon={ChartColumnIcon}
                title="No cloud usage in this period"
                description={
                  details.entries.length > 0
                    ? "Choose a longer period or all models."
                    : "Transcriptions made by a cloud model appear here. Models on this Mac cost nothing."
                }
                action={
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onQueryChange(defaultCostQuery())}
                  >
                    Reset filters
                  </Button>
                }
              />
            ) : (
              <>
                <Overview
                  total={result.total}
                  period={formatCostRange(filters.start, filters.end)}
                  missingBefore={retentionGap(details, filters.start)}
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
                  key={JSON.stringify(filters)}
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
  const priced = total.requests
    ? Math.round(((total.requests - total.unpriced) / total.requests) * 100)
    : 0;
  return (
    <section aria-label="Totals for the period">
      <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
        <div className="mr-auto">
          <h2 className="text-sm text-muted-foreground">Estimated cost</h2>
          <p className="text-3xl font-semibold tracking-[-0.02em]">
            {displayedCost(total)}
          </p>
          <p className="text-xs text-muted-foreground">{period}</p>
        </div>
        <Stat label="Audio" value={formatCostDuration(total.duration)} />
        <Stat label="Requests" value={total.requests.toLocaleString()} />
        <Stat label="With a price" value={`${priced}%`} />
      </div>
      <ul className="mt-3 flex flex-col gap-1 text-xs text-muted-foreground empty:hidden">
        {total.referenceRequests > 0 ? (
          <li className="prose-text">
            Includes {formatCost(total.referenceCost)} for{" "}
            {plural(total.referenceRequests, "Soniox request")}, estimated from
            audio length.
          </li>
        ) : null}
        {total.unpriced > 0 ? (
          <Warning>
            {plural(total.unpriced, "request")} came without a price, so the
            real cost is higher.
          </Warning>
        ) : null}
        {missingBefore ? (
          <Warning>
            This Mac keeps the latest {entryLimit.toLocaleString()} records.
            Usage before {formatCostRange(missingBefore, missingBefore)} may be
            missing.
          </Warning>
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
      title="About these numbers"
      description="Estimates made on this Mac, not an invoice."
    >
      <ul className="flex list-disc flex-col gap-1.5 py-3 pr-4 pl-8 text-xs text-muted-foreground prose-text marker:text-faint">
        <li>
          Only usage WakeNote recorded on this Mac counts. Check the provider's
          billing page for the final charge.
        </li>
        <li>
          Failed requests that left no record, and other apps, are not included.
          A meeting counts on the day it was last saved.
        </li>
        <li>
          A request without a price is not free. The price per audio hour
          appears only when every request of a model has one.
        </li>
        <li>
          Soniox bills by tokens. Its reference rates are hourly equivalents
          from soniox.com/pricing, checked on November 21, 2026, and the real
          charge can differ.
        </li>
        <li>
          Days follow this Mac's time zone, and weeks start on Monday. The first
          and last week or month can be partial.
        </li>
        <li>
          {plural(details.entries.length, "record")} saved, up to{" "}
          {details.entry_limit.toLocaleString()}
          {oldest
            ? `. The oldest is from ${formatCostRange(oldest, oldest)}`
            : ""}
          .
        </li>
      </ul>
    </SettingsDisclosure>
  );
}
