import {
  CircleAlertIcon,
  EyeIcon,
  EyeOffIcon,
  FileTextIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  Settings2Icon,
} from "lucide-react";
import { useCallback, useId, useMemo, useRef } from "react";
import { HiddenToggle } from "@/components/HiddenToggle";
import { Page } from "@/components/shell/Page";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { SelectAll } from "@/components/ui/select-all";
import { SelectionBar } from "@/components/ui/selection-bar";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useFindShortcut } from "@/hooks/use-find-shortcut";
import { useKeptScroll } from "@/hooks/use-kept-scroll";
import { t, useLanguage } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { isComposingKey } from "@/lib/composition";
import { shortcutHint } from "@/lib/primary-modifier";
import { dayLabel } from "@/lib/day-label";
import {
  filterReportEntries,
  isActiveLlmReportRun,
  type ReportListEntry,
} from "@/lib/llm-report-runs";
import { describeReport, localDay, parseReportPeriod } from "@/lib/report-text";
import type { LlmReportKind } from "@/lib/types";
import type { ReportActions, RunBlockers } from "./reports/actions";
import {
  ReportRow,
  type ReportRowProps,
  stageLabel,
  unfinishedLabel,
} from "./reports/ReportRow";
import { useEscape } from "./reports/use-escape";
import type { ReportTitles } from "./reports/use-report-titles";

/** What the list shows. It outlives the list while a report is open. */
export interface ReportListState {
  mode: "visible" | "hidden";
  kind: "all" | LlmReportKind;
  query: string;
  selectedKeys: ReadonlySet<string>;
}

export const INITIAL_LIST_STATE: ReportListState = {
  mode: "visible",
  kind: "all",
  query: "",
  selectedKeys: new Set(),
};

const KINDS = [
  { value: "all", label: "All" },
  { value: "summary", label: "Summaries" },
  { value: "detailed_report", label: "Detailed reports" },
] as const;

const ACTIVE_GROUP = "In progress";

