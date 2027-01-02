import {
  AudioLinesIcon,
  EyeIcon,
  EyeOffIcon,
  FileTextIcon,
  MessagesSquareIcon,
  MicIcon,
  SearchIcon,
  Settings2Icon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import {
  type RefObject,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  HiddenToggle,
  type ListVisibilityMode,
} from "@/components/HiddenToggle";
import { Page } from "@/components/shell/Page";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { SelectAll } from "@/components/ui/select-all";
import { SelectionBar } from "@/components/ui/selection-bar";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useFindShortcut } from "@/hooks/use-find-shortcut";
import { useKeptScroll } from "@/hooks/use-kept-scroll";
import { t, translate, useLanguage } from "@/i18n";
import { isComposingKey } from "@/lib/composition";
import { shortcutHint } from "@/lib/primary-modifier";
import { groupMeetingsByDay } from "@/lib/meeting-days";
import {
  canStartMeetingTranscription,
  isMeetingActive,
} from "@/lib/meeting-progress";
import {
  formatModelLabel,
  groupModelsByLocation,
  meetingTranscriptionModels,
  resolveMeetingModelId,
} from "@/lib/models";
import { localDateKey } from "@/lib/transcription-costs";
import type { MeetingSummary, ModelDescriptor } from "@/lib/types";
import { cn } from "@/lib/utils";
import { MeetingReportContext } from "./MeetingReportMenu";
import {
  ActiveMeetingRow,
  type MeetingActions,
  MeetingRow,
} from "./MeetingRow";
import { startInView } from "./passage";
import { RecordingNoticeBar, RecordingPanel } from "./RecordingPanel";
import type { useManualRecording } from "./use-manual-recording";
import type { MeetingReportRuns } from "./use-meeting-reports";
import { useMeetingSearch } from "./use-meeting-search";
import type { LiveMeeting } from "./use-meetings";

const NO_MEETINGS: MeetingSummary[] = [];

/**
 * What was at the top of the list last, kept while the app runs: only news
 * scrolls the list there, not each return to it.
 */
let shownTop: string | null = null;

export interface MeetingListProps extends Omit<MeetingActions, "onSelect"> {
  /** Meetings in the current mode, or null while they load. */
  meetings: MeetingSummary[] | null;
  loadFailed: boolean;
  liveById: Record<string, LiveMeeting>;
  canceling: ReadonlySet<string>;
  mode: ListVisibilityMode;
  hiddenCount: number;
  selection: ReadonlySet<string>;
  models: ModelDescriptor[];
  meetingModelId: string;
  selectedModelId: string;
  recorder: ReturnType<typeof useManualRecording>;
  importing: boolean;
  query: string;
  /** The meeting that was open before the list, if any. */
  openedId: RefObject<string | null>;
  onReload: () => void;
  onImport: () => void;
  onQueryChange: (query: string) => void;
  onModeChange: (mode: ListVisibilityMode) => void;
  onSelectionChange: (selection: ReadonlySet<string>) => void;
  onTranscribeSelected: (meetings: MeetingSummary[]) => void;
  onSummarizeSelected: (meetings: MeetingSummary[]) => void;
  onMeetingModelChange: (modelId: string) => void;
  onOpenModelSettings: () => void;
}

