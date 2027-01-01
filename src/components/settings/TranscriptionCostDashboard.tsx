import { ChevronRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranscriptionCostSummary } from "@/hooks/use-transcription-cost-details";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import {
  type CostSummary,
  type CostTotals,
  displayedCost,
  formatCostDuration,
  referenceNote,
} from "@/lib/transcription-costs";
import { settingId } from "./setting-id";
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
      summary={data}
      error={error}
      onRefresh={() => void refresh()}
      onDetails={onDetails}
    />
  );
}

export function TranscriptionCostDashboardView({
  summary,
  error,
  onRefresh,
  onDetails,
}: {
  summary: CostSummary | null;
  error: string | null;
  onRefresh: () => void;
  onDetails?: () => void;
}) {
  // The week holds the whole month in its first days; otherwise the month holds
  // the week. Whichever is wider speaks for the other periods too.
  const estimated =
    summary &&
    (summary.week.referenceRequests > summary.month.referenceRequests
      ? referenceNote(summary.week, "This week")
      : referenceNote(summary.month, "This month"));
  return (
    <SettingsGroup
      title="Cloud usage"
      description="Estimates made on this Mac, not an invoice."
      action={
        onDetails ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="-mr-1.5"
            onClick={onDetails}
          >
            {t("View usage")}
            <ChevronRightIcon data-icon="inline-end" />
          </Button>
        ) : null
      }
    >
      <div
        data-setting={settingId("Cloud usage")}
        className="grid grid-cols-3 divide-x outline-none data-[flash=true]:animate-flash"
      >
        <CostPeriod
          label="Today"
          total={summary?.today}
          pending={error === null}
        />
        <CostPeriod
          label="This week"
          total={summary?.week}
          pending={error === null}
        />
        <CostPeriod
          label="This month"
          total={summary?.month}
          pending={error === null}
        />
      </div>
      {estimated ? (
        <p className="px-4 py-2.5 text-xs text-muted-foreground tabular-nums prose-text">
          {estimated}
        </p>
      ) : null}
      {error ? (
        <SettingNotice
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onRefresh}
            >
              {t("Refresh")}
            </Button>
          }
        >
          {backendText(error)}
        </SettingNotice>
      ) : null}
    </SettingsGroup>
  );
}

function CostPeriod({
  label,
  total,
  pending,
}: {
  label: "Today" | "This week" | "This month";
  total: CostTotals | undefined;
  pending: boolean;
}) {
  return (
    <section className="min-w-0 px-4 py-3" aria-label={t(label)}>
      <h3 className="text-xs text-muted-foreground">{t(label)}</h3>
      <p className="mt-0.5 text-lg font-semibold">
        {total ? displayedCost(total) : "—"}
      </p>
      <p className="text-xs text-muted-foreground tabular-nums">
        {!total
          ? pending
            ? t("Loading…")
            : t("Not loaded")
          : total.requests === 0
            ? t("No requests")
            : [
                formatCostDuration(total.duration),
                t(
                  total.requests === 1 ? "{count} request" : "{count} requests",
                  {
                    count: total.requests.toLocaleString("en-US"),
                  },
                ),
              ].join(" · ")}
      </p>
      {total && total.unpriced > 0 ? (
        <p className="text-xs text-muted-foreground tabular-nums">
          {t("{count} without a price", {
            count: total.unpriced.toLocaleString(),
          })}
        </p>
      ) : null}
    </section>
  );
}