/** Words a row and its heading show, which the entry itself does not hold. */
function shownWords(
  { kind, run, report, createdAt }: ReportListEntry,
  title: string | null,
  today: string,
) {
  const active = run && isActiveLlmReportRun(run);
  const day = dayLabel(localDay(new Date(createdAt)), today);
  return [
    active ? `${unfinishedLabel(run)} ${stageLabel(run)}` : title,
    describeReport(kind, parseReportPeriod((report ?? run)?.date_range), today),
    ...(active ? [t(ACTIVE_GROUP)] : [day.title, day.detail]),
    run?.status === "cancelled" ? t("Canceled") : null,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function matches(
  entry: ReportListEntry,
  title: string | null,
  today: string,
  query: string,
) {
  if (!query.trim()) return true;
  const shown = shownWords(entry, title, today);
  const rest = query
    .trim()
    .split(/\s+/)
    .filter((term) => !shown.includes(term.toLowerCase()));
  return filterReportEntries([entry], rest.join(" ")).length > 0;
}

export function ReportHistoryView({
  visibleEntries,
  hiddenEntries,
  titles,
  state,
  onStateChange,
  loading,
  refreshing,
  error,
  cancellingRunId,
  blockers,
  actions,
  bodyRef,
  onRefresh,
  onNewReport,
  onOpenSettings,
}: {
  visibleEntries: readonly ReportListEntry[];
  hiddenEntries: readonly ReportListEntry[];
  titles: ReportTitles;
  state: ReportListState;
  onStateChange: (
    update: (current: ReportListState) => ReportListState,
  ) => void;
  /** Nothing has loaded yet. Later refreshes keep the list in place. */
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  cancellingRunId: string | null;
  blockers: RunBlockers;
  actions: ReportActions;
  bodyRef: React.RefObject<HTMLDivElement | null>;
  onRefresh: () => void;
  onNewReport: () => void;
  /** Leads to the model, passes, and prompts of reports. */
  onOpenSettings?: () => void;
}) {
  const language = useLanguage();
  const listId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  useFindShortcut(searchRef);
  useKeptScroll(bodyRef, "reports", !loading);
  const { mode, kind, query, selectedKeys } = state;
  const hidden = mode === "hidden";
  const entries = hidden ? hiddenEntries : visibleEntries;
  const today = localDay(new Date());

  const shown = useMemo(
    () =>
      entries.filter(
        (entry) =>
          (kind === "all" || entry.kind === kind) &&
          matches(entry, ownTitle(entry, titles), today, query),
      ),
    [entries, kind, query, titles, today, language],
  );
  const { active, days } = useMemo(() => groupEntries(shown), [shown]);
  const selected = useMemo(
    () => shown.filter((entry) => selectedKeys.has(entry.key)),
    [shown, selectedKeys],
  );

  const patch = useCallback(
    (next: Partial<ReportListState>) =>
      onStateChange((current) => ({ ...current, ...next })),
    [onStateChange],
  );
  const clearSelection = () => patch({ selectedKeys: new Set() });
  const selectAll = () =>
    patch({ selectedKeys: new Set(shown.map((entry) => entry.key)) });
  useEscape(selected.length > 0, clearSelection);

  const orderRef = useRef<string[]>([]);
  orderRef.current = [...active, ...days.flatMap((day) => day.entries)].map(
    (entry) => entry.key,
  );
  const anchorRef = useRef<string | null>(null);
  const toggle = useCallback(
    (key: string, extend: boolean) => {
      const order = orderRef.current;
      const anchor = anchorRef.current;
      const from = extend && anchor ? order.indexOf(anchor) : -1;
      const to = order.indexOf(key);
      const range =
        from < 0
          ? [key]
          : order.slice(Math.min(from, to), Math.max(from, to) + 1);
      anchorRef.current = key;
      onStateChange((current) => {
        const next = new Set(current.selectedKeys);
        const add = !next.has(key);
        for (const item of range) add ? next.add(item) : next.delete(item);
        return { ...current, selectedKeys: next };
      });
    },
    [onStateChange],
  );

  const empty = !loading && visibleEntries.length + hiddenEntries.length === 0;
  const rowProps = (entry: ReportListEntry): ReportRowProps => ({
    entry,
    title: ownTitle(entry, titles),
    today,
    hidden,
    selected: selectedKeys.has(entry.key),
    selecting: selected.length > 0,
    cancelling:
      cancellingRunId !== null && entry.run?.run_id === cancellingRunId,
    blockers,
    actions,
    onToggle: toggle,
  });

  return (
    <Page
      slot="reports"
      title={t("Reports")}
      bodyRef={bodyRef}
      actions={
        <>
          <IconButton
            label={t("Refresh")}
            size="icon"
            disabled={refreshing}
            onClick={onRefresh}
          >
            <RefreshCwIcon
              className={refreshing ? "animate-spin" : undefined}
            />
          </IconButton>
          {onOpenSettings ? (
            <IconButton
              label={t("Report settings")}
              size="icon"
              onClick={onOpenSettings}
            >
              <Settings2Icon />
            </IconButton>
          ) : null}
          {empty ? null : (
            <Button type="button" onClick={onNewReport}>
              <PlusIcon data-icon="inline-start" />
              {t("New report")}
            </Button>
          )}
        </>
      }
      toolbar={
        empty ? null : (
          <div className="flex items-center gap-2 narrow:flex-wrap">
            <Tabs
              className="narrow:max-w-full"
              value={kind}
              onValueChange={(value) =>
                patch({ kind: value as ReportListState["kind"] })
              }
            >
              <TabsList aria-label={t("Report type")}>
                {KINDS.map(({ value, label }) => (
                  <TabsTrigger key={value} value={value} aria-controls={listId}>
                    {t(label)}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <div className="ml-auto flex min-w-0 items-center gap-2 narrow:w-full">
              <HiddenToggle
                mode={mode}
                hiddenCount={hiddenEntries.length}
                onModeChange={(next) =>
                  patch({ mode: next, selectedKeys: new Set() })
                }
              />
              <div className="relative w-56 min-w-0 narrow:flex-1">
                <SearchIcon
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  ref={searchRef}
                  type="search"
                  aria-label={t("Find reports")}
                  placeholder={t("Find reports")}
                  title={t("Title, date, model, or file name")}
                  className="pl-8"
                  value={query}
                  onChange={(event) => patch({ query: event.target.value })}
                  onKeyDown={(event) => {
                    if (isComposingKey(event.nativeEvent)) return;
                    if (event.key !== "Escape" || !query) return;
                    event.preventDefault();
                    patch({ query: "" });
                  }}
                />
                {query === "" ? (
                  <Kbd className="pointer-events-none absolute top-1.5 right-2 narrow:hidden">
                    {shortcutHint("F")}
                  </Kbd>
                ) : null}
              </div>
              <SelectAll
                total={shown.length}
                selected={selected.length}
                onSelectAll={selectAll}
                onClear={clearSelection}
              />
            </div>
          </div>
        )
      }
      floating={
        selected.length > 0 ? (
          <SelectionBar count={selected.length} onClear={clearSelection}>
            {selected.length < shown.length ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={selectAll}
              >
                {t("Select all")}
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() =>
                void actions.setHidden(selected, !hidden).then((done) => {
                  if (done) clearSelection();
                })
              }
            >
              {hidden ? (
                <EyeIcon data-icon="inline-start" />
              ) : (
                <EyeOffIcon data-icon="inline-start" />
              )}
              {t(hidden ? "Restore to list" : "Hide from list")}
            </Button>
          </SelectionBar>
        ) : null
      }
    >
      {error ? (
        <Alert variant="destructive" className="mb-4">
          <CircleAlertIcon />
          <AlertTitle>{t("The report list could not be loaded")}</AlertTitle>
          <AlertDescription>{backendText(error)}</AlertDescription>
          <AlertAction>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={refreshing}
              onClick={onRefresh}
            >
              {t("Try again")}
            </Button>
          </AlertAction>
        </Alert>
      ) : null}

      <div
        id={listId}
        role={empty ? undefined : "tabpanel"}
        aria-label={empty ? undefined : t("Reports")}
      >
        {loading ? (
          <ListSkeleton />
        ) : shown.length === 0 ? (
          error && empty ? null : (
            <EmptyList
              state={state}
              hiddenCount={hiddenEntries.length}
              onShowAll={() => patch({ query: "", kind: "all" })}
              onShowHidden={() => patch({ mode: "hidden" })}
              onNewReport={onNewReport}
            />
          )
        ) : (
          <div className="flex flex-col gap-6 compact:gap-3">
            {active.length > 0 ? (
              <ReportGroup title={t(ACTIVE_GROUP)} detail={null}>
                {active.map((entry) => (
                  <ReportRow key={entry.key} {...rowProps(entry)} />
                ))}
              </ReportGroup>
            ) : null}
            {days.map((day) => (
              <ReportGroup key={day.day} {...dayLabel(day.day, today)}>
                {day.entries.map((entry) => (
                  <ReportRow key={entry.key} {...rowProps(entry)} />
                ))}
              </ReportGroup>
            ))}
          </div>
        )}
      </div>
    </Page>
  );
}

function ownTitle(entry: ReportListEntry, titles: ReportTitles) {
  return entry.report ? (titles.get(entry.report.report_path) ?? null) : null;
}

function groupEntries(entries: readonly ReportListEntry[]) {
  const active: ReportListEntry[] = [];
  const byDay = new Map<string, ReportListEntry[]>();
  // Runs are stamped in UTC and reports in local time, so compare instants.
  const newestFirst = [...entries].sort(
    (left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt),
  );
  for (const entry of newestFirst) {
    if (entry.run && isActiveLlmReportRun(entry.run)) {
      active.push(entry);
      continue;
    }
    const day = localDay(new Date(entry.createdAt));
    const list = byDay.get(day);
    if (list) list.push(entry);
    else byDay.set(day, [entry]);
  }
  return {
    // In the order in which they are written.
    active: active.reverse(),
    days: [...byDay].map(([day, dayEntries]) => ({ day, entries: dayEntries })),
  };
}

function ReportGroup({
  title,
  detail,
  children,
}: {
  title: string;
  detail: string | null;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title}>
      <h2 className="mb-1 flex items-baseline gap-2 text-xs font-medium text-muted-foreground compact:mb-0.5">
        {title}
        {detail ? (
          <span className="font-normal">{detail}</span>
        ) : null}
      </h2>
      <ul>{children}</ul>
    </section>
  );
}

function EmptyList({
  state: { mode, kind, query },
  hiddenCount,
  onShowAll,
  onShowHidden,
  onNewReport,
}: {
  state: ReportListState;
  hiddenCount: number;
  onShowAll: () => void;
  onShowHidden: () => void;
  onNewReport: () => void;
}) {
  if (query.trim() || kind !== "all") {
    return (
      <EmptyState
        icon={query.trim() ? SearchIcon : FileTextIcon}
        title={
          query.trim()
            ? t("Nothing matches “{query}”", { query: query.trim() })
            : t(
                kind === "summary"
                  ? "No summaries here"
                  : "No detailed reports here",
              )
        }
        description={
          query.trim()
            ? t("Try a word from the title, a date, or a model name.")
            : undefined
        }
        action={
          <Button type="button" size="sm" variant="outline" onClick={onShowAll}>
            {t("Show all reports")}
          </Button>
        }
      />
    );
  }
  if (mode === "hidden") {
    return (
      <EmptyState
        icon={EyeOffIcon}
        title={t("No hidden reports")}
        description={t(
          "Hiding a report only takes it off this list. The file stays on disk.",
        )}
      />
    );
  }
  if (hiddenCount > 0) {
    return (
      <EmptyState
        icon={EyeOffIcon}
        title={t("Every report is hidden")}
        action={
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onShowHidden}
          >
            {t("Show {count} hidden", { count: hiddenCount })}
          </Button>
        }
      />
    );
  }
  return (
    <EmptyState
      icon={FileTextIcon}
      title={t("No reports yet")}
      className="min-h-96"
      description={t(
        "Turn a day of transcripts into a short summary or a detailed report.",
      )}
      action={
        <Button type="button" onClick={onNewReport}>
          <PlusIcon data-icon="inline-start" />
          {t("New report")}
        </Button>
      }
    />
  );
}

function ListSkeleton() {
  return (
    <div
      role="status"
      aria-label={t("Loading reports")}
      className="grid gap-5 pt-1 compact:gap-4"
    >
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="grid gap-2">
          <Skeleton className="h-3.5 w-2/5" />
          <Skeleton className="h-3 w-1/4 compact:hidden" />
        </div>
      ))}
    </div>
  );
}