export function MeetingList({
  meetings,
  loadFailed,
  liveById,
  canceling,
  mode,
  hiddenCount,
  selection,
  models,
  meetingModelId,
  selectedModelId,
  recorder,
  importing,
  query,
  openedId,
  onReload,
  onImport,
  onQueryChange,
  onModeChange,
  onSelectionChange,
  onTranscribeSelected,
  onSummarizeSelected,
  onMeetingModelChange,
  onOpenModelSettings,
  ...actions
}: MeetingListProps) {
  // The headings of the days are kept in `useMemo`.
  const language = useLanguage();
  const today = localDateKey(new Date());
  const hidden = mode === "hidden";
  // A search that is under way can always be seen and cleared.
  const searchable = (meetings?.length ?? 0) > 1 || query !== "";
  const search = useMeetingSearch(
    meetings ?? NO_MEETINGS,
    searchable ? query : "",
    hidden,
  );
  const { shown, passages, words } = search;
  const active = shown.filter((meeting) => isMeetingActive(meeting.status));
  const days = useMemo(
    () =>
      groupMeetingsByDay(
        shown.filter((meeting) => !isMeetingActive(meeting.status)),
        today,
      ),
    [language, shown, today],
  );
  const order = useMemo(
    () => [
      ...shown.filter((meeting) => isMeetingActive(meeting.status)),
      ...days.flatMap((day) => day.meetings),
    ],
    [days, shown],
  );

  const searchRef = useRef<HTMLInputElement>(null);
  useFindShortcut(searchRef);
  const bodyRef = useRef<HTMLDivElement>(null);
  const loaded = meetings !== null;
  useKeptScroll(bodyRef, "meetings", loaded);
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body || !loaded) return;
    const opened = [
      ...body.querySelectorAll<HTMLElement>("[data-meeting-open]"),
    ].find((button) => button.dataset.meetingOpen === openedId.current);
    // Scrolls only to a row that the restored position leaves out.
    if (opened) opened.focus();
    else startInView(body, "li");
  }, [loaded, openedId]);

  const { recording, busy: recorderBusy } = recorder;
  // The recording and news about it are at the top of the list.
  const news = recording ? "recording" : recorder.notice?.title;
  const top = news && `${recorder.status.generation}:${news}`;
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!top || !body || !loaded || top === shownTop) return;
    shownTop = top;
    body.scrollTop = 0;
    // Tab would go on from a row that is out of view now, or from the button
    // that started the recording and is gone.
    const from = document.activeElement;
    if (
      !from ||
      from === document.body ||
      body.contains(from) ||
      from.closest("[inert]")
    ) {
      body.focus({ preventScroll: true });
    }
  }, [loaded, top]);

  /** The list was already here, so a recording that starts moves into it. */
  const settled = useRef(false);
  useEffect(() => {
    if (loaded && recorder.known) settled.current = true;
  }, [loaded, recorder.known]);

  // Rows are memoized, so the handler they get must not change with the
  // selection it reads.
  const select = useSelection(order, selection, onSelectionChange);
  // The search can hide selected rows. Only what is on screen counts.
  const selectedMeetings = order.filter((meeting) => selection.has(meeting.id));
  const selecting = selectedMeetings.length > 0;
  useEffect(() => {
    if (!selecting) return;
    const clear = (event: KeyboardEvent) => {
      // Menus and dialogs prevent the default when they close on Escape.
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (!isComposingKey(event)) onSelectionChange(new Set());
    };
    window.addEventListener("keydown", clear);
    return () => window.removeEventListener("keydown", clear);
  }, [onSelectionChange, selecting]);

  const ready = selectedMeetings.filter((meeting) =>
    canStartMeetingTranscription(meeting.status),
  );
  const reports = useContext(MeetingReportContext);
  const summarizable = reports
    ? selectedMeetings.filter(
        ({ id, status }) =>
          status === "completed" && !reports.reportsOf(id).summary.unfinished,
      )
    : [];
  const unsummarized = summarizable.filter(
    ({ id }) => !reports?.reportsOf(id).summary.finished,
  );
  /** Only when every chosen one has a summary are they written again. */
  const toSummarize = unsummarized.length > 0 ? unsummarized : summarizable;
  const selectAll = () => onSelectionChange(new Set(order.map(({ id }) => id)));

  return (
    <Page
      slot="meetings"
      title={t("Meetings")}
      bodyRef={bodyRef}
      actions={
        <>
          <HiddenToggle
            mode={mode}
            hiddenCount={hiddenCount}
            onModeChange={onModeChange}
          />
          <DefaultModelMenu
            models={models}
            configuredId={meetingModelId.trim()}
            selectedId={selectedModelId}
            onChange={onMeetingModelChange}
            onOpenSettings={onOpenModelSettings}
          />
          <Button
            type="button"
            variant="outline"
            disabled={importing}
            title={t("Import an MP3, M4A, or WAV file")}
            onClick={onImport}
          >
            {importing ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <UploadIcon data-icon="inline-start" />
            )}
            {t("Import meeting")}
          </Button>
          <Button
            type="button"
            disabled={recorderBusy}
            title={t(
              "Record the microphone and system audio for up to 5 hours",
            )}
            // While recording it still takes its room. Otherwise Import meeting
            // would move under the pointer that has just clicked here.
            inert={recording}
            aria-hidden={recording}
            className={cn(recording && "invisible")}
            onClick={() => {
              // The same failure again is news again.
              shownTop = null;
              void recorder.start();
            }}
          >
            {recorderBusy ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <MicIcon data-icon="inline-start" />
            )}
            {t("Record meeting")}
          </Button>
        </>
      }
      toolbar={
        searchable ? (
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <SearchIcon
                aria-hidden="true"
                className="absolute top-2 left-2.5 size-4 text-muted-foreground"
              />
              <Input
                ref={searchRef}
                type="search"
                aria-label={t("Search meetings")}
                placeholder={t("Search titles and what was said")}
                value={query}
                className="pl-8"
                onChange={(event) => onQueryChange(event.target.value)}
                onKeyDown={(event) => {
                  if (isComposingKey(event.nativeEvent)) return;
                  if (event.key !== "Escape" || !query) return;
                  event.preventDefault();
                  onQueryChange("");
                }}
              />
              {search.searching ? (
                // The delay starts over with each key, so only a slow search
                // shows it.
                <span
                  key={query}
                  aria-hidden="true"
                  className="absolute top-2 right-9 animate-in text-muted-foreground delay-500 fill-mode-backwards fade-in"
                >
                  <Spinner />
                </span>
              ) : null}
              {query === "" ? (
                <Kbd className="pointer-events-none absolute top-1.5 right-2 narrow:hidden">
                  {shortcutHint("F")}
                </Kbd>
              ) : null}
            </div>
            <SelectAll
              total={order.length}
              selected={selectedMeetings.length}
              onSelectAll={selectAll}
              onClear={() => onSelectionChange(new Set())}
            />
          </div>
        ) : undefined
      }
      floating={
        selecting ? (
          <SelectionBar
            count={selectedMeetings.length}
            onClear={() => onSelectionChange(new Set())}
          >
            {selectedMeetings.length < order.length ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={selectAll}
              >
                {t("Select all")}
              </Button>
            ) : null}
            {ready.length > 0 ? (
              <Button
                type="button"
                size="sm"
                onClick={() => onTranscribeSelected(ready)}
              >
                <AudioLinesIcon data-icon="inline-start" />
                {t(
                  ready.length === 1
                    ? "Transcribe {count} meeting"
                    : "Transcribe {count} meetings",
                  { count: ready.length },
                )}
              </Button>
            ) : toSummarize.length > 0 ? (
              <Button
                type="button"
                size="sm"
                onClick={() => onSummarizeSelected(toSummarize)}
              >
                <FileTextIcon data-icon="inline-start" />
                {t(
                  unsummarized.length === 0
                    ? toSummarize.length === 1
                      ? "Summarize {count} meeting again"
                      : "Summarize {count} meetings again"
                    : toSummarize.length === 1
                      ? "Summarize {count} meeting"
                      : "Summarize {count} meetings",
                  { count: toSummarize.length },
                )}
              </Button>
            ) : (
              <span className="px-2 text-xs text-muted-foreground">
                {t("Already transcribed or running")}
              </span>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() =>
                actions.onSetHidden(
                  selectedMeetings.map(({ id }) => id),
                  !hidden,
                )
              }
            >
              {hidden ? (
                <EyeIcon data-icon="inline-start" />
              ) : (
                <EyeOffIcon data-icon="inline-start" />
              )}
              {t(hidden ? "Restore" : "Hide")}
            </Button>
            <IconButton
              label={t("Move selected meetings to Trash")}
              tooltip={t("Move to Trash")}
              side="top"
              className="not-disabled:hover:bg-destructive/12 not-disabled:hover:text-destructive"
              onClick={() => actions.onTrash(selectedMeetings)}
            >
              <Trash2Icon />
            </IconButton>
          </SelectionBar>
        ) : undefined
      }
    >
      {recording ? (
        <RecordingPanel
          status={recorder.status}
          busy={recorderBusy}
          entering={settled.current}
          onStop={() => void recorder.stop()}
        />
      ) : recorder.notice ? (
        <RecordingNoticeBar
          notice={recorder.notice}
          onOpen={actions.onOpen}
          onDismiss={recorder.dismissNotice}
        />
      ) : null}

      {meetings === null ? (
        loadFailed ? (
          <EmptyState
            title={t("Meetings could not be loaded")}
            description={t("The save folder may be unavailable.")}
            action={
              <Button type="button" variant="outline" onClick={onReload}>
                {t("Try again")}
              </Button>
            }
          />
        ) : (
          <LoadingRows />
        )
      ) : meetings.length === 0 ? (
        hidden ? (
          <EmptyState
            icon={EyeOffIcon}
            title={t("No hidden meetings")}
            description={t(
              "Meetings you hide from the list appear here. Their files stay on disk.",
            )}
          />
        ) : hiddenCount > 0 ? (
          <EmptyState
            icon={EyeOffIcon}
            title={t("Every meeting is hidden")}
            action={
              <Button
                type="button"
                variant="outline"
                onClick={() => onModeChange("hidden")}
              >
                {t("Show {count} hidden", { count: hiddenCount })}
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={MessagesSquareIcon}
            title={t("No meetings yet")}
            className="min-h-96"
            description={t(
              "Record the microphone and system audio together, or import a recording you already have. Meetings and their transcripts appear here.",
            )}
          />
        )
      ) : order.length === 0 ? (
        <EmptyState
          icon={SearchIcon}
          title={t(
            search.searching
              ? "Searching…"
              : search.failed
                ? "What was said could not be searched"
                : "No meetings match",
          )}
          action={
            <Button
              type="button"
              variant="outline"
              onClick={() => onQueryChange("")}
            >
              {t("Clear search")}
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-7 compact:gap-3">
          {active.length > 0 ? (
            <Section title={t("In progress")}>
              {active.map((meeting) => (
                <ActiveMeetingRow
                  key={meeting.id}
                  meeting={meeting}
                  live={liveById[meeting.id]}
                  passage={passages.get(meeting.id)}
                  words={passages.has(meeting.id) ? words : undefined}
                  canceling={canceling.has(meeting.id)}
                  hidden={hidden}
                  selected={selection.has(meeting.id)}
                  selecting={selecting}
                  onSelect={select}
                  {...actions}
                />
              ))}
            </Section>
          ) : null}
          {days.map((day) => (
            <Section
              key={day.day}
              title={day.heading.title}
              detail={day.heading.detail}
            >
              {day.meetings.map((meeting) => (
                <MeetingRow
                  key={meeting.id}
                  meeting={meeting}
                  modelLabel={formatModelLabel(meeting.model_id, models)}
                  summary={summaryLabel(reports?.reportsOf(meeting.id).summary)}
                  passage={passages.get(meeting.id)}
                  words={passages.has(meeting.id) ? words : undefined}
                  hidden={hidden}
                  selected={selection.has(meeting.id)}
                  selecting={selecting}
                  onSelect={select}
                  {...actions}
                />
              ))}
            </Section>
          ))}
        </div>
      )}
    </Page>
  );
}

