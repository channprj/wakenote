import type { LucideIcon } from "lucide-react";
import {
  ArrowRightIcon,
  ChartColumnIcon,
  Settings2Icon,
  TextIcon,
} from "lucide-react";
import { useCommandState } from "cmdk";
import { Dialog as DialogPrimitive } from "radix-ui";
import { type RefObject, useEffect, useRef, useState } from "react";
import { shortcutHint } from "@/lib/primary-modifier";
import { formatLocalDay } from "@/components/DatePagePicker";
import { MatchPreview } from "@/components/meetings/MatchPreview";
import {
  searchWords,
  useTextSearch,
} from "@/components/meetings/use-text-search";
import {
  isSettingsSection,
  searchSettings,
  SETTINGS_INDEX,
  type SettingsSearchEntry,
  settingsSectionLabel,
} from "@/components/settings/search";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { keepWhileComposing } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";
import { t, translate } from "@/i18n";
import { commandFilter, NAME_END } from "@/lib/command-filter";
import { isComposingKey } from "@/lib/composition";
import { shortDay } from "@/lib/day-label";
import {
  PAGE_KEYWORDS,
  PRIMARY_NAV,
  type PrimaryRoute,
  type SettingsSection,
} from "@/lib/navigation";
import { searchSavedMeetings, searchTranscripts } from "@/lib/tauri-client";
import { transcriptDay } from "@/lib/transcript-history";
import { findInText, formatLocalClock } from "@/lib/transcript-reading";
import { localDateKey } from "@/lib/transcription-costs";
import type { MeetingMatch, RecentTranscript } from "@/lib/types";
import { NAV_ICONS } from "./AppSidebar";

export interface CommandAction {
  id: string;
  label: string;
  icon: LucideIcon;
  keywords?: string;
  /** Its keywords are the names of settings too, and those come first. */
  behindSettings?: boolean;
  /** Shown on the right, and the reason when the action is disabled. */
  hint?: string;
  shortcut?: string;
  disabled?: boolean;
  run: () => void;
}

/** Enough to recognize the right one; the pages find the rest. */
const SHOWN_TRANSCRIPTS = 12;
const SHOWN_MEETINGS = 5;

/** Both answers at once, so that no entry moves another one down later. */
async function searchRecordings(words: string) {
  const [transcripts, meetings] = await Promise.all([
    searchTranscripts(words, SHOWN_TRANSCRIPTS),
    searchSavedMeetings(words, { limit: SHOWN_MEETINGS }),
  ]);
  return { transcripts, meetings, total: transcripts.total + meetings.total };
}

interface CommandPaletteProps {
  actions: readonly CommandAction[];
  onNavigate: (route: PrimaryRoute) => void;
  onOpenSettings: (
    section: SettingsSection,
    label?: string,
    fallback?: string,
  ) => void;
  /** Opens a transcript with the words that found it. */
  onOpenTranscript: (entry: RecentTranscript, query: string) => void;
  /**
   * Opens a meeting at the first place where `words` were said, or at its top
   * when they are empty. Null opens the list of meetings that have the words.
   */
  onOpenMeeting: (id: string | null, words: string) => void;
}

/**
 * ⌘K: every page, action, and setting by name, and meetings and transcripts by
 * what was said. It opens and closes without animation because people open it many times
 * a day.
 */
