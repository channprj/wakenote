import { ListFilterIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { t } from "@/i18n";
import {
  ACTIVITY_KIND_LABELS,
  ACTIVITY_STATUS_LABELS,
  type ActivityFilters,
  type ActivityOrder,
  type ActivityStatusFilter,
  type ActivityView,
  DEFAULT_ACTIVITY_FILTERS,
} from "@/lib/activity-queue";

const STATUS_ORDER: ActivityStatusFilter[] = [
  "all",
  "hide_successful",
  "issues",
  "resolved",
  "pending",
  "running",
  "completed",
  "failed",
  "cancelled",
  "skipped",
];

const ORDER_LABELS = {
  newest: "Newest first",
  oldest: "Oldest first",
} as const satisfies Record<ActivityOrder, string>;

/** The two views, the filter popover, and one chip per active filter. */
export function ActivityFilterBar({
  view,
  attentionCount,
  filters,
  order,
  models,
  listId,
  onView,
  onFilters,
  onOrder,
  onClear,
  children,
}: {
  view: ActivityView;
  attentionCount: number;
  filters: ActivityFilters;
  order: ActivityOrder;
  /** Models that appear in the queue. */
  models: Array<{ id: string; label: string }>;
  /** The element that shows the chosen view. */
  listId: string;
  onView: (view: ActivityView) => void;
  onFilters: (patch: Partial<ActivityFilters>) => void;
  onOrder: (order: ActivityOrder) => void;
  onClear: () => void;
  /** Ends the row, after the filters. */
  children?: ReactNode;
}) {
  const chips = [
    filters.kind !== "all" && {
      label: t(ACTIVITY_KIND_LABELS[filters.kind]),
      clear: () => onFilters({ kind: DEFAULT_ACTIVITY_FILTERS.kind }),
    },
    filters.status !== "all" && {
      label: t(ACTIVITY_STATUS_LABELS[filters.status]),
      clear: () => onFilters({ status: DEFAULT_ACTIVITY_FILTERS.status }),
    },
    filters.modelId !== "all" && {
      label:
        models.find((model) => model.id === filters.modelId)?.label ??
        filters.modelId,
      clear: () => onFilters({ modelId: DEFAULT_ACTIVITY_FILTERS.modelId }),
    },
    order !== "newest" && {
      label: t(ORDER_LABELS[order]),
      clear: () => onOrder("newest"),
    },
  ].filter((chip) => chip !== false);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <Tabs
        value={view}
        onValueChange={(next) => onView(next as ActivityView)}
        className="shrink-0 narrow:max-w-full narrow:shrink"
      >
        <TabsList aria-label={t("Activity view")}>
          <TabsTrigger value="all" aria-controls={listId}>
            {t("All")}
          </TabsTrigger>
          <TabsTrigger value="attention" aria-controls={listId}>
            {t("Needs attention")}
            {attentionCount > 0 ? (
              <span className="text-xs tabular-nums">{attentionCount}</span>
            ) : null}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <Popover>
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost">
            <ListFilterIcon data-icon="inline-start" />
            {t("Filters")}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" aria-label={t("Activity filters")}>
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2.5">
            <FilterSelect
              title={t("Type")}
              label={t("Filter by transcription type")}
              value={filters.kind}
              onValueChange={(kind) =>
                onFilters({ kind: kind as ActivityFilters["kind"] })
              }
            >
              <SelectItem value="all">{t("All types")}</SelectItem>
              {Object.entries(ACTIVITY_KIND_LABELS).map(([kind, label]) => (
                <SelectItem key={kind} value={kind}>
                  {t(label)}
                </SelectItem>
              ))}
            </FilterSelect>
            <FilterSelect
              title={t("Status")}
              label={t("Filter by status")}
              value={filters.status}
              onValueChange={(status) =>
                onFilters({ status: status as ActivityStatusFilter })
              }
            >
              {STATUS_ORDER.map((status) => (
                <SelectItem key={status} value={status}>
                  {t(ACTIVITY_STATUS_LABELS[status])}
                </SelectItem>
              ))}
            </FilterSelect>
            <FilterSelect
              title={t("Model")}
              label={t("Filter by AI model")}
              value={filters.modelId}
              onValueChange={(modelId) => onFilters({ modelId })}
            >
              <SelectItem value="all">{t("All models")}</SelectItem>
              {models.map((model) => (
                <SelectItem key={model.id} value={model.id}>
                  {model.label}
                </SelectItem>
              ))}
            </FilterSelect>
            <FilterSelect
              title={t("Order")}
              label={t("Activity order")}
              value={order}
              onValueChange={(next) => onOrder(next as ActivityOrder)}
            >
              <SelectItem value="newest">{t(ORDER_LABELS.newest)}</SelectItem>
              <SelectItem value="oldest">{t(ORDER_LABELS.oldest)}</SelectItem>
            </FilterSelect>
          </div>
        </PopoverContent>
      </Popover>
      {chips.map((chip) => (
        <Button
          key={chip.label}
          type="button"
          size="sm"
          variant="secondary"
          aria-label={t("Remove filter: {label}", { label: chip.label })}
          title={chip.label}
          onClick={chip.clear}
          // Chips share the line and truncate, so what ends it stays on it.
          className="max-w-48 min-w-0 shrink animate-row-in min-[901px]:max-w-max min-[901px]:grow min-[901px]:basis-20"
        >
          <span className="max-w-38 truncate">{chip.label}</span>
          <XIcon data-icon="inline-end" />
        </Button>
      ))}
      {chips.length > 1 ? (
        <Button type="button" size="sm" variant="ghost" onClick={onClear}>
          {t("Clear all")}
        </Button>
      ) : null}
      {children}
    </div>
  );
}

function FilterSelect({
  title,
  label,
  value,
  onValueChange,
  children,
}: {
  title: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <>
      <span aria-hidden="true" className="text-muted-foreground">
        {title}
      </span>
      <Select value={value} onValueChange={onValueChange}>
        <SelectTrigger aria-label={label} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>{children}</SelectContent>
      </Select>
    </>
  );
}