function summaryLabel(summary: MeetingReportRuns | undefined): string | null {
  if (summary?.unfinished) {
    return t(
      summary.unfinished.status === "queued"
        ? "Summary waiting"
        : "Writing summary",
    );
  }
  return summary?.finished ? t("Summary") : null;
}

/** Toggles one row, or everything between it and the last one with Shift. */
function useSelection(
  order: readonly MeetingSummary[],
  selection: ReadonlySet<string>,
  onChange: (selection: ReadonlySet<string>) => void,
): MeetingActions["onSelect"] {
  const latest = useRef({ order, selection, onChange });
  latest.current = { order, selection, onChange };
  const anchor = useRef<string | null>(null);
  const [select] = useState(() => (id: string, extend: boolean) => {
    const { order, selection, onChange } = latest.current;
    const next = new Set(selection);
    const position = (target: string | null) =>
      order.findIndex((meeting) => meeting.id === target);
    const from = position(anchor.current);
    if (extend && selection.size > 0 && from >= 0) {
      const to = position(id);
      for (const meeting of order.slice(
        Math.min(from, to),
        Math.max(from, to) + 1,
      )) {
        next.add(meeting.id);
      }
    } else if (!next.delete(id)) {
      next.add(id);
    }
    anchor.current = id;
    onChange(next);
  });
  return select;
}

