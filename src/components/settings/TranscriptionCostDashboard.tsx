import { ChevronRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranscriptionCostSummary } from "@/hooks/use-transcription-cost-details";
import {
  formatCost,
  formatCostDuration,
  plural,
} from "@/lib/transcription-costs";
import type {
  TranscriptionCostPeriod,
  TranscriptionCostSnapshot,
} from "@/lib/types";
import { SettingNotice } from "./SettingNotice";
import { SettingsGroup } from "./settings-controls";

export function TranscriptionCostDashboard({
  onDetails,
}: {
  onDetails?: () => void;
}) {
  const { data, error, refresh } = useTranscriptionCostSummary();
  return (
    <TranscriptionCostDashboardView
      snapshot={data}
      error={error}
      onRefresh={() => void refresh()}
      onDetails={onDetails}
    />
  );
}

export function TranscriptionCostDashboardView({
  snapshot,
  error,
  onRefresh,
  onDetails,
}: {
  snapshot: TranscriptionCostSnapshot | null;
  error: string | null;
  onRefresh: () => void;
  onDetails?: () => void;
}) {
  return (
    <SettingsGroup
      title="Cloud usage"
      description={
        snapshot?.disclosure ?? "What cloud transcription has cost, estimated."
      }
      action={
        onDetails ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="-mr-1.5"
            onClick={onDetails}
          >
            View usage
            <ChevronRightIcon data-icon="inline-end" />
          </Button>
        ) : null
      }
    >
      <div className="grid grid-cols-3 divide-x">
        <CostPeriod
          label="Today"
          period={snapshot?.today}
          pending={error === null}
        />
        <CostPeriod
          label="This week"
          period={snapshot?.week}
          pending={error === null}
        />
        <CostPeriod
          label="This month"
          period={snapshot?.month}
          pending={error === null}
        />
      </div>
      {error ? (
        <SettingNotice
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onRefresh}
            >
              Refresh
            </Button>
          }
        >
          {error}
        </SettingNotice>
      ) : null}
    </SettingsGroup>
  );
}

function CostPeriod({
  label,
  period,
  pending,
}: {
  label: string;
  period: TranscriptionCostPeriod | undefined;
  pending: boolean;
}) {
  return (
    <section className="min-w-0 px-4 py-3" aria-label={label}>
      <h3 className="text-xs text-muted-foreground">{label}</h3>
      <p className="mt-0.5 text-lg font-semibold">
        {period ? formatCost(period.estimated_cost_usd) : "—"}
      </p>
      <p className="text-xs text-muted-foreground tabular-nums">
        {!period
          ? pending
            ? "Loading…"
            : "Not loaded"
          : period.request_count === 0
            ? "No requests"
            : [
                formatCostDuration(period.audio_duration_ms),
                plural(period.request_count, "request"),
              ].join(" · ")}
      </p>
      {period && period.unpriced_request_count > 0 ? (
        <p className="text-xs text-muted-foreground tabular-nums">
          {period.unpriced_request_count.toLocaleString()} without a price
        </p>
      ) : null}
    </section>
  );
}
