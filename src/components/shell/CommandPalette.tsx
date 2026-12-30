import type { LucideIcon } from "lucide-react";
import { ChartColumnIcon, Settings2Icon, TextIcon } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useState } from "react";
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
import { formatLocalClock, matchPreview } from "@/lib/transcript-reading";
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

function Commands({
  actions,
  onNavigate,
  onOpenSettings,
  onOpenTranscript,
  onClose,
}: CommandPaletteProps & { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const words = query.trim();
  const { found, searching } = useTranscriptSearch(query, SHOWN_TRANSCRIPTS);
  const run = (action: () => void) => () => {
    onClose();
    action();
  };
  const page = (
    route: PrimaryRoute,
    label: string,
    Icon: LucideIcon,
    shortcut?: string,
  ) => (
    <CommandItem
      key={route}
      value={`${label}${NAME_END}Page`}
      keywords={PAGE_KEYWORDS[route].split(" ")}
      onSelect={run(() => onNavigate(route))}
    >
      <Icon aria-hidden="true" />
      <span className="flex-1">{label}</span>
      {shortcut ? <Kbd>{shortcut}</Kbd> : null}
    </CommandItem>
  );
  const pages = (
    <CommandGroup heading="Go to">
      {PRIMARY_NAV.map((item, index) =>
        page(item.id, item.label, NAV_ICONS[item.id], `⌘${index + 1}`),
      )}
      {page("settings", "Settings", Settings2Icon, "⌘,")}
      {page("costs", "Cloud usage", ChartColumnIcon)}
    </CommandGroup>
  );
  const today = formatLocalDay(new Date());
  return (
    <Command label="Search and commands" loop filter={commandFilter}>
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="Search pages, actions, settings, and transcripts"
      />
      <CommandList>
        <CommandEmpty>
          {searching ? "Searching transcripts…" : "Nothing matches"}
        </CommandEmpty>
        {/* A name typed here means the page first, not an action that starts. */}
        {words ? pages : null}
        <CommandGroup heading="Actions">
          {actions.map((action) => {
            const Icon = action.icon;
            return (
              <CommandItem
                key={action.id}
                value={`${action.label}${NAME_END}Action`}
                keywords={action.keywords?.split(" ")}
                disabled={action.disabled}
                onSelect={run(action.run)}
              >
                <Icon aria-hidden="true" />
                <span className="flex-1">{action.label}</span>
                {action.hint ? (
                  <span className="text-xs text-muted-foreground">
                    {action.hint}
                  </span>
                ) : null}
                {action.shortcut ? <Kbd>{action.shortcut}</Kbd> : null}
              </CommandItem>
            );
          })}
        </CommandGroup>
        {words ? null : pages}
        <CommandGroup heading="Settings">
          {SETTINGS_SECTIONS.map(({ id, label }) => (
            <CommandItem
              key={id}
              value={`${label}${NAME_END}Settings`}
              keywords={["settings", "설정"]}
              onSelect={run(() => onOpenSettings(id))}
            >
              <Settings2Icon aria-hidden="true" />
              <span className="flex-1">{label}</span>
              <span className="text-xs text-muted-foreground">Settings</span>
            </CommandItem>
          ))}
          {SETTINGS_SEARCH.map((entry) => (
            <CommandItem
              key={`${entry.section}:${entry.label}`}
              value={`${entry.label}${NAME_END}${settingsSectionLabel(entry.section)}`}
              keywords={entry.keywords?.split(" ")}
              onSelect={run(() =>
                onOpenSettings(entry.section, entry.label, entry.fallback),
              )}
            >
              <Settings2Icon aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{entry.label}</span>
              <span className="text-xs text-muted-foreground">
                {settingsSectionLabel(entry.section)}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
        {found.length > 0 ? (
          <CommandGroup heading="Transcripts">
            {found.map((entry) => {
              const preview = matchPreview(entry.text, words);
              return (
                <CommandItem
                  key={entry.transcript_path}
                  // cmdk ranks an item again only when its value changes.
                  value={`${NAME_END}${words}${entry.transcript_path}`}
                  keywords={[words]}
                  onSelect={run(() => onOpenTranscript(entry, words))}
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
          </CommandGroup>
        ) : null}
      </CommandList>
    </Command>
  );
}