export function CommandPalette({
  open,
  onOpenChange,
  ...commands
}: CommandPaletteProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/35" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          data-slot="command-palette"
          onEscapeKeyDown={keepWhileComposing}
          className="fixed top-[14vh] left-1/2 short:top-3 z-50 w-[calc(100vw-48px)] max-w-[560px] -translate-x-1/2 overflow-hidden rounded-2xl bg-popover text-popover-foreground shadow-pop outline-none"
        >
          <DialogPrimitive.Title className="sr-only">
            {t("Search and commands")}
          </DialogPrimitive.Title>
          <Commands {...commands} onClose={() => onOpenChange(false)} />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

interface Choice {
  id: string;
  /** The shown name. The English one is among the keywords. */
  label: string;
  /** Makes the entry unique, since a page and an action can share a name. */
  kind: string;
  icon: LucideIcon;
  keywords?: string[];
  detail?: string;
  shortcut?: string;
  disabled?: boolean;
  behindSettings?: boolean;
  /** Replaces the name for an entry that is found in another way. */
  value?: string;
  run: () => void;
}

const choiceValue = ({ value, label, kind }: Choice) =>
  value ?? `${label}${NAME_END}${kind}`;

function Commands({
  actions,
  onNavigate,
  onOpenSettings,
  onOpenTranscript,
  onOpenMeeting,
  onClose,
}: CommandPaletteProps & { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const words = searchWords(query);
  const { found, answered, searching, failed } = useTextSearch(
    query,
    searchRecordings,
  );
  const listRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);

  const page = (
    route: PrimaryRoute,
    label: string,
    icon: LucideIcon,
    shortcut?: string,
  ): Choice => ({
    id: route,
    label: translate(label),
    kind: "Page",
    icon,
    keywords: [label, ...PAGE_KEYWORDS[route].split(" ")],
    shortcut,
    run: () => onNavigate(route),
  });
  const pageChoices = [
    ...PRIMARY_NAV.map((item, index) =>
      page(item.id, item.label, NAV_ICONS[item.id], shortcutHint(String(index + 1))),
    ),
    page("settings", "Settings", Settings2Icon, shortcutHint(",")),
    page("costs", "Cloud usage", ChartColumnIcon),
  ];
  const actionChoices = actions.map((action): Choice => ({
    ...action,
    label: translate(action.label),
    kind: "Action",
    keywords: [action.label, ...(action.keywords?.split(" ") ?? [])],
    detail: action.hint,
  }));
  const setting = (entry: SettingsSearchEntry): Choice => {
    const place = isSettingsSection(entry)
      ? "Settings"
      : settingsSectionLabel(entry.section);
    return {
      id: `${entry.section}:${entry.label}`,
      label: translate(entry.label),
      kind: place,
      icon: Settings2Icon,
      keywords: [entry.label, ...(entry.keywords?.split(" ") ?? [])],
      detail: translate(place),
      run: () => onOpenSettings(entry.section, entry.label, entry.fallback),
    };
  };
  const settingChoices = SETTINGS_INDEX.map(setting);

  // Text that matches nothing yet is often only a syllable on its way to a
  // word, so the list of the last text stays until the recordings are searched.
  const transcriptsWith = (text: string) =>
    found?.transcripts.transcripts.filter(
      (entry) => findInText(entry.text, text).length > 0,
    ) ?? [];
  const meetingsWith = (text: string) =>
    found?.meetings.meetings.filter(({ title, passage }) =>
      [title, passage ?? ""].some((said) => findInText(said, text).length > 0),
    ) ?? [];
  const [listed, setListed] = useState("");
  const matches = (text: string) =>
    transcriptsWith(text).length > 0 ||
    meetingsWith(text).length > 0 ||
    [...pageChoices, ...actionChoices, ...settingChoices].some(
      (choice) => commandFilter(choiceValue(choice), text, choice.keywords) > 0,
    );
  if ((!searching || matches(words)) && listed !== words) setListed(words);
  // Only when nobody said these words, so that no setting hides a transcript.
  const loosely =
    searching || failed || listed !== words || matches(listed)
      ? []
      : searchSettings(listed).map((entry) => ({
          ...setting(entry),
          // cmdk has moved the entries of the words before. New ones stand in
          // the order of this search.
          id: `${listed}:${entry.section}:${entry.label}`,
          value: `${NAME_END}${listed}${entry.section}:${entry.label}`,
          keywords: [listed],
        }));
  const transcripts = transcriptsWith(listed);
  const meetings = meetingsWith(listed);
  const beyond = (group: { total: number } | undefined, shown: number) =>
    group && answered === listed && group.total > shown ? group.total : 0;
  const allTranscripts = beyond(found?.transcripts, SHOWN_TRANSCRIPTS);
  const allMeetings = beyond(found?.meetings, SHOWN_MEETINGS);
  const cloudTranscripts = found?.transcripts.in_icloud ?? 0;
  const cloudMeetings = found?.meetings.in_icloud ?? 0;
  const inCloud = cloudTranscripts + cloudMeetings;
  /** The text for which Enter was pressed before its entries were there. */
  const entered = useRef<string | null>(null);

  const run = (action: () => void) => () => {
    onClose();
    action();
  };
  const group = (heading: string, choices: readonly Choice[]) => (
    <CommandGroup heading={heading}>
      {choices.map((choice) => (
        <CommandItem
          key={choice.id}
          value={choiceValue(choice)}
          keywords={choice.keywords}
          disabled={choice.disabled}
          onSelect={run(choice.run)}
        >
          <choice.icon aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{choice.label}</span>
          {choice.detail ? (
            <span className="text-xs text-muted-foreground">
              {choice.detail}
            </span>
          ) : null}
          {choice.shortcut ? <Kbd>{choice.shortcut}</Kbd> : null}
        </CommandItem>
      ))}
    </CommandGroup>
  );
  const pages = group(t("Go to"), pageChoices);
  const actionEntries = group(t("Actions"), actionChoices);
  const best = (choices: readonly Choice[]) =>
    Math.max(
      0,
      ...choices.map((choice) =>
        commandFilter(choiceValue(choice), listed, choice.keywords),
      ),
    );
  // An action found by a word that it does not show must not come before a
  // setting with that name: Enter would run it.
  const settingsRank = best(settingChoices);
  const settingsFirst =
    listed !== "" &&
    settingsRank >= best(actionChoices) &&
    settingsRank > best(actionChoices.filter((one) => !one.behindSettings));
  const today = formatLocalDay(new Date());
  return (
    <Command
      label={t("Search and commands")}
      loop
      filter={commandFilter}
      onKeyDown={(event) => {
        if (isComposingKey(event.nativeEvent)) return;
        entered.current = null;
        // The highlighted entry belongs to the text before.
        if (event.key !== "Enter" || listed === words) return;
        event.preventDefault();
        entered.current = words;
      }}
      // WebKit also reports a move when the list moves under a resting pointer,
      // and that must not change what Enter runs.
      onPointerMoveCapture={(event) => {
        if (event.movementX === 0 && event.movementY === 0) {
          event.stopPropagation();
        }
      }}
    >
      <LateEnter entered={entered} listRef={listRef} />
      <CommandInput
        asChild
        value={listed}
        onValueChange={(next) => {
          if (!searching) setHeight(listRef.current?.offsetHeight ?? 0);
          setQuery(next);
        }}
      >
        {/* The field shows what is typed; the list follows `listed`. */}
        <input
          value={query}
          placeholder={t("Search pages, settings, meetings, and transcripts")}
        />
      </CommandInput>
      {searching ? (
        // The delay starts over with each key, so only a slow search shows it.
        <span
          key={words}
          aria-hidden="true"
          className="absolute top-4.5 right-4 animate-in bg-popover text-muted-foreground delay-500 fill-mode-backwards fade-in"
        >
          <Spinner />
        </span>
      ) : null}
      <CommandList
        ref={listRef}
        style={searching ? { minHeight: height } : undefined}
      >
        <CommandEmpty>
          {searching
            ? t("Searching…")
            : failed
              ? t("Could not search meetings and transcripts")
              : inCloud > 0
                ? t("Nothing matches on this Mac")
                : t("Nothing matches")}
        </CommandEmpty>
        {/* A name typed here means the page first, not an action that starts. */}
        {listed ? pages : null}
        {settingsFirst ? null : actionEntries}
        {listed ? null : pages}
        {group(t("Settings"), loosely.length > 0 ? loosely : settingChoices)}
        {settingsFirst ? actionEntries : null}
        {meetings.length > 0 ? (
          <CommandGroup heading={t("Meetings")}>
            {meetings.map((meeting) => (
              <CommandItem
                key={meeting.id}
                // cmdk ranks an item again only when its value changes.
                value={`${NAME_END}${listed}${meeting.id}`}
                keywords={[listed]}
                onSelect={run(() =>
                  onOpenMeeting(meeting.id, meeting.passage ? listed : ""),
                )}
              >
                <NAV_ICONS.meetings aria-hidden="true" />
                <MeetingText meeting={meeting} words={listed} />
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {shortDay(localDateKey(new Date(meeting.created_at)), today)}{" "}
                  {formatLocalClock(meeting.created_at)}
                </span>
              </CommandItem>
            ))}
            {allMeetings > 0 ? (
              <CommandItem
                value={`${NAME_END}${listed} meetings`}
                keywords={[listed]}
                onSelect={run(() => onOpenMeeting(null, listed))}
              >
                <ArrowRightIcon aria-hidden="true" />
                {t("Show all {count} meetings", { count: allMeetings })}
              </CommandItem>
            ) : null}
          </CommandGroup>
        ) : null}
        {transcripts.length > 0 ? (
          <CommandGroup heading={t("Transcripts")}>
            {transcripts.map((entry) => (
              <CommandItem
                key={entry.transcript_path}
                value={`${NAME_END}${listed}${entry.transcript_path}`}
                keywords={[listed]}
                onSelect={run(() => onOpenTranscript(entry, listed))}
              >
                <TextIcon aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">
                  <MatchPreview text={entry.text} words={listed} />
                </span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {shortDay(transcriptDay(entry), today)}{" "}
                  {formatLocalClock(entry.recorded_at)}
                </span>
              </CommandItem>
            ))}
            {allTranscripts > 0 ? (
              <CommandItem
                value={`${NAME_END}${listed}`}
                keywords={[listed]}
                onSelect={run(() => onOpenTranscript(transcripts[0], listed))}
              >
                <ArrowRightIcon aria-hidden="true" />
                {t("Show all {count} transcripts", { count: allTranscripts })}
              </CommandItem>
            ) : null}
          </CommandGroup>
        ) : null}
      </CommandList>
      {inCloud > 0 ? (
        <p
          role="status"
          className="border-t px-4 py-2 text-xs text-muted-foreground"
        >
          {notSearched(cloudMeetings, cloudTranscripts)}
        </p>
      ) : null}
    </Command>
  );
}

/** What was left out, in one whole sentence for each mix of the two. */
function notSearched(meetings: number, transcripts: number) {
  if (meetings === 0) {
    return t(
      transcripts === 1
        ? "{count} transcript is in iCloud and was not searched"
        : "{count} transcripts are in iCloud and were not searched",
      { count: transcripts },
    );
  }
  if (transcripts === 0) {
    return t(
      meetings === 1
        ? "{count} meeting is in iCloud and was not searched"
        : "{count} meetings are in iCloud and were not searched",
      { count: meetings },
    );
  }
  return t("{meetings} and {transcripts} are in iCloud and were not searched", {
    meetings: t(meetings === 1 ? "{count} meeting" : "{count} meetings", {
      count: meetings,
    }),
    transcripts: t(
      transcripts === 1 ? "{count} transcript" : "{count} transcripts",
      { count: transcripts },
    ),
  });
}

/** The name of a found meeting, and what was said in it if that matches. */
function MeetingText({
  meeting: { title, passage },
  words,
}: {
  meeting: MeetingMatch;
  words: string;
}) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate">{title}</span>
      {passage ? (
        <span className="block truncate text-xs text-muted-foreground">
          <MatchPreview text={passage} words={words} />
        </span>
      ) : null}
    </span>
  );
}

/**
 * Runs the first entry for the text that Enter was pressed for, as soon as the
 * list has it. cmdk highlights that entry a moment after it changes the list.
 */
function LateEnter({
  entered,
  listRef,
}: {
  entered: RefObject<string | null>;
  listRef: RefObject<HTMLElement | null>;
}) {
  const search = useCommandState((state) => state.search);
  const highlighted = useCommandState((state) => state.value);
  useEffect(() => {
    if (!search || entered.current !== search) return;
    const first = listRef.current?.querySelector<HTMLElement>(
      '[cmdk-item]:not([aria-disabled="true"])',
    );
    if (first?.getAttribute("aria-selected") !== "true") return;
    entered.current = null;
    first.click();
  }, [entered, highlighted, listRef, search]);
  return null;
}
