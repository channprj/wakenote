import { memo, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  type BarShapeProps,
  CartesianGrid,
  XAxis,
  YAxis,
} from "recharts";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { EmptyState } from "@/components/ui/empty-state";
import { t, useLanguage } from "@/i18n";
import {
  type aggregateCosts,
  formatCost,
  formatCostDay,
  formatCostDuration,
  formatCostRange,
  formatCostTick,
} from "@/lib/transcription-costs";
import { Segmented } from "./Segmented";

// One color per provider, whatever is filtered.
const PROVIDER_COLORS: Record<string, string> = {
  OpenAI: "var(--chart-1)",
  Soniox: "var(--chart-2)",
  OpenRouter: "var(--chart-3)",
};
const OTHER_COLOR = "var(--chart-4)";

export function providerColor(provider: string): string {
  return Object.hasOwn(PROVIDER_COLORS, provider)
    ? PROVIDER_COLORS[provider]
    : OTHER_COLOR;
}

const METRICS = [
  { value: "cost", label: "Cost", title: "Estimated cost by provider" },
  { value: "cumulative", label: "Running total", title: "Running total" },
  { value: "minutes", label: "Audio", title: "Audio transcribed" },
] as const;
type Metric = (typeof METRICS)[number]["value"];

/** Leaves out providers that cost nothing on that day, but never everything. */
function spentOnly<T extends { value?: unknown }>(items: readonly T[] = []) {
  const spent = items.filter((item) => Number(item.value) > 0);
  return spent.length > 0 ? spent : items.slice(0, 1);
}

const GAP = 2;

interface ChartRow {
  date: string;
  label: string;
  cost: number;
  cumulative: number;
  minutes: number;
  /** Key of the topmost bar with a value, which gets the rounded end. */
  top: string | undefined;
  [series: `provider${number}`]: number;
}

/** A stacked bar with a gap to its neighbor and a rounded end on top only. */
function StackedBar({
  x,
  y,
  width,
  height,
  fill,
  dataKey,
  payload,
}: BarShapeProps & {
  dataKey?: unknown;
  payload?: ChartRow;
}) {
  const left = Number(x);
  const top = Number(y);
  const wide = Number(width);
  const tall = Math.max(0.5, Number(height) - GAP);
  if (!(Number(height) > 0)) return null;
  const radius = payload?.top === dataKey ? Math.min(4, wide / 2, tall) : 0;
  return (
    <path
      fill={fill}
      d={`M${left},${top + tall} v${radius - tall} q0,${-radius} ${radius},${-radius} h${wide - 2 * radius} q${radius},0 ${radius},${radius} v${tall - radius} z`}
    />
  );
}

