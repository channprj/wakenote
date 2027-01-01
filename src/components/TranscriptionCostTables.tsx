import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useState } from "react";
import { SettingsDisclosure } from "@/components/settings/settings-controls";
import { IconButton } from "@/components/ui/icon-button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { t } from "@/i18n";
import {
  type aggregateCosts,
  type CostGranularity,
  type CostTotals,
  displayedCost,
  formatCost,
  formatCostDuration,
  formatCostRange,
  hourlyCost,
} from "@/lib/transcription-costs";
import { providerColor } from "./TranscriptionCostCharts";

const PAGE_SIZE = 14;
const NUMBER = "text-right tabular-nums";

/** The known cost, and how many requests it leaves out. */
function Cost({ total }: { total: CostTotals }) {
  return (
    <>
      {displayedCost(total)}
      {total.unpriced > 0 && total.pricedEntries > 0 ? (
        <span className="block text-xs text-muted-foreground">
          {t("+ {count} without a price", {
            count: total.unpriced.toLocaleString(),
          })}
        </span>
      ) : null}
    </>
  );
}

export function CostsByModel({
  groups,
  modelLabel,
}: {
  groups: ReturnType<typeof aggregateCosts>["groups"];
  modelLabel: (modelId: string) => string;
}) {
  return (
    <section aria-labelledby="cost-models-title">
      <h2 id="cost-models-title" className="mb-1 text-sm font-semibold">
        {t("By model")}
      </h2>
      <div className="-mx-3">
        <Table tabIndex={0} aria-label={t("Usage by model")}>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>{t("Model")}</TableHead>
              <TableHead className="text-right">{t("Requests")}</TableHead>
              <TableHead className="text-right">{t("Audio")}</TableHead>
              <TableHead className="text-right">
                {t("Per audio hour")}
              </TableHead>
              <TableHead className="text-right">
                {t("Estimated cost")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map((group) => {
              const hourly = hourlyCost(group);
              return (
                <TableRow key={JSON.stringify([group.provider, group.model])}>
                  <TableCell className="whitespace-normal">
                    <span className="flex gap-2.5">
                      <span
                        aria-hidden="true"
                        className="mt-1.5 size-2 shrink-0 rounded-full"
                        style={{ background: providerColor(group.provider) }}
                      />
                      <span className="min-w-0">
                        <span className="block font-medium overflow-wrap-anywhere">
                          {modelLabel(group.model)}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {group.provider}
                          {group.referenceRequests > 0
                            ? ` · ${t("{count} at reference rates", {
                                count: group.referenceRequests.toLocaleString(),
                              })}`
                            : ""}
                        </span>
                      </span>
                    </span>
                  </TableCell>
                  <TableCell className={NUMBER}>
                    {group.requests.toLocaleString()}
                  </TableCell>
                  <TableCell className={NUMBER}>
                    {formatCostDuration(group.duration)}
                  </TableCell>
                  <TableCell className={NUMBER}>
                    {hourly === null ? "—" : formatCost(hourly)}
                  </TableCell>
                  <TableCell className={`${NUMBER} font-medium`}>
                    <Cost total={group} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

const TITLES = {
  day: "Daily values",
  week: "Weekly values",
  month: "Monthly values",
} as const satisfies Record<CostGranularity, string>;

/** Exact numbers behind the chart. Give it a new `key` to go back to page 1. */
interface PeriodProps {
  buckets: ReturnType<typeof aggregateCosts>["buckets"];
  granularity: CostGranularity;
}

/** A new `resetKey` returns to the newest page without folding the table. */
export function CostsByPeriod({
  resetKey,
  ...props
}: PeriodProps & { resetKey: string }) {
  return (
    <SettingsDisclosure
      title={t(TITLES[props.granularity])}
      description={t(
        props.buckets.length === 1
          ? "{count} period, newest first"
          : "{count} periods, newest first",
        { count: props.buckets.length.toLocaleString("en-US") },
      )}
    >
      <PeriodTable key={resetKey} {...props} />
    </SettingsDisclosure>
  );
}

function PeriodTable({ buckets, granularity }: PeriodProps) {
  const [chosenPage, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(buckets.length / PAGE_SIZE));
  const page = Math.min(chosenPage, pages);
  const visible = [...buckets]
    .reverse()
    .slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  return (
    <div>
      <Table tabIndex={0} aria-label={t(TITLES[granularity])}>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-4">{t("Period")}</TableHead>
            <TableHead className="text-right">{t("Requests")}</TableHead>
            <TableHead className="text-right">{t("Audio")}</TableHead>
            <TableHead className="pr-4 text-right">
              {t("Estimated cost")}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((bucket) => (
            <TableRow key={bucket.date}>
              <TableCell className="pl-4 tabular-nums">
                {formatCostRange(bucket.date, bucket.end)}
              </TableCell>
              <TableCell className={NUMBER}>
                {bucket.requests.toLocaleString()}
              </TableCell>
              <TableCell className={NUMBER}>
                {formatCostDuration(bucket.duration)}
              </TableCell>
              <TableCell className={`${NUMBER} pr-4`}>
                <Cost total={bucket} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {pages > 1 ? (
        <div className="flex items-center justify-end gap-1 border-t px-4 py-2">
          <p
            role="status"
            className="mr-2 text-xs text-muted-foreground tabular-nums"
          >
            {t("Page {page} of {pageCount}", { page, pageCount: pages })}
          </p>
          <IconButton
            label={t("Newer periods")}
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeftIcon />
          </IconButton>
          <IconButton
            label={t("Older periods")}
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRightIcon />
          </IconButton>
        </div>
      ) : null}
    </div>
  );
}
