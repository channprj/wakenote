import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CloudDownloadIcon,
  CopyIcon,
  EllipsisIcon,
  EyeIcon,
  EyeOffIcon,
  ListVideoIcon,
  MicIcon,
  Trash2Icon,
} from "lucide-react";
import {
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { AudioPlayer } from "@/components/audio/AudioPlayer";
import { Page } from "@/components/shell/Page";
import { useFindShortcut } from "@/hooks/use-find-shortcut";
import { t, useLanguage } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { isComposingKey } from "@/lib/composition";
import { isPrimaryModifier } from "@/lib/primary-modifier";
import { dayLabel } from "@/lib/day-label";
import { formatModelLabel } from "@/lib/models";
import type { TranslationPreferences } from "@/lib/text-translation";
import {
  formatLocalTimestamp,
  formatTranscriptsForCopy,
  transcriptDay,
} from "@/lib/transcript-history";
import {
  ALL_SOURCES,
  filterTranscriptsBySource,
  findInTranscripts,
  formatLocalClock,
  layoutTranscripts,
  nextPlayableTranscript,
  orderTranscripts,
  shownSourceLabel,
  separateMicrophone,
  TRANSCRIPT_PAGE_SIZE,
  transcriptSource,
  transcriptSourceOptions,
  withMicrophoneSlots,
} from "@/lib/transcript-reading";
import type {
  LlmReportKind,
  ModelDescriptor,
  RecentTranscript,
  TranscriptDay,
} from "@/lib/types";
import {
  addDays,
  DatePagePicker,
  formatLocalDay,
  type HistorySortOrder,
  isYearMonthDayLabel,
  weekStartFor,
} from "./DatePagePicker";
import { CorrectWordContext } from "./dictionary/CorrectWord";
import { selectedWord, selectWordAt } from "./dictionary/selected-word";
import { focusPassage, passageInView } from "./meetings/passage";
import { HiddenToggle, type ListVisibilityMode } from "./HiddenToggle";
import { FindField } from "./transcripts/FindField";
import { OtherDays } from "./transcripts/OtherDays";
import { TranscriptDayMenu } from "./transcripts/TranscriptDayMenu";
import {
  CONTEXT_PARTS,
  DROPDOWN_PARTS,
  ProcessItems,
  RowMenuItems,
  type TranscriptCommands,
  TranscriptCommandsContext,
} from "./transcripts/TranscriptMenu";
import {
  type TranscriptNotice,
  TranscriptNotices,
} from "./transcripts/TranscriptNotices";
import { TranscriptRow } from "./transcripts/TranscriptRow";
import { TrashDialog } from "./transcripts/TrashDialog";
import { useRowSelection } from "./transcripts/use-row-selection";
import {
  type ListPlace,
  useHeldValue,
  useSteadyList,
} from "./transcripts/use-steady-list";
import { Button } from "./ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "./ui/context-menu";
import { CopyButton, useCopy } from "./ui/copy-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { EmptyState } from "./ui/empty-state";
import { IconButton } from "./ui/icon-button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { SelectAll } from "./ui/select-all";
import { SelectionBar } from "./ui/selection-bar";
import { Skeleton } from "./ui/skeleton";

type Entries = readonly RecentTranscript[];
type EntriesByDay = ReadonlyMap<string, RecentTranscript[]>;

const HIDDEN_TOAST = "transcripts-hidden";
const NO_ENTRIES: RecentTranscript[] = [];
const NO_LABELS: Readonly<Record<string, string>> = {};
const TYPING_TARGETS =
  "input, textarea, select, [contenteditable='true'], [role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']";

/** Words to find when the page opens, and the transcript to show first. */
export interface TranscriptFind {
  query: string;
  path: string;
  start: number;
}

/** What the page showed; it opens with it again in the same session. */
export interface ReadingPlace {
  /** Null follows today. */
  day: string | null;
  source: string;
  order: HistorySortOrder;
  pageSize: number;
  mode: ListVisibilityMode;
  place: ListPlace | null;
}

export interface TranscriptsViewProps {
  days: readonly TranscriptDay[];
  /** A day without an entry here has not been read yet. */
  visibleByDay: EntriesByDay;
  hiddenByDay?: EntriesByDay;
  errorByDay?: ReadonlyMap<string, string>;
  reloadingDay?: string | null;
  notices?: readonly TranscriptNotice[];
  translation?: TranslationPreferences;
  sourceLabels?: Readonly<Record<string, string>>;
  models?: readonly Pick<ModelDescriptor, "id" | "display_name" | "status">[];
  selectedModelId?: string;
  autoPlayNext?: boolean;
  /** Why each report kind cannot run, or null when its provider is ready. */
  reportBlockers?: Readonly<Record<LlmReportKind, string | null>>;
  exportRunning?: boolean;
  mergeRunning?: boolean;
  trashRunning?: boolean;
  visibilityBusy?: boolean;
  visibilityAnnouncement?: string;
  initialPlace?: Partial<ReadingPlace>;
  initialFind?: TranscriptFind;
  today?: Date;
  onLeave?: (place: ReadingPlace) => void;
  onOpenDay?: (day: string) => void;
  onReloadDay: (day: string) => void;
  /** Exports one day, or every day for null. */
  onExport: (day: string | null) => void;
  onMergeAudio: (entries: Entries) => void;
  onReport: (entries: Entries, kind: LlmReportKind) => void;
  onRegenerate: (entries: Entries, modelId: string, label: string) => void;
  onOpenFolder: (path: string) => void;
  onSetHidden: (entries: Entries, hidden: boolean) => Promise<boolean>;
  /** Resolves to the transcript paths that were moved. */
  onTrash: (entries: Entries) => Promise<ReadonlySet<string>>;
  onOpenCapture?: () => void;
}

/** One day of transcripts, set for reading. */
export function TranscriptsView({
  days,
  visibleByDay,
  hiddenByDay,
  errorByDay,
  reloadingDay = null,
  notices = [],
  translation,
  sourceLabels = NO_LABELS,
  models = [],
  selectedModelId = "",
  autoPlayNext = false,
  reportBlockers,
  exportRunning = false,
  mergeRunning = false,
  trashRunning = false,
  visibilityBusy = false,
  visibilityAnnouncement = "",
  initialPlace = {},
  initialFind,
  today = new Date(),
  onLeave,
  onOpenDay,
  onReloadDay,
  onExport,
  onMergeAudio,
  onReport,
  onRegenerate,
  onOpenFolder,
  onSetHidden,
  onTrash,
  onOpenCapture,
}: TranscriptsViewProps) {
  const language = useLanguage();
  const todayDay = formatLocalDay(today);
  const [chosenDay, setChosenDay] = useState(() => {
    const day = initialPlace.day;
    return day && isYearMonthDayLabel(day) && day <= todayDay ? day : null;
  });
  const [chosenSource, setChosenSource] = useState(
    initialPlace.source ?? ALL_SOURCES,
  );
  const [order, setOrder] = useState(initialPlace.order ?? "newest");
  const [pageSize, setPageSize] = useState(
    initialPlace.pageSize ?? TRANSCRIPT_PAGE_SIZE,
  );
  const [mode, setMode] = useState(initialPlace.mode ?? "visible");
  const [viewWeekStart, setViewWeekStart] = useState<string | null>(null);
  const [playback, setPlayback] = useState<{
    entry: RecentTranscript;
    paused: boolean;
    /** The separate microphone that was heard before `entry`. */
    microphone?: string | null;
  } | null>(null);
  const [query, setQuery] = useState(initialFind?.query ?? "");
  const [cursor, setCursor] = useState<{ path: string; start: number } | null>(
    initialFind ?? null,
  );
  const [contextPath, setContextPath] = useState<string | null>(null);
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const [trashTargets, setTrashTargets] = useState<Entries | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const findRef = useRef<HTMLInputElement>(null);
  // Counts requests to bring the current match into view.
  const [reveal, setReveal] = useState(initialFind ? 1 : 0);
  const revealed = useRef(0);
  /** The row of the match gets the keyboard once it is in view. */
  const landing = useRef(initialFind !== undefined);
  const textWasSelected = useRef(false);
  /** The press began on a control of the row, wherever it ends. */
  const pressedControl = useRef(false);
  /** The row that the last click turned over. */
  const clickedPath = useRef<string | null>(null);
  const correctWord = useContext(CorrectWordContext);
  /** What was selected in the row when its menu opened. */
  const wrongWord = useRef("");
  const selectionCopy = useCopy();

  // At midnight the page moves on to the new day, but not under a reader who
  // scrolled into the old one.
  const [lastToday, setLastToday] = useState(todayDay);
  if (lastToday !== todayDay) {
    setLastToday(todayDay);
    if (chosenDay === null && (bodyRef.current?.scrollTop ?? 0) > 0) {
      setChosenDay(lastToday);
    }
  }

  const day = chosenDay ?? todayDay;
  const hiddenList = mode === "hidden";
  const byDay = hiddenList ? (hiddenByDay ?? new Map()) : visibleByDay;
  const heldPath =
    contextPath ?? menuPath ?? trashTargets?.[0]?.transcript_path ?? null;
  const dayEntries: RecentTranscript[] = useHeldValue(
    byDay.get(day) ?? NO_ENTRIES,
    heldPath !== null,
  );
  const hiddenCount = hiddenByDay?.get(day)?.length ?? 0;
  const loaded = visibleByDay.has(day);
  const loadError = errorByDay?.get(day) ?? null;
  const reloading = reloadingDay === day;

  useEffect(() => {
    onOpenDay?.(day);
  }, [onOpenDay, day]);

  // At midnight today's rows leave the page, and with them an open menu.
  useEffect(
    () => () => {
      setContextPath(null);
      setMenuPath(null);
    },
    [day],
  );

  // Undo acts on this page's list, so the offer ends with the page.
  useEffect(() => () => void toast.dismiss(HIDDEN_TOAST), []);

  const availableDays = useMemo(
    () =>
      new Set([
        todayDay,
        day,
        ...days
          .map((entry) => entry.day)
          .filter((item) => isYearMonthDayLabel(item) && item <= todayDay),
      ]),
    [days, day, todayDay],
  );
  const earliestDay = useMemo(
    () => [...availableDays].sort()[0],
    [availableDays],
  );
  const weekStart = viewWeekStart ?? weekStartFor(day);

  const ordered = useMemo(
    () => orderTranscripts(dayEntries, order),
    [dayEntries, order],
  );
  const labelsOf = (of: string) =>
    withMicrophoneSlots(
      [...(visibleByDay.get(of) ?? []), ...(hiddenByDay?.get(of) ?? [])],
      sourceLabels,
    );
  const labels = useMemo(
    () => labelsOf(day),
    [visibleByDay, hiddenByDay, day, sourceLabels, language],
  );
  const sources = useMemo(
    () => transcriptSourceOptions(ordered, labels),
    [ordered, labels, language],
  );
  const source = sources.some((option) => option.id === chosenSource)
    ? chosenSource
    : ALL_SOURCES;
  const filtered = source !== ALL_SOURCES;
  const entries = useMemo(
    () => filterTranscriptsBySource(ordered, source, labels),
    [ordered, source, labels],
  );
  const list = [day, mode, source, order, pageSize].join("|");
  const page = useSteadyList({
    body: bodyRef,
    attribute: "data-path",
    items: entries,
    keyOf: pathOf,
    pageSize,
    list,
    held: heldPath,
    startsAtTop: true,
    initialPlace: initialPlace.place,
  });
  const pageEntries = page.items;
  const lines = useMemo(
    () => layoutTranscripts(pageEntries, labels),
    [pageEntries, labels],
  );

  const leave = useRef(() => {});
  leave.current = () =>
    onLeave?.({
      day: chosenDay,
      source: chosenSource,
      order,
      pageSize,
      mode,
      place: page.place(),
    });
  useLayoutEffect(() => () => leave.current(), []);

  const selection = useRowSelection(
    useMemo(() => entries.map(pathOf), [entries]),
    list,
  );
  const selectedEntries = useMemo(
    () => entries.filter((entry) => selection.selected.has(pathOf(entry))),
    [entries, selection.selected],
  );
  const selectedCount = selectedEntries.length;

  const searched = useDeferredValue(query);
  const matches = useMemo(
    () => findInTranscripts(entries, searched),
    [entries, searched],
  );
  const matchedPaths = useMemo(
    () => new Set(matches.map((match) => match.path)),
    [matches],
  );
  const matchIndex = Math.max(
    0,
    cursor
      ? matches.findIndex(
          (match) => match.path === cursor.path && match.start === cursor.start,
        )
      : 0,
  );
  const match = matches[matchIndex] ?? null;

  // A match can be on another page, so this may need a second render to show it.
  useEffect(() => {
    if (reveal === revealed.current || query !== searched || !loaded) return;
    const position = match
      ? entries.findIndex((entry) => entry.transcript_path === match.path)
      : -1;
    if (position >= 0 && (position < page.start - 1 || position >= page.end)) {
      page.showItem(position);
      return;
    }
    revealed.current = reveal;
    const mark = currentMark();
    mark?.scrollIntoView({ block: "center" });
    if (landing.current && !document.activeElement?.closest(TYPING_TARGETS)) {
      focusRowOf(mark);
    }
    landing.current = false;
  }, [reveal, match, query, searched, loaded, entries, page]);

  const currentMark = () =>
    listRef.current?.querySelector("mark[data-current='true']");

  const changeQuery = (next: string) => {
    setQuery(next);
    setCursor(null);
    setReveal((count) => count + 1);
  };
  /** From the find field back to the text, where Tab goes on. */
  const leaveFind = () => {
    const mark = currentMark();
    if (match && !mark) {
      // It is on another page.
      findRef.current?.blur();
      landing.current = true;
      setReveal((count) => count + 1);
    } else if (mark) {
      focusRowOf(mark);
      mark.scrollIntoView({ block: "nearest" });
    } else if (bodyRef.current) {
      focusPassage(passageInView(bodyRef.current, "[data-path]"));
    }
  };
  const stepMatch = (direction: 1 | -1) => {
    if (matches.length === 0) return;
    const { path, start } =
      matches[(matchIndex + direction + matches.length) % matches.length];
    setCursor({ path, start });
    setReveal((count) => count + 1);
  };

  const play = useCallback((entry: RecentTranscript) => {
    if (!entry.audio_path) return;
    setPlayback((current) =>
      current?.entry.transcript_path === entry.transcript_path
        ? { ...current, paused: !current.paused }
        : { entry, paused: false },
    );
  }, []);
  const setPaused = (paused: boolean) =>
    setPlayback((current) =>
      current && current.paused !== paused ? { ...current, paused } : current,
    );
  const playNext = () => {
    if (!playback) return;
    const { entry } = playback;
    const microphone =
      separateMicrophone(entry, labels) ?? playback.microphone ?? null;
    const next = autoPlayNext
      ? nextPlayableTranscript(
          entries,
          entry.transcript_path,
          microphone,
          labels,
        )
      : null;
    if (next) setPlayback({ entry: next, paused: false, microphone });
    else setPaused(true);
  };

  const { rows, selectAll, clear: clearSelection } = selection;
  const rowActions = useMemo(
    () => ({
      ...rows,
      play,
      menu: (path: string, open: boolean) => {
        if (open) {
          const row = listRef.current?.querySelector(
            `[data-path=${JSON.stringify(path)}]`,
          );
          wrongWord.current = row ? selectedWord(row) : "";
        }
        setMenuPath(open ? path : null);
      },
    }),
    [rows, play],
  );

  const selectClickedRow = (event: MouseEvent) => {
    const target = event.target as Element;
    const row = target.closest<HTMLElement>("[data-path]");
    // A press on a button or in the margin has done its work already, also when
    // it ends on the text.
    if (!row?.dataset.path || pressedControl.current || isControl(target))
      return;
    const { path } = row.dataset;
    // Dragging over words selects them, and a click lets go of them. A double
    // click takes one word, so its second half turns the row back.
    const turns =
      event.detail === 1
        ? !textWasSelected.current && !hasSelectedText(row)
        : event.detail === 2 && clickedPath.current === path;
    clickedPath.current = turns && event.detail === 1 ? path : null;
    if (turns && !visibilityBusy) rows.pick(path, event.shiftKey);
  };

  const copySelection = () =>
    void selectionCopy.copy(
      formatTranscriptsForCopy(selectedEntries, sourceLabels),
    );

  const setHidden = async (targets: Entries) => {
    const changed = await onSetHidden(targets, !hiddenList);
    if (!changed) return;
    selection.remove(new Set(targets.map((entry) => entry.transcript_path)));
    if (hiddenList) return;
    toast(
      targets.length === 1
        ? t("Transcript hidden")
        : t("{count} transcripts hidden", { count: targets.length }),
      {
        id: HIDDEN_TOAST,
        description: t("The files stay on your Mac."),
        action: {
          label: t("Undo"),
          onClick: () => void onSetHidden(targets, false),
        },
      },
    );
  };

  const moveToTrash = async (targets: Entries) => {
    setTrashTargets(null);
    const removed = await onTrash(targets);
    if (removed.size === 0) return;
    selection.remove(removed);
    setPlayback((current) =>
      current && removed.has(current.entry.transcript_path) ? null : current,
    );
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || isComposingKey(event)) return;
    const command = isPrimaryModifier(event) && !event.altKey && !event.shiftKey;
    if (event.target instanceof Element && event.target.closest(TYPING_TARGETS))
      return;
    // Physical keys: with a Korean layout `event.key` is a Hangul letter.
    if (command && event.code === "KeyA" && entries.length > 0) {
      event.preventDefault();
      selectAll();
    } else if (selectedCount === 0) {
      if (event.key !== "Escape" || query === "") return;
      event.preventDefault();
      changeQuery("");
    } else if (event.key === "Escape") {
      event.preventDefault();
      clearSelection();
    } else if (command && event.code === "KeyC" && !hasSelectedText()) {
      event.preventDefault();
      copySelection();
    }
  };
  useFindShortcut(findRef);
  const latestKeyDown = useRef(handleKeyDown);
  latestKeyDown.current = handleKeyDown;
  useEffect(() => {
    const handle = (event: KeyboardEvent) => latestKeyDown.current(event);
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);

  const usableModels = useMemo(
    () =>
      models
        .filter(({ status }) =>
          ["ready", "installed", "unloaded"].includes(status),
        )
        .sort(
          (left, right) =>
            Number(right.id === selectedModelId) -
            Number(left.id === selectedModelId),
        )
        .map(({ id }, _, usable) => ({
          id,
          label: formatModelLabel(id, usable),
        })),
    [models, selectedModelId],
  );

  const commands: TranscriptCommands = {
    hiddenList,
    models: usableModels,
    reportBlocker: (kind) =>
      reportBlockers
        ? reportBlockers[kind]
        : t("Set up a report provider in Settings › Integrations"),
    mergeBlocker: mergeRunning ? t("Another merge is running") : null,
    trashBlocker: trashRunning ? t("Moving other transcripts") : null,
    visibilityBlocker: visibilityBusy ? t("The list is being updated") : null,
    targetsFor: (entry) =>
      selection.selected.has(entry.transcript_path) ? selectedEntries : [entry],
    playingPath:
      playback && !playback.paused ? playback.entry.transcript_path : null,
    onPlay: play,
    onCopy: async (targets, format) => {
      const copied = await selectionCopy.copy(
        format === "text"
          ? targets.map((entry) => entry.text.trim()).join("\n")
          : formatTranscriptsForCopy(targets, sourceLabels),
      );
      if (copied) toast.success(t("Copied"));
    },
    onOpenFolder: (entry) =>
      onOpenFolder(entry.audio_path ?? entry.transcript_path),
    onRegenerate: (targets, modelId) =>
      onRegenerate(targets, modelId, formatModelLabel(modelId, [...models])),
    onCorrectWord: correctWord && (() => correctWord(wrongWord.current)),
    onMergeAudio,
    onReport,
    onSetHidden: (targets) => void setHidden(targets),
    onTrash: setTrashTargets,
  };

  // The day's count also covers files that iCloud keeps off this Mac.
  const knownCount = days.find((entry) => entry.day === day)?.count ?? 0;
  const loadedCount = (visibleByDay.get(day)?.length ?? 0) + hiddenCount;
  const cloudCount =
    loaded && !reloading ? Math.max(0, knownCount - loadedCount) : 0;
  const exportBlocker = exportRunning ? t("Another export is running") : null;
  const heading = dayLabel(day, todayDay);
  const contextEntry = pageEntries.find(
    (entry) => entry.transcript_path === contextPath,
  );

  const chooseDay = (next: string) => {
    setChosenDay(next === todayDay ? null : next);
    setViewWeekStart(null);
  };

  const showToday = () => {
    chooseDay(todayDay);
    // The button leaves with the other day. The keyboard goes on in the list.
    bodyRef.current?.focus({ preventScroll: true });
  };

  /** Shows the first match of another day, whatever this day was filtered by. */
  const openFoundDay = (next: string) => {
    chooseDay(next);
    setChosenSource(ALL_SOURCES);
    setMode("visible");
    setCursor(null);
    landing.current = true;
    setReveal((count) => count + 1);
  };

  let empty: ReactNode = null;
  if (loadError && !loaded) {
    empty = (
      <EmptyState
        icon={CircleAlertIcon}
        title={t("Could not read this day")}
        description={backendText(loadError)}
        action={
          <Button variant="outline" onClick={() => onReloadDay(day)}>
            {t("Try again")}
          </Button>
        }
      />
    );
  } else if (!loaded || (reloading && dayEntries.length === 0)) {
    empty = <LoadingLines />;
  } else if (dayEntries.length === 0 && cloudCount > 0) {
    empty = (
      <EmptyState
        icon={CloudDownloadIcon}
        title={t(
          cloudCount === 1
            ? "{count} transcript is in iCloud"
            : "{count} transcripts are in iCloud",
          { count: cloudCount },
        )}
        description={t("They are not on this Mac yet.")}
        action={
          <Button variant="outline" onClick={() => onReloadDay(day)}>
            {t("Download")}
          </Button>
        }
      />
    );
  } else if (entries.length === 0) {
    empty = (
      <EmptyDay
        dictations={chosenSource === "dictation"}
        hiddenList={hiddenList}
        hiddenCount={hiddenCount}
        isToday={day === todayDay}
        onShowList={() => setMode("visible")}
        onShowHidden={() => setMode("hidden")}
        onShowAllSources={() => setChosenSource(ALL_SOURCES)}
        onShowToday={showToday}
        onOpenCapture={onOpenCapture}
      />
    );
  }

  return (
    <TranscriptCommandsContext value={commands}>
      <Page
        slot="transcripts"
        title={t("Transcripts")}
        bodyRef={bodyRef}
        meta={
          !loaded
            ? null
            : filtered
              ? t("{shown} of {total}", {
                  shown: entries.length,
                  total: dayEntries.length,
                })
              : hiddenList
                ? t("{count} hidden", { count: dayEntries.length })
                : t(
                    dayEntries.length === 1
                      ? "{count} transcript"
                      : "{count} transcripts",
                    { count: dayEntries.length },
                  )
        }
        actions={
          <>
            {day === todayDay && weekStart === weekStartFor(todayDay) ? null : (
              <Button type="button" variant="outline" onClick={showToday}>
                {t("Today")}
              </Button>
            )}
            <HiddenToggle
              mode={mode}
              hiddenCount={hiddenCount}
              onModeChange={setMode}
            />
            {/* Up here it takes no line of its own away from the list. */}
            <SelectAll
              className="mr-0 h-8"
              total={entries.length}
              selected={selectedCount}
              disabled={visibilityBusy}
              onSelectAll={selectAll}
              onClear={clearSelection}
            />
            {entries.length > 0 ? (
              <CopyButton
                size="default"
                label={t(filtered || hiddenList ? "Copy shown" : "Copy day")}
                text={() => formatTranscriptsForCopy(entries, sourceLabels)}
              />
            ) : null}
            <TranscriptDayMenu
              entries={entries}
              exportDayBlocker={
                exportBlocker ??
                (loadedCount + knownCount === 0
                  ? t("Nothing was recorded this day")
                  : null)
              }
              exportAllBlocker={
                exportBlocker ??
                (days.length === 0 ? t("There are no transcripts yet") : null)
              }
              reloadBlocker={reloading ? t("Reloading now") : null}
              order={order}
              pageSize={pageSize}
              onExportDay={() => onExport(day)}
              onExportAll={() => onExport(null)}
              onReload={() => onReloadDay(day)}
              onSelectAll={selectAll}
              onOrderChange={setOrder}
              onPageSizeChange={setPageSize}
            />
          </>
        }
        toolbar={
          <>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <div className="-ml-1.5 shrink-0 narrow:mr-[-6px] narrow:w-full narrow:flex-1">
                <DatePagePicker
                  activeDay={day}
                  availableDays={availableDays}
                  todayDay={todayDay}
                  weekStart={weekStart}
                  earliestDay={earliestDay}
                  itemLabel="Transcript"
                  onSelectDay={chooseDay}
                  onPrevWeek={() => setViewWeekStart(addDays(weekStart, -7))}
                  onNextWeek={() => setViewWeekStart(addDays(weekStart, 7))}
                />
              </div>
              <div className="flex min-w-0 flex-auto items-center justify-end gap-2">
                <FindField
                  inputRef={findRef}
                  query={query}
                  position={matchIndex + 1}
                  total={matches.length}
                  onQueryChange={changeQuery}
                  onStep={stepMatch}
                  onLeave={leaveFind}
                />
                <Select value={source} onValueChange={setChosenSource}>
                  <SelectTrigger
                    aria-label={t("Transcript source")}
                    className="max-w-44 narrow:max-w-30 compact:narrow:max-w-32 narrow:shrink-0"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {sources.map((option) => (
                      <SelectItem key={option.id} value={option.id}>
                        {`${option.label} (${option.count})`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <OtherDays
              query={query}
              day={day}
              todayDay={todayDay}
              foundHere={matches.length > 0}
              visibleByDay={visibleByDay}
              reloadingDay={reloadingDay}
              onOpenDay={openFoundDay}
            />
            <TranscriptNotices notices={notices} />
          </>
        }
        floating={
          selectedCount > 0 || playback ? (
            <>
              {selectedCount > 0 ? (
                <SelectionBar count={selectedCount} onClear={clearSelection}>
                  {selectedCount === entries.length ? null : (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={selectAll}
                    >
                      {t("Select all")}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={t("Copy selected transcripts")}
                    onClick={copySelection}
                  >
                    {selectionCopy.copied ? (
                      <CheckIcon
                        data-icon="inline-start"
                        className="text-primary"
                      />
                    ) : (
                      <CopyIcon data-icon="inline-start" />
                    )}
                    {t(selectionCopy.copied ? "Copied" : "Copy")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={t(
                      hiddenList ? "Restore selected" : "Hide selected",
                    )}
                    disabled={visibilityBusy}
                    onClick={() => void setHidden(selectedEntries)}
                  >
                    {hiddenList ? (
                      <EyeIcon data-icon="inline-start" />
                    ) : (
                      <EyeOffIcon data-icon="inline-start" />
                    )}
                    {t(hiddenList ? "Restore" : "Hide")}
                  </Button>
                  <IconButton
                    label={t("Move selected transcripts to Trash")}
                    side="top"
                    disabled={trashRunning}
                    className="not-disabled:hover:bg-destructive/12 not-disabled:hover:text-destructive"
                    onClick={() => setTrashTargets(selectedEntries)}
                  >
                    <Trash2Icon />
                  </IconButton>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label={t("More actions for the selection")}
                      >
                        <EllipsisIcon />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      side="top"
                      align="end"
                      className="w-auto max-w-72 min-w-52"
                    >
                      <ProcessItems
                        targets={selectedEntries}
                        parts={DROPDOWN_PARTS}
                      />
                    </DropdownMenuContent>
                  </DropdownMenu>
                </SelectionBar>
              ) : null}
              {playback ? (
                <AudioPlayer
                  className="mx-auto max-w-[720px] not-first:mt-2"
                  path={playback.entry.audio_path as string}
                  label={t("Transcript player")}
                  title={playerTitle(
                    playback.entry,
                    day,
                    todayDay,
                    labelsOf(transcriptDay(playback.entry)),
                  )}
                  detail={playback.entry.text}
                  paused={playback.paused}
                  onPausedChange={setPaused}
                  onEnded={playNext}
                  onClose={() => setPlayback(null)}
                  actions={
                    autoPlayNext ? (
                      <span
                        title={t("Autoplay next is on")}
                        className="shrink-0 text-muted-foreground"
                      >
                        <ListVideoIcon aria-hidden="true" className="size-4" />
                        <span className="sr-only">
                          {t("Autoplay next is on")}
                        </span>
                      </span>
                    ) : null
                  }
                />
              ) : null}
            </>
          ) : null
        }
      >
        <div className="flex flex-wrap items-center gap-x-3 pt-3 pb-4 compact:py-1">
          <h2 className="text-2xl font-semibold tracking-[-0.018em] compact:text-base compact:tracking-normal">
            {heading.title}
          </h2>
          {heading.detail ? (
            <p className="pt-2 text-sm text-muted-foreground compact:pt-0">
              {heading.detail}
            </p>
          ) : null}
          {cloudCount > 0 && dayEntries.length > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => onReloadDay(day)}
            >
              <CloudDownloadIcon data-icon="inline-start" />
              {t("Download {count} more from iCloud", { count: cloudCount })}
            </Button>
          ) : null}
        </div>
        {hiddenList && visibilityAnnouncement ? (
          <p role="status" className="sr-only">
            {visibilityAnnouncement}
          </p>
        ) : null}
        {empty ?? (
          <ContextMenu
            onOpenChange={(open) => {
              if (!open) setContextPath(null);
            }}
          >
            <ContextMenuTrigger asChild className="select-auto">
              <ul
                ref={listRef}
                aria-label={t("Transcripts")}
                data-selecting={selectedCount > 0}
                className="group/list"
                onPointerDownCapture={(event) => {
                  // Opening a menu makes macOS select the word under the pointer,
                  // so only text that was selected before counts.
                  const row = (event.target as Element).closest("[data-path]");
                  textWasSelected.current =
                    row !== null && hasSelectedText(row);
                  pressedControl.current = isControl(event.target as Element);
                }}
                onMouseDown={(event) => {
                  // It extends the selected rows, not the selected words.
                  if (event.shiftKey && !textWasSelected.current)
                    event.preventDefault();
                }}
                onClick={selectClickedRow}
                onContextMenuCapture={(event) => {
                  const row = (event.target as Element).closest<HTMLElement>(
                    "[data-path]",
                  );
                  if (!row || textWasSelected.current) {
                    event.stopPropagation();
                    return;
                  }
                  // The word that the right click selected. It selects a space
                  // instead on the right half of the last letter.
                  wrongWord.current =
                    selectedWord(row) ||
                    selectWordAt(row, event.clientX, event.clientY);
                  window.getSelection()?.removeAllRanges();
                  setContextPath(row.dataset.path ?? null);
                }}
              >
                {lines.map((line) => {
                  const path = line.entry.transcript_path;
                  const playing = playback?.entry.transcript_path === path;
                  return (
                    <TranscriptRow
                      key={path}
                      {...line}
                      sourceLabels={labels}
                      selected={selection.selected.has(path)}
                      selectable={!visibilityBusy}
                      playback={
                        playing
                          ? playback.paused
                            ? "paused"
                            : "playing"
                          : null
                      }
                      menuOpen={contextPath === path}
                      query={matchedPaths.has(path) ? searched : ""}
                      currentMatch={match?.path === path ? match.start : null}
                      translation={translation}
                      actions={rowActions}
                    />
                  );
                })}
              </ul>
            </ContextMenuTrigger>
            <ContextMenuContent className="max-w-72 min-w-52">
              {contextEntry ? (
                <RowMenuItems entry={contextEntry} parts={CONTEXT_PARTS} />
              ) : null}
            </ContextMenuContent>
          </ContextMenu>
        )}
        {page.pageCount > 1 ? (
          <nav
            aria-label={t("Transcript pages")}
            className="mt-8 flex items-center gap-1 text-sm text-muted-foreground tabular-nums compact:mt-3"
          >
            <span className="mr-auto">
              {t("{start}–{end} of {total}", {
                start: page.start,
                end: page.end,
                total: page.total,
              })}
            </span>
            <span className="mr-1">
              {t("Page {page} of {count}", {
                page: page.page,
                count: page.pageCount,
              })}
            </span>
            <IconButton
              label={t("Previous Transcript page")}
              side="top"
              disabled={page.page === 1}
              onClick={() => page.turnPage(-1)}
            >
              <ChevronLeftIcon />
            </IconButton>
            <IconButton
              label={t("Next Transcript page")}
              side="top"
              disabled={page.page === page.pageCount}
              onClick={() => page.turnPage(1)}
            >
              <ChevronRightIcon />
            </IconButton>
          </nav>
        ) : null}
        {selectedCount > 0 && playback ? (
          <div aria-hidden="true" className="h-12" />
        ) : null}
      </Page>
      <TrashDialog
        targets={trashTargets}
        onClose={() => setTrashTargets(null)}
        onConfirm={(targets) => void moveToTrash(targets)}
      />
    </TranscriptCommandsContext>
  );
}

function focusRowOf(mark: Element | null | undefined) {
  const row = mark?.closest<HTMLElement>("[data-path]");
  if (row) focusPassage(row);
}

const pathOf = (entry: RecentTranscript) => entry.transcript_path;

function isControl(target: Element): boolean {
  return target.closest("button, a, [data-control]") !== null;
}

/** Text is selected, at least partly inside `node` when one is given. */
function hasSelectedText(node?: Element): boolean {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed) return false;
  return !node || selection.getRangeAt(0).intersectsNode(node);
}

function playerTitle(
  entry: RecentTranscript,
  shownDay: string,
  todayDay: string,
  sourceLabels: Readonly<Record<string, string>>,
): string {
  const day = formatLocalTimestamp(entry.recorded_at).slice(0, 10);
  return [
    formatLocalClock(entry.recorded_at),
    day && day !== shownDay ? dayLabel(day, todayDay).title : null,
    shownSourceLabel(
      entry,
      transcriptSource(entry, sourceLabels).label,
      sourceLabels,
    ),
  ]
    .filter(Boolean)
    .join(" · ");
}

function LoadingLines() {
  return (
    <div
      role="status"
      className="grid animate-in gap-5 pt-2 pl-14 delay-150 duration-180 fill-mode-backwards fade-in compact:gap-3 compact:pl-10"
    >
      <span className="sr-only">{t("Loading transcripts")}</span>
      {["w-4/5", "w-3/5", "w-2/3"].map((width) => (
        <Skeleton key={width} className={`h-4 ${width}`} />
      ))}
    </div>
  );
}

function EmptyDay({
  dictations,
  hiddenList,
  hiddenCount,
  isToday,
  onShowList,
  onShowHidden,
  onShowAllSources,
  onShowToday,
  onOpenCapture,
}: {
  dictations: boolean;
  hiddenList: boolean;
  hiddenCount: number;
  isToday: boolean;
  onShowList: () => void;
  onShowHidden: () => void;
  onShowAllSources: () => void;
  onShowToday: () => void;
  onOpenCapture?: () => void;
}) {
  const action = (label: string, onClick: () => void) => (
    <Button variant="outline" onClick={onClick}>
      {label}
    </Button>
  );
  if (hiddenList) {
    return (
      <EmptyState
        icon={EyeOffIcon}
        title={t(
          dictations
            ? "No hidden dictations on this day"
            : "No hidden transcripts on this day",
        )}
        description={t(
          "Hiding only takes a transcript off this list. Its files stay on your Mac.",
        )}
        action={action(t("Back to the list"), onShowList)}
      />
    );
  }
  if (dictations) {
    return (
      <EmptyState
        icon={MicIcon}
        title={t("No dictations on this day")}
        description={t("Text you dictate with a shortcut appears here.")}
        action={action(t("Show all sources"), onShowAllSources)}
      />
    );
  }
  if (hiddenCount > 0) {
    return (
      <EmptyState
        icon={EyeOffIcon}
        title={t("Every transcript of this day is hidden")}
        action={action(
          t("Show {count} hidden", { count: hiddenCount }),
          onShowHidden,
        )}
      />
    );
  }
  return (
    <EmptyState
      icon={MicIcon}
      title={t("No transcripts on this day")}
      description={t(
        isToday
          ? "Start input on Capture. What you say appears here as text."
          : "Nothing was recorded, or its files were removed.",
      )}
      action={
        isToday
          ? onOpenCapture && action(t("Open Capture"), onOpenCapture)
          : action(t("Go to today"), onShowToday)
      }
    />
  );
}
