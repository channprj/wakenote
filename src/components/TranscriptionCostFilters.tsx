import { SlidersHorizontalIcon } from "lucide-react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  chooseCostRange,
  type CostFilters,
  type CostQuery,
  type CostRange,
  SONIOX_REFERENCE_RATES,
} from "@/lib/transcription-costs";
import { Segmented } from "./Segmented";

const RANGES = [
  { value: 7, label: "Last 7 days" },
  { value: 30, label: "Last 30 days" },
  { value: 90, label: "Last 90 days" },
  { value: 365, label: "Last year" },
  { value: "custom", label: "Custom dates" },
] as const satisfies ReadonlyArray<{ value: CostRange; label: string }>;

const GRANULARITIES = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
] as const;

export interface UsedModel {
  provider: string;
  model: string;
  label: string;
}

const choice = (provider: string, model: string) =>
  JSON.stringify([provider, model]);

export function TranscriptionCostFilters({
  query,
  filters,
  today,
  usedModels,
  rangeError,
  onChange,
}: {
  query: CostQuery;
  /** The dates `query` stands for today. */
  filters: CostFilters;
  today: string;
  usedModels: UsedModel[];
  rangeError: string | null;
  onChange: (query: CostQuery) => void;
}) {
  const id = useId();
  const providers = [...new Set(usedModels.map((used) => used.provider))];
  const dateField = (bound: "start" | "end", label: string) => (
    <Input
      type="date"
      aria-label={label}
      className="w-36"
      value={filters[bound]}
      aria-invalid={rangeError !== null}
      aria-describedby={rangeError ? `${id}-error` : undefined}
      onChange={(event) =>
        onChange({ ...query, [bound]: event.currentTarget.value })
      }
    />
  );
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        value={String(query.range)}
        onValueChange={(value) => {
          const range = RANGES.find((item) => String(item.value) === value);
          if (range) onChange(chooseCostRange(query, range.value, today));
        }}
      >
        <SelectTrigger aria-label="Period">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {RANGES.map(({ value, label }) => (
              <SelectItem key={value} value={String(value)}>
                {label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {query.range === "custom" ? (
        <div className="flex items-center gap-1.5">
          {dateField("start", "Start date")}
          <span aria-hidden="true" className="text-muted-foreground">
            –
          </span>
          {dateField("end", "End date")}
        </div>
      ) : null}
      <Select
        value={choice(query.provider, query.model)}
        onValueChange={(value) => {
          const [provider, model] = JSON.parse(value) as [string, string];
          onChange({ ...query, provider, model });
        }}
      >
        <SelectTrigger aria-label="Model" className="max-w-56">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value={choice("all", "all")}>All models</SelectItem>
          </SelectGroup>
          {providers.map((provider) => (
            <SelectGroup key={provider}>
              <SelectLabel>{provider}</SelectLabel>
              <SelectItem value={choice(provider, "all")}>
                All of {provider}
              </SelectItem>
              {usedModels
                .filter((used) => used.provider === provider)
                .map(({ model, label }) => (
                  <SelectItem key={model} value={choice(provider, model)}>
                    {label}
                  </SelectItem>
                ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      <Segmented
        className="ml-auto"
        label="Group usage by"
        value={query.granularity}
        options={GRANULARITIES}
        onChange={(granularity) => onChange({ ...query, granularity })}
      />
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="Estimate options"
            className="relative"
          >
            <SlidersHorizontalIcon />
            {query.includeReferenceEstimates ? null : (
              <span
                aria-hidden="true"
                className="absolute top-1 right-1 size-1.5 rounded-full bg-primary"
              />
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor={`${id}-reference`} className="text-sm font-medium">
              Include Soniox reference estimates
            </label>
            <Switch
              id={`${id}-reference`}
              checked={Boolean(query.includeReferenceEstimates)}
              onCheckedChange={(includeReferenceEstimates) =>
                onChange({ ...query, includeReferenceEstimates })
              }
            />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground prose-text">
            Soniox does not report prices. This estimates them from audio length
            and its published rates: about $
            {SONIOX_REFERENCE_RATES.async.toFixed(2)} per hour for recordings
            and ${SONIOX_REFERENCE_RATES.realtime.toFixed(2)} for live audio.
          </p>
        </PopoverContent>
      </Popover>
      {rangeError ? (
        <p
          id={`${id}-error`}
          role="alert"
          className="basis-full text-sm text-destructive"
        >
          {rangeError}
        </p>
      ) : null}
    </div>
  );
}