function Section({
  title,
  detail,
  children,
}: {
  title: string;
  detail?: string | null;
  children: React.ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <h2
        id={headingId}
        className="mb-1 flex items-baseline gap-2 text-xs font-medium text-muted-foreground compact:mb-0.5"
      >
        {title}
        {detail ? (
          <span className="font-normal">{detail}</span>
        ) : null}
      </h2>
      <ul>{children}</ul>
    </section>
  );
}

function LoadingRows() {
  return (
    <div role="status" aria-label={t("Loading meetings")}>
      <Skeleton className="mb-3 h-5 w-32" />
      {["w-64", "w-48", "w-72"].map((width) => (
        <div key={width} className="flex h-14 items-center gap-3 compact:h-7.5">
          <Skeleton className="size-4" />
          <div className="flex flex-col gap-1.5">
            <Skeleton className={`h-3.5 ${width}`} />
            <Skeleton className="h-3 w-40 compact:hidden" />
          </div>
        </div>
      ))}
    </div>
  );
}

function DefaultModelMenu({
  models,
  configuredId,
  selectedId,
  onChange,
  onOpenSettings,
}: {
  models: ModelDescriptor[];
  /** Empty follows the transcription model. */
  configuredId: string;
  selectedId: string;
  onChange: (modelId: string) => void;
  onOpenSettings: () => void;
}) {
  const groups = groupModelsByLocation(meetingTranscriptionModels(models));
  const followed = resolveMeetingModelId("", selectedId, models);
  const selectedName = formatModelLabel(selectedId, models);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label={t("Default model for meetings")} size="icon">
          <Settings2Icon />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-60">
        <DropdownMenuLabel>{t("Default model for meetings")}</DropdownMenuLabel>
        {groups.length === 0 ? (
          <>
            <p className="max-w-60 px-2 pb-2 text-xs text-muted-foreground">
              {t("No model can transcribe meetings yet.")}
            </p>
            <DropdownMenuItem onSelect={onOpenSettings}>
              {t("Choose a model in Settings")}
            </DropdownMenuItem>
          </>
        ) : (
          <DropdownMenuRadioGroup
            value={
              configuredId &&
              resolveMeetingModelId(configuredId, selectedId, models)
            }
            onValueChange={onChange}
          >
            <DropdownMenuRadioItem value="">
              <span>
                {t("Same as transcription")}
                <span className="block max-w-60 text-xs text-muted-foreground">
                  {followed === selectedId
                    ? selectedName
                    : t(
                        "Uses {model} while {selected} cannot transcribe meetings.",
                        {
                          model: formatModelLabel(followed, models),
                          selected: selectedName,
                        },
                      )}
                </span>
              </span>
            </DropdownMenuRadioItem>
            {groups.map((group) => (
              <DropdownMenuGroup key={group.kind} aria-label={t(group.label)}>
                <DropdownMenuLabel>{t(group.label)}</DropdownMenuLabel>
                {group.models.map((model) => (
                  <DropdownMenuRadioItem key={model.id} value={model.id}>
                    {translate(model.display_name)}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuGroup>
            ))}
          </DropdownMenuRadioGroup>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
