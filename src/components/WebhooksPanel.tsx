import {
  CircleAlertIcon,
  RefreshCwIcon,
  RotateCwIcon,
  Settings2Icon,
  WebhookIcon,
} from "lucide-react";
import {
  memo,
  type ReactNode,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { Page } from "@/components/shell/Page";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { SelectAll } from "@/components/ui/select-all";
import { SelectionBar } from "@/components/ui/selection-bar";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useKeptScroll } from "@/hooks/use-kept-scroll";
import { t, useLanguage } from "@/i18n";
import { dayLabel } from "@/lib/day-label";
import { formatLocalTimestamp } from "@/lib/transcript-history";
import type { LiveTranscriptionWebhookSettings } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  canRetryWebhook,
  type WebhookFilter,
  type WebhookHistoryEntry,
  webhookFailed,
  webhookReason,
} from "@/lib/webhook-history";
import { Pager } from "./activity/Pager";
import { useRowSelection } from "./activity/use-row-selection";
import { useWebhookHistory } from "./activity/use-webhook-history";
import { WebhookRow } from "./activity/WebhookRow";
import { startInView } from "./meetings/passage";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "needs_retry", label: "Failed" },
  { id: "in_progress", label: "In progress" },
  { id: "succeeded", label: "Delivered" },
  { id: "cancelled", label: "Canceled" },
] as const satisfies ReadonlyArray<{ id: WebhookFilter; label: string }>;

/** What the page showed last, for the next visit while the app runs. */
let lastView: { filter: WebhookFilter; page: number } = {
  filter: "all",
  page: 1,
};

/** Keeps the screen still while the app renders for other reasons. */
export function WebhooksPanel({
  settings,
  onOpenSettings,
}: {
  settings: LiveTranscriptionWebhookSettings;
  onOpenSettings: () => void;
}) {
  const latest = useRef(onOpenSettings);
  latest.current = onOpenSettings;
  const openSettings = useCallback(() => latest.current(), []);
  return <WebhooksScreen settings={settings} onOpenSettings={openSettings} />;
}

