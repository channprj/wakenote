import type { LucideIcon } from "lucide-react";
import {
  ArrowRightIcon,
  ChartColumnIcon,
  Settings2Icon,
  TextIcon,
} from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useRef, useState } from "react";
import { formatLocalDay } from "@/components/DatePagePicker";
import {
  SETTINGS_SEARCH,
  settingsSectionLabel,
} from "@/components/settings/search";
import { useTranscriptSearch } from "@/components/transcripts/use-transcript-search";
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
import { commandFilter, NAME_END } from "@/lib/command-filter";
import { shortDay } from "@/lib/day-label";
import {
  PAGE_KEYWORDS,
  PRIMARY_NAV,
  type PrimaryRoute,
  SETTINGS_SECTIONS,
  type SettingsSection,
} from "@/lib/navigation";
import { transcriptDay } from "@/lib/transcript-history";
import {
  findInText,
  formatLocalClock,
  matchPreview,
} from "@/lib/transcript-reading";
import type { RecentTranscript } from "@/lib/types";
import { NAV_ICONS } from "./AppSidebar";

export interface CommandAction {
  id: string;
  label: string;
  icon: LucideIcon;
  keywords?: string;
  /** Shown on the right, and the reason when the action is disabled. */
  hint?: string;
  shortcut?: string;
  disabled?: boolean;
  run: () => void;
}

/** Enough to recognize the right one; the Transcripts page finds the rest. */
const SHOWN_TRANSCRIPTS = 12;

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
}

/**
 * ⌘K: every page, action, and setting by name, and transcripts by what was
 * said. It opens and closes without animation because people open it many times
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
          className="fixed top-[14vh] left-1/2 z-50 w-[calc(100vw-48px)] max-w-[560px] -translate-x-1/2 overflow-hidden rounded-2xl bg-popover text-popover-foreground shadow-pop outline-none"
        >
          <DialogPrimitive.Title className="sr-only">
            Search and commands
          </DialogPrimitive.Title>
          <Commands {...commands} onClose={() => onOpenChange(false)} />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

interface Choice {
  id: string;
  label: string;
  /** Makes the entry unique, since a page and an action can share a name. */
  kind: string;
  icon: LucideIcon;
  keywords?: string[];
  detail?: string;
  shortcut?: string;
  disabled?: boolean;
  run: () => void;
}

const choiceValue = ({ label, kind }: Choice) => `${label}${NAME_END}${kind}`;

function Commands({
  actions,
  onNavigate,
  onOpenSettings,
  onOpenTranscript,
  onClose,
}: CommandPaletteProps & { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const words = query.trim();
  const { found, answered, searching, failed } = useTranscriptSearch(
    query,
    SHOWN_TRANSCRIPTS,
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
    label,
    kind: "Page",
    icon,
    keywords: PAGE_KEYWORDS[route].split(" "),
    shortcut,
    run: () => onNavigate(route),
  });
  const pageChoices = [
    ...PRIMARY_NAV.map((item, index) =>
      page(item.id, item.label, NAV_ICONS[item.id], `⌘${index + 1}`),
    ),
    page("settings", "Settings", Settings2Icon, "⌘,"),
    page("costs", "Cloud usage", ChartColumnIcon),
  ];
  const actionChoices = actions.map((action): Choice => ({
    ...action,
    kind: "Action",
    keywords: action.keywords?.split(" "),
    detail: action.hint,
  }));
  const settingChoices = [
    ...SETTINGS_SECTIONS.map(({ id, label }): Choice => ({
      id,
      label,
      kind: "Settings",
      icon: Settings2Icon,
      keywords: ["settings", "설정"],
      detail: "Settings",
      run: () => onOpenSettings(id),
    })),
    ...SETTINGS_SEARCH.map((entry): Choice => {
      const section = settingsSectionLabel(entry.section);
      return {
        id: `${entry.section}:${entry.label}`,
        label: entry.label,
        kind: section,
        icon: Settings2Icon,
        keywords: entry.keywords?.split(" "),
        detail: section,
        run: () => onOpenSettings(entry.section, entry.label, entry.fallback),
      };
    }),
  ];

  // Text that matches nothing yet is often only a syllable on its way to a
  // word, so the list of the last text stays until the transcripts are searched.
  const transcriptsWith = (text: string) =>
    found?.transcripts.filter(
      (entry) => findInText(entry.text, text).length > 0,
    ) ?? [];
  const [listed, setListed] = useState("");
  const current =
    !searching ||
    transcriptsWith(words).length > 0 ||
    [...pageChoices, ...actionChoices, ...settingChoices].some(
      (choice) =>
        commandFilter(choiceValue(choice), words, choice.keywords) > 0,
    );
  if (current && listed !== words) setListed(words);
  const transcripts = transcriptsWith(listed);
  const inCloud = found?.in_icloud ?? 0;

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
  const pages = group("Go to", pageChoices);
  const today = formatLocalDay(new Date());
  return (
    <Command
      label="Search and commands"
      loop
      filter={commandFilter}
      onKeyDown={(event) => {
        // The highlighted entry belongs to the text before.
        if (event.key === "Enter" && listed !== words) event.preventDefault();
      }}
      // WebKit also reports a move when the list moves under a resting pointer,
      // and that must not change what Enter runs.
      onPointerMoveCapture={(event) => {
        if (event.movementX === 0 && event.movementY === 0) {
          event.stopPropagation();
        }
      }}
    >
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
          placeholder="Search pages, actions, settings, and transcripts"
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
            ? "Searching transcripts…"
            : failed
              ? "Could not search the transcripts"
              : inCloud > 0
                ? "Nothing matches on this Mac"
                : "Nothing matches"}
        </CommandEmpty>
        {/* A name typed here means the page first, not an action that starts. */}
        {listed ? pages : null}
        {group("Actions", actionChoices)}
        {listed ? null : pages}
        {group("Settings", settingChoices)}
        {transcripts.length > 0 ? (
          <CommandGroup heading="Transcripts">
            {transcripts.map((entry) => {
              const preview = matchPreview(entry.text, listed);
              return (
                <CommandItem
                  key={entry.transcript_path}
                  // cmdk ranks an item again only when its value changes.
                  value={`${NAME_END}${listed}${entry.transcript_path}`}
                  keywords={[listed]}
                  onSelect={run(() => onOpenTranscript(entry, listed))}
                >
                  <TextIcon aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">
                    {preview?.before}
                    <mark>{preview?.match}</mark>
                    {preview?.after}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {shortDay(transcriptDay(entry), today)}{" "}
                    {formatLocalClock(entry.recorded_at)}
                  </span>
                </CommandItem>
              );
            })}
            {found && answered === listed && found.total > SHOWN_TRANSCRIPTS ? (
              <CommandItem
                value={`${NAME_END}${listed}`}
                keywords={[listed]}
                onSelect={run(() => onOpenTranscript(transcripts[0], listed))}
              >
                <ArrowRightIcon aria-hidden="true" />
                Show all {found.total} transcripts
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
          {inCloud} {inCloud === 1 ? "transcript is" : "transcripts are"} in
          iCloud and {inCloud === 1 ? "was" : "were"} not searched
        </p>
      ) : null}
    </Command>
  );
}