export const TranscriptionCostCharts = memo(function TranscriptionCostCharts({
  result,
  providers,
}: {
  result: ReturnType<typeof aggregateCosts>;
  providers: string[];
}) {
  const language = useLanguage();
  const [metric, setMetric] = useState<Metric>("cost");
  const series = providers.map((provider, index) => ({
    provider,
    key: `provider${index}` as const,
  }));
  const rows = useMemo(
    () =>
      result.buckets.map((bucket) => {
        const row: ChartRow = {
          date: bucket.date,
          label: formatCostRange(bucket.date, bucket.end),
          cost: bucket.cost,
          cumulative: bucket.cumulative,
          minutes: bucket.duration / 60_000,
          top: undefined,
        };
        providers.forEach((provider, index) => {
          const cost = bucket.providers[provider] ?? 0;
          row[`provider${index}`] = cost;
          if (cost > 0) row.top = `provider${index}`;
        });
        return row;
      }),
    [result.buckets, providers, language],
  );
  const config: ChartConfig = {
    cumulative: { label: t("Running total"), color: "var(--primary)" },
    minutes: { label: t("Audio"), color: "var(--primary)" },
    ...Object.fromEntries(
      series.map(({ provider, key }) => [
        key,
        { label: provider, color: providerColor(provider) },
      ]),
    ),
  };
  const title = t(METRICS.find((choice) => choice.value === metric)!.title);
  const hasPrices = result.total.pricedEntries > 0;
  const money = metric !== "minutes";
  const axes = (
    <>
      <CartesianGrid vertical={false} stroke="var(--border)" />
      <XAxis
        dataKey="date"
        tickLine={false}
        axisLine={false}
        minTickGap={28}
        tickMargin={8}
        tickFormatter={formatCostDay}
      />
      <YAxis
        tickLine={false}
        axisLine={false}
        width={48}
        tickCount={4}
        tickFormatter={(value: number) =>
          money
            ? formatCostTick(value)
            : t("{count}m", { count: Math.round(value) })
        }
      />
      <ChartTooltip
        cursor={{ fill: "var(--accent)" }}
        content={({ active, label, payload }) => (
          <ChartTooltipContent
            active={active}
            label={label}
            payload={spentOnly(payload)}
            className="min-w-44 border-0 bg-popover px-3 py-2 shadow-pop"
            labelFormatter={(_, payload) => (
              <span className="flex justify-between gap-4">
                {payload[0]?.payload?.label}
                {metric === "cost" ? (
                  <span className="tabular-nums">
                    {formatCost(payload[0]?.payload?.cost ?? 0)}
                  </span>
                ) : null}
              </span>
            )}
            formatter={(value, name) => {
              const amount = Number(value);
              if (metric === "cost" && amount === 0) return null;
              const item = config[String(name)];
              return (
                <span className="flex w-full items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="size-2 rounded-full"
                    style={{ background: item?.color }}
                  />
                  <span className="text-muted-foreground">{item?.label}</span>
                  <span className="ml-auto tabular-nums">
                    {money
                      ? formatCost(amount)
                      : formatCostDuration(amount * 60_000)}
                  </span>
                </span>
              );
            }}
          />
        )}
      />
    </>
  );
  const margin = { left: 0, right: 8, top: 8 };

  return (
    <section aria-labelledby="cost-chart-title" className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 id="cost-chart-title" className="text-sm font-semibold">
          {title}
        </h2>
        {metric === "cost" && hasPrices && series.length > 1 ? (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {series.map(({ provider }) => (
              <li key={provider} className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full"
                  style={{ background: providerColor(provider) }}
                />
                {provider}
              </li>
            ))}
          </ul>
        ) : null}
        <Segmented
          className="ml-auto"
          label={t("Chart shows")}
          value={metric}
          options={METRICS.map(({ value, label }) => ({
            value,
            label: t(label),
          }))}
          onChange={setMetric}
        />
      </div>
      {money && !hasPrices ? (
        <EmptyState
          title={t("No prices in this period")}
          description={t(
            "Usage is recorded, but these requests came without a price. Choose Audio to compare usage.",
          )}
        />
      ) : (
        <ChartContainer
          role="group"
          aria-label={t(
            "{title} chart. Use the arrow keys to read each value.",
            { title },
          )}
          config={config}
          className="aspect-auto h-60 w-full"
        >
          {metric === "cumulative" ? (
            <AreaChart accessibilityLayer data={rows} margin={margin}>
              {axes}
              <Area
                type="linear"
                dataKey="cumulative"
                stroke="var(--color-cumulative)"
                strokeWidth={2}
                fill="var(--color-cumulative)"
                fillOpacity={0.1}
                dot={false}
                activeDot={{
                  r: 4,
                  stroke: "var(--background)",
                  strokeWidth: 2,
                }}
                isAnimationActive={false}
              />
            </AreaChart>
          ) : (
            <BarChart accessibilityLayer data={rows} margin={margin}>
              {axes}
              {metric === "minutes" ? (
                <Bar
                  dataKey="minutes"
                  fill="var(--color-minutes)"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={24}
                  isAnimationActive={false}
                />
              ) : (
                series.map(({ key }) => (
                  <Bar
                    key={key}
                    dataKey={key}
                    fill={`var(--color-${key})`}
                    stackId="cost"
                    maxBarSize={24}
                    shape={StackedBar}
                    isAnimationActive={false}
                  />
                ))
              )}
            </BarChart>
          )}
        </ChartContainer>
      )}
    </section>
  );
});