const WebhooksScreen = memo(function WebhooksScreen({
  settings,
  onOpenSettings,
}: {
  settings: LiveTranscriptionWebhookSettings;
  onOpenSettings: () => void;
}) {
  useLanguage();
  const listId = useId();
  const [filter, setFilter] = useState(lastView.filter);
  const [page, setPage] = useState(lastView.page);
  const [openId, setOpenId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const { data, entries, counts, failed, stale, retrying, refresh, retry } =
    useWebhookHistory(page, filter, settings);
  const loaded = data !== null;
  useKeptScroll(bodyRef, "webhooks", loaded);
  useLayoutEffect(() => {
    if (loaded && bodyRef.current) startInView(bodyRef.current, "li");
  }, [loaded]);

  const canRetryAny = settings.enabled && !data?.storage_warning;
  const retryColumn = canRetryAny && entries.some(webhookFailed);
  const retryableIds = useMemo(
    () =>
      canRetryAny && !stale
        ? entries.filter(canRetryWebhook).map((entry) => entry.event_id)
        : [],
    [canRetryAny, entries, stale],
  );
  const retryable = useMemo(() => new Set(retryableIds), [retryableIds]);
  const selection = useRowSelection(retryableIds, retryableIds);
  const { toggle: toggleSelected, clear: clearSelection } = selection;
  const busy = retrying.size > 0;

  const send = useCallback(
    async (ids: readonly string[]) => {
      try {
        const result = await retry(ids);
        if (!result) return;
        clearSelection();
        const queued = t(
          result.queued_ids.length === 1
            ? "{count} request queued for retry."
            : "{count} requests queued for retry.",
          { count: result.queued_ids.length },
        );
        if (result.skipped.length === 0) {
          // The rows show it; only a screen reader needs the words.
          setAnnouncement(queued);
          return;
        }
        const reasons = new Set(
          result.skipped.map((item) => webhookReason(item.reason)),
        );
        toast.warning(queued, {
          description: `${t("{count} skipped.", { count: result.skipped.length })} ${[...reasons].join(" ")}`,
        });
      } catch {
        toast.error(t("The requests could not be sent again"), {
          description: t("Try again in a moment."),
        });
      }
    },
    [clearSelection, retry],
  );
  const retryOne = useCallback((id: string) => void send([id]), [send]);
  const toggleOpen = useCallback(
    (id: string) => setOpenId((current) => (current === id ? null : id)),
    [],
  );

  const show = (nextFilter: WebhookFilter, nextPage: number) => {
    lastView = { filter: nextFilter, page: nextPage };
    setFilter(nextFilter);
    setPage(nextPage);
    setOpenId(null);
    setAnnouncement("");
    clearSelection();
    bodyRef.current?.scrollTo?.({ top: 0 });
  };
  const refreshNow = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  const total = counts
    ? Object.values(counts).reduce((sum, count) => sum + count, 0)
    : 0;
  const tabCounts: Record<WebhookFilter, number> = {
    all: total,
    needs_retry: (counts?.failed ?? 0) + (counts?.dropped ?? 0),
    in_progress:
      (counts?.queued ?? 0) + (counts?.sending ?? 0) + (counts?.retrying ?? 0),
    succeeded: counts?.succeeded ?? 0,
    cancelled: counts?.cancelled ?? 0,
  };
  const today = formatLocalTimestamp(new Date()).slice(0, 10);
  const setUp = !settings.enabled && total === 0;
  // Without any delivery there are no filters to choose from.
  const emptyFilter = total === 0 ? "all" : filter;

  const row = (entry: WebhookHistoryEntry) => (
    <WebhookRow
      key={entry.event_id}
      entry={entry}
      retryable={retryable.has(entry.event_id)}
      retryColumn={retryColumn}
      busy={busy}
      retrying={retrying.has(entry.event_id)}
      selected={selection.picked.has(entry.event_id)}
      selecting={selection.selectedIds.length > 0}
      open={openId === entry.event_id}
      onToggleOpen={toggleOpen}
      onToggleSelected={toggleSelected}
      onRetry={retryOne}
    />
  );

  return (
    <Page
      slot="webhooks"
      title={t("Webhooks")}
      bodyRef={bodyRef}
      meta={
        <span className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              settings.enabled ? "bg-success" : "bg-faint",
            )}
          />
          <span className="truncate">
            {settings.enabled
              ? t("On · {host}", { host: endpointHost(settings.endpoint_url) })
              : t("Off")}
          </span>
        </span>
      }
      actions={
        setUp ? null : (
          <>
            <IconButton
              label={t("Refresh")}
              size="icon"
              disabled={refreshing || busy}
              onClick={() => void refreshNow()}
            >
              <RefreshCwIcon className={cn(refreshing && "animate-spin")} />
            </IconButton>
            <Button type="button" variant="outline" onClick={onOpenSettings}>
              <Settings2Icon data-icon="inline-start" />
              {t(settings.enabled ? "Webhook settings" : "Set up webhook")}
            </Button>
          </>
        )
      }
      toolbar={
        total > 0 ? (
          <div className="flex min-h-8 min-w-0 flex-wrap items-center gap-2">
            <Tabs
              className="narrow:min-w-0 narrow:flex-1"
              value={filter}
              onValueChange={(next) => show(next as WebhookFilter, 1)}
            >
              <TabsList aria-label={t("Webhook deliveries")}>
                {FILTERS.map(({ id, label }) => (
                  <TabsTrigger key={id} value={id} aria-controls={listId}>
                    {t(label)}
                    {tabCounts[id] > 0 ? (
                      <span
                        className={cn(
                          "text-xs tabular-nums",
                          id === "needs_retry" &&
                            filter !== id &&
                            "text-destructive",
                        )}
                      >
                        {tabCounts[id]}
                      </span>
                    ) : null}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <div className="ml-auto flex items-center gap-2">
              {filter === "needs_retry" && retryableIds.length > 1 ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void send(retryableIds)}
                >
                  <RotateCwIcon data-icon="inline-start" />
                  {t(
                    data && data.page_count > 1
                      ? "Retry all {count} on this page"
                      : "Retry all {count}",
                    { count: retryableIds.length },
                  )}
                </Button>
              ) : null}
              <SelectAll
                total={retryableIds.length}
                selected={selection.selectedIds.length}
                disabled={busy}
                onSelectAll={selection.selectAll}
                onClear={clearSelection}
              />
            </div>
          </div>
        ) : null
      }
      floating={
        selection.selectedIds.length > 0 ? (
          <SelectionBar
            count={selection.selectedIds.length}
            onClear={clearSelection}
          >
            {selection.selectedIds.length < retryableIds.length ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={selection.selectAll}
              >
                {t("Select all {count} that can be retried", {
                  count: retryableIds.length,
                })}
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => void send(selection.selectedIds)}
            >
              <RotateCwIcon data-icon="inline-start" />
              {busy
                ? t("Retrying…")
                : t("Retry {count}", { count: selection.selectedIds.length })}
            </Button>
          </SelectionBar>
        ) : null
      }
    >
      <span role="status" className="sr-only">
        {announcement}
      </span>
      {!settings.enabled && !setUp ? (
        <Notice>
          {t(
            "The webhook is off, so new transcripts are not sent and failed requests cannot be retried.",
          )}
        </Notice>
      ) : null}
      {data?.storage_warning ? (
        <Notice alert>
          {t(
            "Some history could not be saved. Requests are still sent, but failed ones cannot be retried until WakeNote restarts.",
          )}
        </Notice>
      ) : null}
      {failed && data ? (
        <Notice alert>
          {t("The history could not be refreshed. Requests are still sent.")}
        </Notice>
      ) : null}
      {!data ? (
        failed ? (
          <EmptyState
            className="min-h-96"
            role="alert"
            icon={CircleAlertIcon}
            title={t("The history could not be loaded")}
            description={t("Requests are still sent in the background.")}
            action={
              <Button
                type="button"
                variant="outline"
                disabled={refreshing}
                onClick={() => void refreshNow()}
              >
                {t("Try again")}
              </Button>
            }
          />
        ) : null
      ) : setUp ? (
        <EmptyState
          className="min-h-96"
          icon={WebhookIcon}
          title={t("Send transcripts to another app")}
          description={t(
            "WakeNote can post each finished live transcript to a web address you choose. The last 24 hours of deliveries appear here.",
          )}
          action={
            <Button type="button" onClick={onOpenSettings}>
              {t("Set up webhook")}
            </Button>
          }
        />
      ) : (
        <div
          id={listId}
          role={total > 0 ? "tabpanel" : undefined}
          aria-label={t("Webhook deliveries")}
          aria-busy={stale}
          className={cn(
            "transition-opacity duration-180",
            stale && "opacity-60 delay-150",
          )}
        >
          {entries.length === 0 && !stale ? (
            <EmptyState
              className="min-h-80"
              icon={WebhookIcon}
              title={t(EMPTY_TITLES[emptyFilter])}
              description={
                emptyFilter === "all"
                  ? t("Each finished live transcript is sent and listed here.")
                  : undefined
              }
            />
          ) : (
            <div className="flex flex-col gap-6 compact:gap-3">
              {groupByDay(entries).map((group) => {
                const { title, detail } = dayLabel(group.day, today);
                return (
                  <section key={group.day} aria-label={title}>
                    <h2 className="mb-1 flex items-baseline gap-2 text-xs font-medium text-muted-foreground compact:mb-0.5">
                      {title}
                      <span className="font-normal">{detail}</span>
                    </h2>
                    <ul className="flex flex-col">{group.entries.map(row)}</ul>
                  </section>
                );
              })}
            </div>
          )}
          <Pager
            label="Webhooks"
            page={data.page}
            pageCount={data.page_count}
            start={
              entries.length > 0 ? (data.page - 1) * data.page_size + 1 : 0
            }
            end={Math.min(
              (data.page - 1) * data.page_size + entries.length,
              data.total,
            )}
            total={data.total}
            disabled={stale || busy}
            onPage={(next) => show(filter, next)}
          />
          {entries.length > 0 ? (
            <p className="mt-6 text-xs text-muted-foreground compact:mt-3">
              {t("Deliveries are kept for 24 hours.")}
            </p>
          ) : null}
        </div>
      )}
    </Page>
  );
});

const EMPTY_TITLES = {
  all: "No deliveries in the last 24 hours",
  needs_retry: "No failed deliveries",
  in_progress: "Nothing is being sent right now",
  succeeded: "Nothing was delivered in the last 24 hours",
  cancelled: "No canceled deliveries",
} as const satisfies Record<WebhookFilter, string>;

function endpointHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return t("no valid address");
  }
}

/** The server sends newest first, so one day's rows are already together. */
function groupByDay(entries: WebhookHistoryEntry[]) {
  const groups: Array<{ day: string; entries: WebhookHistoryEntry[] }> = [];
  for (const entry of entries) {
    const day = formatLocalTimestamp(new Date(entry.created_at_ms)).slice(
      0,
      10,
    );
    const last = groups.at(-1);
    if (last?.day === day) last.entries.push(entry);
    else groups.push({ day, entries: [entry] });
  }
  return groups;
}

function Notice({
  alert = false,
  children,
}: {
  alert?: boolean;
  children: ReactNode;
}) {
  return (
    <p
      role={alert ? "alert" : undefined}
      className={cn(
        "mb-4 max-w-[68ch] text-sm prose-text compact:mb-2",
        alert ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {children}
    </p>
  );
}
