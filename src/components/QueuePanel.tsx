import {
  CheckCheckIcon,
  CircleCheckIcon,
  EllipsisIcon,
  FolderSearchIcon,
  ListChecksIcon,
  PlayIcon,
  SearchXIcon,
  SquareIcon,
  UploadIcon,
} from "lucide-react";
import {
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AudioPlayer } from "@/components/audio/AudioPlayer";
import { Page } from "@/components/shell/Page";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { SelectAll } from "@/components/ui/select-all";
import { formatDate, t, useLanguage } from "@/i18n";
import { activityIssue, needsAttention } from "@/lib/activity-attention";
import {
  ACTIVITY_KIND_LABELS,
  ACTIVITY_PAGE_SIZE,
  type ActivityFilters,
  type ActivityOrder,
  type ActivityView,
  activityDayForJob,
  activityKindForJob,
  activitySections,
  activitySummary,
  canRetry,
  DEFAULT_ACTIVITY_FILTERS,
  groupActivityByDay,
  historySpansDays,
  nearestDay,
  processNextBlocker,
  reprocessingModels,
  transcriptPathForJob,
} from "@/lib/activity-queue";
import { dayLabel } from "@/lib/day-label";
import { modelProvider } from "@/lib/model-choice";
import { formatModelLabel } from "@/lib/models";
import type { SettingsSection } from "@/lib/navigation";
import {
  audioPathBasename,
  transcriptSourceLabel,
} from "@/lib/transcript-history";
import type {
  ModelDescriptor,
  QueueJob,
  QueueSnapshot,
  RecentTranscript,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { ActivityFilterBar } from "./activity/ActivityFilterBar";
import { ActivityRow } from "./activity/ActivityRow";
import {
  ActivitySelectionBar,
  useReprocessingModel,
} from "./activity/ActivitySelection";
import { Pager } from "./activity/Pager";
import type { ActivityRowActions } from "./activity/types";
import { useDayTranscripts } from "./activity/use-day-transcripts";
import { useRowSelection } from "./activity/use-row-selection";
import {
  addDays,
  DatePagePicker,
  formatLocalDay,
  weekStartFor,
} from "./DatePagePicker";
import {
  type ListPlace,
  useHeldValue,
  useSteadyList,
} from "./transcripts/use-steady-list";

/** Rows of a section that is not the one being paged. */
const PREVIEW_SIZE = 5;

/** What the screen showed; it opens with it again in the same session. */
interface ActivityPlace {
  view: ActivityView;
  filters: ActivityFilters;
  order: ActivityOrder;
  pickedDay: string | null;
  openId: number | null;
  place: ListPlace | null;
}

/** Kept while the app is open, so the page comes back the way it was left. */
let left: Partial<ActivityPlace> = {};

/** Opens Activity in its first state the next time. */
export function forgetActivityPlace() {
  left = {};
}

interface QueuePanelProps {
  queue: QueueSnapshot;
  models: ModelDescriptor[];
  selectedModelId: string;
  canProcessTranscription: boolean;
  nowMs: number;
  onImportAudioFiles: () => void;
  onEnqueueBacklog: () => void;
  onMarkAllRead: () => void;
  onCancelCurrent: () => void;
  onCancelJob?: (id: number) => void;
  onProcessNext: () => void;
  onRetry: (id: number) => void;
  onSkip: (id: number) => void;
  onOpenFolder?: (path: string) => void;
  onOpenSettings?: (section: SettingsSection, label?: string) => void;
  onTrash?: (ids: number[]) => Promise<number[]>;
  onReprocess: (ids: number[], modelId: string) => Promise<boolean>;
}

function stableActions(latest: { readonly current: QueuePanelProps }) {
  return {
    importAudio: () => latest.current.onImportAudioFiles(),
    enqueueBacklog: () => latest.current.onEnqueueBacklog(),
    markAllRead: () => latest.current.onMarkAllRead(),
    cancelCurrent: () => latest.current.onCancelCurrent(),
    cancelJob: (id: number) => latest.current.onCancelJob?.(id),
    processNext: () => latest.current.onProcessNext(),
    retry: (id: number) => latest.current.onRetry(id),
    skip: (id: number) => latest.current.onSkip(id),
    openSettings: (section: SettingsSection, setting?: string) =>
      latest.current.onOpenSettings?.(section, setting),
    openFolder: (path: string) => latest.current.onOpenFolder?.(path),
    trash: async (ids: number[]) => (await latest.current.onTrash?.(ids)) ?? [],
    reprocess: (ids: number[], modelId: string) =>
      latest.current.onReprocess(ids, modelId),
  };
}

/**
 * The app renders this on every status change with new callbacks. The screen
 * below only sees values that matter to it, so it stays still meanwhile.
 */
export function QueuePanel(props: QueuePanelProps) {
  const latest = useRef(props);
  latest.current = props;
  const [actions] = useState(() => stableActions(latest));
  return (
    <ActivityScreen
      queue={props.queue}
      models={props.models}
      selectedModelId={props.selectedModelId}
      canProcessTranscription={props.canProcessTranscription}
      today={formatLocalDay(new Date(props.nowMs))}
      actions={actions}
    />
  );
}

const ActivityScreen = memo(function ActivityScreen({
  queue,
  models,
  selectedModelId,
  canProcessTranscription,
  today,
  actions,
}: Pick<
  QueuePanelProps,
  "queue" | "models" | "selectedModelId" | "canProcessTranscription"
> & {
  /** Local `YYYY-MM-DD`. */
  today: string;
  actions: ReturnType<typeof stableActions>;
}) {
  useLanguage();
  const listId = useId();
  const [initial] = useState(left);
  const [view, setView] = useState(initial.view ?? "all");
  const [filters, setFilters] = useState(
    initial.filters ?? DEFAULT_ACTIVITY_FILTERS,
  );
  const [order, setOrder] = useState(initial.order ?? "newest");
  /** Null follows today, also past midnight. */
  const [pickedDay, setPickedDay] = useState(initial.pickedDay ?? null);
  const [week, setWeek] = useState<string | null>(null);
  const [openId, setOpenId] = useState(initial.openId ?? null);
  const [player, setPlayer] = useState<{
    job: QueueJob;
    paused: boolean;
  } | null>(null);
  const [backlogAsked, setBacklogAsked] = useState(false);
  const [trashAsked, setTrashAsked] = useState<number[] | null>(null);
  const [trashing, setTrashing] = useState(false);
  const [reprocessing, setReprocessing] = useState(false);
  const [menuId, setMenuId] = useState<number | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const pagedRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);

  const available = useMemo(() => reprocessingModels(models), [models]);
  const [modelId, setModelId] = useReprocessingModel(
    available,
    selectedModelId,
  );

  const day = pickedDay ?? today;
  const heldId = menuId ?? trashAsked?.[0] ?? null;
  const jobs = useHeldValue(queue.jobs, heldId !== null);
  // At midnight today's rows leave the page, and with them an open menu.
  useEffect(() => () => setMenuId(null), [day]);
  const spansDays = historySpansDays(filters.status);
  const sections = useMemo(
    () => activitySections(jobs, filters, order, today),
    [jobs, filters, order, today],
  );
  const days = useMemo(
    () => new Set(sections.history.map((job) => activityDayForJob(job, today))),
    [sections.history, today],
  );
  const history = useMemo(
    () =>
      spansDays
        ? sections.history
        : sections.history.filter(
            (job) => activityDayForJob(job, today) === day,
          ),
    [day, sections.history, spansDays, today],
  );

  // One section is read page by page. The others only preview their first rows.
  const paged =
    view === "attention"
      ? "attention"
      : filters.status === "pending" || filters.status === "running"
        ? "active"
        : "history";
  const { items: pageJobs, ...page } = useSteadyList({
    body: bodyRef,
    attribute: "data-job-id",
    items: { ...sections, history }[paged],
    keyOf: jobKey,
    pageSize: ACTIVITY_PAGE_SIZE,
    list: JSON.stringify([view, filters, order, day]),
    held: heldId === null ? null : String(heldId),
    initialPlace: initial.place,
  });
  const leave = useRef(() => {});
  leave.current = () => {
    left = { view, filters, order, pickedDay, openId, place: page.place() };
  };
  useLayoutEffect(() => () => leave.current(), []);
  const shown = {
    attention:
      paged === "attention"
        ? pageJobs
        : sections.attention.slice(0, PREVIEW_SIZE),
    active:
      view === "attention"
        ? []
        : paged === "active"
          ? pageJobs
          : sections.active.slice(0, PREVIEW_SIZE),
    history: paged === "history" ? pageJobs : [],
  };

  const matching = useMemo(
    () =>
      (view === "attention"
        ? sections.attention
        : [...sections.attention, ...sections.active, ...history]
      ).map((job) => job.id),
    [history, sections, view],
  );
  const selection = useRowSelection(
    matching,
    [...shown.attention, ...shown.active, ...shown.history].map(
      (job) => job.id,
    ),
  );
  const rerunnable = useMemo(() => {
    const ids = new Set(jobs.filter(canRetry).map((job) => job.id));
    return selection.selectedIds.filter((id) => ids.has(id));
  }, [jobs, selection.selectedIds]);

  const transcriptDay = paged === "history" && !spansDays ? day : null;
  const completedThatDay = useMemo(
    () =>
      jobs.filter(
        (job) =>
          job.status === "completed" && activityDayForJob(job, today) === day,
      ).length,
    [day, jobs, today],
  );
  const transcripts = useDayTranscripts(transcriptDay, completedThatDay);

  const queueModels = useMemo(
    () =>
      [...new Set(jobs.map((job) => job.model_id))]
        .map((id) => ({ id, label: formatModelLabel(id, models) }))
        .sort((left, right) => left.label.localeCompare(right.label)),
    [jobs, models],
  );
  const filtered =
    filters.kind !== "all" ||
    filters.status !== "all" ||
    filters.modelId !== "all";

  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;
  const { toggle: toggleSelected, clear: clearSelection } = selection;
  const rowActions = useMemo<ActivityRowActions>(
    () => ({
      toggleOpen: (id) => setOpenId((current) => (current === id ? null : id)),
      toggleSelected,
      play: (id) => {
        const job = jobsRef.current.find((candidate) => candidate.id === id);
        if (!job) return;
        setPlayer((current) =>
          current?.job.id === id
            ? { ...current, paused: !current.paused }
            : { job, paused: false },
        );
      },
      retry: actions.retry,
      skip: actions.skip,
      cancel: actions.cancelJob,
      openSettings: actions.openSettings,
      reprocess: (id, model) => void actions.reprocess([id], model),
      reveal: actions.openFolder,
      trash: (id) => setTrashAsked([id]),
      menu: (id, open) => setMenuId(open ? id : null),
    }),
    [actions, toggleSelected],
  );

  /** A different list starts with nothing open or selected. */
  const restart = useCallback(() => {
    setOpenId(null);
    clearSelection();
  }, [clearSelection]);
  const changeFilters = (patch: Partial<ActivityFilters>) => {
    setFilters((current) => ({ ...current, ...patch }));
    restart();
  };
  const clearFilters = () => {
    setFilters(DEFAULT_ACTIVITY_FILTERS);
    setOrder("newest");
    restart();
  };
  const changeView = (next: ActivityView) => {
    setView(next);
    restart();
  };
  const changeDay = (next: string) => {
    setPickedDay(next === today ? null : next);
    setWeek(null);
    restart();
  };

  async function reprocessSelected() {
    if (rerunnable.length === 0 || !modelId || reprocessing) return;
    setReprocessing(true);
    try {
      if (await actions.reprocess(rerunnable, modelId)) {
        selection.deselect(rerunnable);
      }
    } finally {
      setReprocessing(false);
    }
  }

  async function moveToTrash(ids: number[]) {
    setTrashing(true);
    try {
      const removed = await actions.trash(ids);
      setPlayer((current) =>
        current && removed.includes(current.job.id) ? null : current,
      );
    } finally {
      setTrashing(false);
    }
  }

  const row = (job: QueueJob, withDay: boolean) => {
    const transcript = transcripts.get(transcriptPathForJob(job) ?? "");
    return (
      <ActivityRow
        key={job.id}
        job={job}
        dayText={
          withDay ? shortDay(activityDayForJob(job, today), today) : undefined
        }
        name={jobName(job, transcript)}
        text={transcript?.text ?? null}
        modelLabel={jobModelLabel(job, models)}
        setting={settingToFix(job, models, selectedModelId)}
        models={available}
        selected={selection.picked.has(job.id)}
        selecting={selection.selectedIds.length > 0}
        open={openId === job.id}
        playing={player?.job.id === job.id && !player.paused}
        actions={rowActions}
      />
    );
  };
  const pager = (
    <Pager
      label="Activity"
      page={page.page}
      pageCount={page.pageCount}
      start={page.start}
      end={page.end}
      total={page.total}
      onPage={(next) => {
        page.turnPage(next > page.page ? 1 : -1);
        setOpenId(null);
        pagedRef.current?.scrollIntoView?.({ block: "start" });
      }}
    />
  );
  const blocker = processNextBlocker(queue, canProcessTranscription);
  const summary = activitySummary(queue);
  const waiting = sections.active.filter((job) => job.status === "pending");
  const runningOutOfView =
    queue.running_count > 0 &&
    !shown.active.some((job) => job.status === "running");
  const importButton = (variant: "outline" | "default") => (
    <Button type="button" variant={variant} onClick={actions.importAudio}>
      <UploadIcon data-icon="inline-start" />
      {t("Import audio")}
    </Button>
  );

  return (
    <Page
      slot="activity"
      title={t("Activity")}
      bodyRef={bodyRef}
      meta={<span role="status">{summary}</span>}
      actions={
        <>
          {jobs.length > 0 ? importButton("outline") : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                ref={menuRef}
                type="button"
                size="icon"
                variant="ghost"
                aria-label={t("More Activity actions")}
              >
                <EllipsisIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuItem
                disabled={blocker !== null}
                onSelect={actions.processNext}
              >
                <PlayIcon />
                <MenuText label={t("Process next")} detail={blocker} />
              </DropdownMenuItem>
              {runningOutOfView ? (
                <DropdownMenuItem onSelect={actions.cancelCurrent}>
                  <SquareIcon />
                  {t("Cancel the running transcription")}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onSelect={() => setBacklogAsked(true)}>
                <FolderSearchIcon />
                {t("Find missing transcripts…")}
              </DropdownMenuItem>
              <ResolveItem jobs={jobs} onSelect={actions.markAllRead} />
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
      toolbar={
        jobs.length > 0 ? (
          <ActivityFilterBar
            view={view}
            attentionCount={sections.attention.length}
            filters={filters}
            order={order}
            models={queueModels}
            listId={listId}
            onView={changeView}
            onFilters={changeFilters}
            onOrder={(next) => {
              setOrder(next);
              restart();
            }}
            onClear={clearFilters}
          >
            <SelectAll
              className="ml-auto"
              total={matching.length}
              selected={selection.selectedIds.length}
              onSelectAll={selection.selectAll}
              onClear={clearSelection}
            />
          </ActivityFilterBar>
        ) : null
      }
      floating={
        selection.selectedIds.length > 0 || player ? (
          <>
            {selection.selectedIds.length > 0 ? (
              <ActivitySelectionBar
                count={selection.selectedIds.length}
                matchingCount={matching.length}
                rerunnableCount={rerunnable.length}
                models={available}
                modelId={modelId}
                reprocessing={reprocessing}
                trashing={trashing}
                onModel={setModelId}
                onSelectAll={selection.selectAll}
                onReprocess={() => void reprocessSelected()}
                onTrash={() => setTrashAsked(selection.selectedIds)}
                onClear={clearSelection}
              />
            ) : null}
            {player ? (
              <AudioPlayer
                className="mx-auto mt-2 max-w-3xl"
                path={player.job.audio_path}
                label={t("Activity audio player")}
                title={jobName(
                  player.job,
                  transcripts.get(transcriptPathForJob(player.job) ?? ""),
                )}
                detail={audioPathBasename(player.job.audio_path)}
                paused={player.paused}
                onPausedChange={(paused) =>
                  setPlayer((current) => current && { ...current, paused })
                }
                onClose={() => setPlayer(null)}
              />
            ) : null}
          </>
        ) : null
      }
    >
      {jobs.length === 0 ? (
        <EmptyState
          className="min-h-96"
          icon={ListChecksIcon}
          title={t("Nothing has been transcribed yet")}
          description={t(
            "Recordings, dictation, and imported files appear here while they turn into text.",
          )}
          action={importButton("default")}
        />
      ) : (
        <div
          id={listId}
          role="tabpanel"
          aria-label={t(view === "all" ? "All activity" : "Needs attention")}
          className={cn(
            "flex flex-col gap-8 compact:gap-4",
            // The page leaves room for one floating bar.
            player && selection.selectedIds.length > 0 && "pb-16",
          )}
        >
          {shown.attention.length > 0 ? (
            <Section
              ref={paged === "attention" ? pagedRef : undefined}
              title={t("Needs attention")}
              count={sections.attention.length}
              action={
                shown.attention.length < sections.attention.length &&
                paged !== "attention" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="compact:h-target"
                    onClick={() => changeView("attention")}
                  >
                    {t("Show all {count}", {
                      count: sections.attention.length,
                    })}
                  </Button>
                ) : null
              }
            >
              <ul className="flex flex-col">
                {shown.attention.map((job) => row(job, true))}
              </ul>
              {paged === "attention" ? pager : null}
            </Section>
          ) : view === "attention" ? (
            filtered ? (
              <NoMatches onClear={clearFilters} />
            ) : (
              <EmptyState
                className="min-h-80"
                icon={CircleCheckIcon}
                title={t("Nothing needs attention")}
                description={t(
                  "Failed transcriptions and warnings appear here.",
                )}
              />
            )
          ) : null}

          {shown.active.length > 0 ? (
            <Section
              ref={paged === "active" ? pagedRef : undefined}
              title={t("In progress")}
              count={sections.active.length}
              detail={
                queue.running_count === 0 && !canProcessTranscription
                  ? t(
                      "These wait until transcription is on and their model is ready.",
                    )
                  : null
              }
              action={
                shown.active.length < sections.active.length &&
                paged !== "active" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="compact:h-target"
                    onClick={() => changeFilters({ status: "pending" })}
                  >
                    {t("Show all {count} waiting", { count: waiting.length })}
                  </Button>
                ) : null
              }
            >
              <ul className="flex flex-col">
                {shown.active.map((job) => row(job, false))}
              </ul>
              {paged === "active" ? pager : null}
            </Section>
          ) : paged === "active" ? (
            <NoMatches onClear={clearFilters} />
          ) : null}

          {paged !== "history" ? null : spansDays ? (
            history.length > 0 ? (
              <div ref={(node) => void (pagedRef.current = node)}>
                <div className="flex flex-col gap-6 compact:gap-3">
                  {groupActivityByDay(pageJobs, today).map((group) => (
                    <Section key={group.day} {...dayHeading(group.day, today)}>
                      <ul className="flex flex-col">
                        {group.jobs.map((job) => row(job, false))}
                      </ul>
                    </Section>
                  ))}
                </div>
                {pager}
              </div>
            ) : sections.attention.length === 0 ? (
              <NoMatches onClear={clearFilters} />
            ) : null
          ) : (
            <Section
              ref={pagedRef}
              {...dayHeading(day, today)}
              count={history.length}
              action={
                <DatePagePicker
                  activeDay={day}
                  availableDays={days}
                  todayDay={today}
                  weekStart={week ?? weekStartFor(day)}
                  earliestDay={[...days, day].sort()[0]}
                  itemLabel="Activity"
                  onSelectDay={changeDay}
                  onPrevWeek={() =>
                    setWeek(addDays(week ?? weekStartFor(day), -7))
                  }
                  onNextWeek={() =>
                    setWeek(addDays(week ?? weekStartFor(day), 7))
                  }
                />
              }
            >
              {history.length > 0 ? (
                <ul className="flex flex-col">
                  {pageJobs.map((job) => row(job, false))}
                </ul>
              ) : (
                <EmptyDay
                  filtered={filtered}
                  nearest={nearestDay(days, day)}
                  today={today}
                  onDay={changeDay}
                  onClear={clearFilters}
                />
              )}
              {pager}
            </Section>
          )}
        </div>
      )}

      <AlertDialog open={backlogAsked} onOpenChange={setBacklogAsked}>
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            menuRef.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Find missing transcripts?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "WakeNote scans the full save folder and queues every recording without a transcript. A large folder can add many recordings at once.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={actions.enqueueBacklog}>
              {t("Scan and queue")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <TrashDialog
        ids={trashAsked}
        jobs={queue.jobs}
        onClose={() => setTrashAsked(null)}
        onConfirm={(ids) => void moveToTrash(ids)}
      />
    </Page>
  );
});

const jobKey = (job: QueueJob) => String(job.id);

/** The model asked for, or the one that transcribed in its place. */
function jobModelLabel(job: QueueJob, models: ModelDescriptor[]): string {
  const requested = formatModelLabel(job.model_id, models);
  return job.effective_model_id
    ? t("{model}, in place of {requested}", {
        model: formatModelLabel(job.effective_model_id, models),
        requested,
      })
    : requested;
}

function settingToFix(
  job: QueueJob,
  models: ModelDescriptor[],
  selectedModelId: string,
): string | undefined {
  const code = activityIssue(job)?.code;
  if (code === "authentication") {
    const model = models.find((candidate) => candidate.id === job.model_id);
    return model && modelProvider(model)?.name;
  }
  // That setting shows the model in use, which another model's job is not about.
  return code === "model" && job.model_id === selectedModelId
    ? "Transcription model"
    : undefined;
}

function jobName(job: QueueJob, transcript?: RecentTranscript): string {
  const kind = activityKindForJob(job);
  if (kind === "imported_audio" || kind === "other") {
    return audioPathBasename(job.audio_path);
  }
  return transcript?.source === "system"
    ? transcriptSourceLabel(transcript)
    : t(ACTIVITY_KIND_LABELS[kind]);
}

/** "Today", "Yesterday", or a short date such as "Dec 27". */
function shortDay(day: string, today: string): string {
  const { title, detail } = dayLabel(day, today);
  if (detail !== null) return title;
  return formatDate(new Date(`${day}T12:00:00`), {
    month: "short",
    day: "numeric",
    ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }),
  });
}

function dayHeading(day: string, today: string) {
  const { title, detail } = dayLabel(day, today);
  return { title, detail };
}

function Section({
  ref,
  title,
  count,
  detail,
  action,
  children,
}: {
  ref?: React.Ref<HTMLElement>;
  title: string;
  count?: number;
  detail?: string | null;
  action?: ReactNode;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section ref={ref} aria-labelledby={headingId}>
      <div className="mb-1 flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-1 compact:mb-0.5 compact:min-h-6">
        <div className="flex min-w-0 items-baseline gap-2">
          <h2
            id={headingId}
            className="text-xs font-medium text-muted-foreground"
          >
            {title}
          </h2>
          {detail ? (
            <span className="truncate text-xs text-muted-foreground">
              {detail}
            </span>
          ) : null}
          {count ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              {detail ? `· ${count}` : count}
            </span>
          ) : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function MenuText({ label, detail }: { label: string; detail: string | null }) {
  return (
    <span className="flex min-w-0 flex-col">
      {label}
      {detail ? (
        <span className="text-xs text-muted-foreground">{detail}</span>
      ) : null}
    </span>
  );
}

function ResolveItem({
  jobs,
  onSelect,
}: {
  jobs: QueueJob[];
  onSelect: () => void;
}) {
  const count = jobs.filter(needsAttention).length;
  return (
    <DropdownMenuItem disabled={count === 0} onSelect={onSelect}>
      <CheckCheckIcon />
      <MenuText
        label={t("Mark all resolved")}
        detail={
          count === 0
            ? t("Nothing needs attention")
            : t(
                count === 1
                  ? "{count} recording from every day"
                  : "{count} recordings from every day",
                { count },
              )
        }
      />
    </DropdownMenuItem>
  );
}

function NoMatches({ onClear }: { onClear: () => void }) {
  return (
    <EmptyState
      className="min-h-80"
      icon={SearchXIcon}
      title={t("No recordings match these filters")}
      action={
        <Button type="button" variant="outline" onClick={onClear}>
          {t("Clear filters")}
        </Button>
      }
    />
  );
}

function EmptyDay({
  filtered,
  nearest,
  today,
  onDay,
  onClear,
}: {
  filtered: boolean;
  nearest: string | null;
  today: string;
  onDay: (day: string) => void;
  onClear: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 py-3 text-sm text-muted-foreground compact:py-1.5">
      {t(
        filtered
          ? "No recordings match these filters on this day."
          : "No finished transcriptions on this day.",
      )}
      {nearest ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onDay(nearest)}
        >
          {t("Show {date}", { date: shortDay(nearest, today) })}
        </Button>
      ) : null}
      {filtered ? (
        <Button type="button" size="sm" variant="ghost" onClick={onClear}>
          {t("Clear filters")}
        </Button>
      ) : null}
    </div>
  );
}

function TrashDialog({
  ids,
  jobs,
  onClose,
  onConfirm,
}: {
  ids: number[] | null;
  jobs: QueueJob[];
  onClose: () => void;
  onConfirm: (ids: number[]) => void;
}) {
  // The text stays while the dialog fades out.
  const [asked, setAsked] = useState<number[]>([]);
  if (ids && ids !== asked) setAsked(ids);
  const targets = jobs.filter((job) => asked.includes(job.id));
  // A dialog opened from a row's menu has no button left to return to.
  const focusRow = (event: Event) => {
    const row = document.querySelector<HTMLElement>(
      `[data-job-id="${asked[0]}"] [data-row-toggle]`,
    );
    if (asked.length !== 1 || !row) return;
    event.preventDefault();
    row.focus();
  };
  const running = targets.some((job) => job.status === "running");
  const question =
    asked.length === 1
      ? targets[0]
        ? t("Move {file} to Trash?", {
            file: audioPathBasename(targets[0].audio_path),
          })
        : t("Move this recording to Trash?")
      : t("Move {count} recordings to Trash?", { count: asked.length });
  return (
    <AlertDialog
      open={ids !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <AlertDialogContent onCloseAutoFocus={focusRow}>
        <AlertDialogHeader>
          <AlertDialogTitle className="wrap-anywhere">
            {question}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t(
              asked.length === 1
                ? "The audio, transcript, and any other files saved with it move to the macOS Trash together. You can put them back until you empty it."
                : "The audio, transcript, and any other files saved with them move to the macOS Trash together. You can put them back until you empty it.",
            )}
            {running
              ? ` ${t("The running transcription is canceled first, and its files move once it has stopped.")}`
              : null}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => onConfirm(asked)}
          >
            {t("Move to Trash")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
