import { Command } from "cmdk";
import {
  ArrowLeftIcon,
  AudioLinesIcon,
  BookAIcon,
  CaptionsIcon,
  HardDriveIcon,
  KeyboardIcon,
  type LucideIcon,
  MicIcon,
  PlugIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  XIcon,
} from "lucide-react";
import { Tabs } from "radix-ui";
import { type ReactNode, useRef, useState } from "react";
import { shortcutHint } from "@/lib/primary-modifier";
import { AppUpdateButton } from "@/components/shell/AppUpdates";
import {
  NavHighlight,
  NavItem,
  Sidebar,
  useNavHighlight,
} from "@/components/shell/Sidebar";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useFindShortcut } from "@/hooks/use-find-shortcut";
import { t, translate } from "@/i18n";
import { isComposingKey } from "@/lib/composition";
import { SETTINGS_SECTIONS, type SettingsSection } from "@/lib/navigation";
import {
  isSettingsSection,
  searchSettings,
  settingsSectionLabel,
  type SettingsSearchEntry,
} from "./search";

const SECTION_ICONS: Record<SettingsSection, LucideIcon> = {
  general: SlidersHorizontalIcon,
  audio: MicIcon,
  models: AudioLinesIcon,
  dictation: KeyboardIcon,
  dictionary: BookAIcon,
  subtitles: CaptionsIcon,
  storage: HardDriveIcon,
  integrations: PlugIcon,
};

/**
 * Replaces the main sidebar while Settings is open. Must sit inside the
 * settings `Tabs` root, whose panels are the settings pages.
 */
export function SettingsSidebar({
  section,
  onBack,
  onJump,
  capsule,
}: {
  section: SettingsSection;
  onBack: () => void;
  onJump: (entry: SettingsSearchEntry) => void;
  capsule?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [finding, setFinding] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useFindShortcut(inputRef);
  const searching = query.trim() !== "";
  const { listRef, pillRef } = useNavHighlight<HTMLDivElement>(
    `${section}:${searching}`,
  );
  const clear = () => {
    setQuery("");
    inputRef.current?.focus();
  };

  return (
    <Sidebar
      // Typing and results need the room that the rail gives to the page.
      rail={finding || searching ? undefined : 600}
      label={t("Settings sidebar")}
      // The same footer as beside the pages, so the capsule stays where it is.
      footer={
        <>
          {capsule}
          <AppUpdateButton />
        </>
      }
    >
      <button
        type="button"
        onClick={onBack}
        className="mb-3 flex h-8 shrink-0 items-center gap-2.5 rounded-md px-2.5 text-sm font-semibold transition-colors outline-none hover:bg-foreground/5 focus-visible:ring-3 focus-visible:ring-focus rail:justify-center rail:px-0"
      >
        <ArrowLeftIcon
          className="size-4 text-muted-foreground"
          aria-hidden="true"
        />
        <span className="rail:sr-only">{t("Settings")}</span>
      </button>
      <Command
        label={t("Search settings")}
        // Its own filter leaves results that appear together unsorted.
        shouldFilter={false}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="relative mb-3 shrink-0">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground rail:left-[calc(50%-var(--spacing)*2)]"
          />
          <Command.Input
            ref={inputRef}
            value={query}
            onValueChange={setQuery}
            onFocus={() => setFinding(true)}
            onBlur={() => setFinding(false)}
            placeholder={t("Search settings")}
            className="h-8 w-full rounded-md bg-foreground/5 pr-8 pl-9 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-focus rail:cursor-default rail:px-0 rail:placeholder:text-transparent"
            onKeyDown={(event) => {
              if (isComposingKey(event.nativeEvent)) return;
              if (event.key === "Escape" && searching) {
                event.stopPropagation();
                clear();
              }
            }}
          />
          {searching ? (
            <button
              type="button"
              aria-label={t("Clear search")}
              onClick={clear}
              // The list around this button opens its first result on Enter.
              onKeyDown={(event) => event.stopPropagation()}
              className="absolute top-1 right-1 grid size-target place-items-center rounded-md text-muted-foreground hover:text-foreground"
            >
              <XIcon className="size-3.5" aria-hidden="true" />
            </button>
          ) : query === "" ? (
            <Kbd className="pointer-events-none absolute top-1.5 right-2 rail:hidden">
              {shortcutHint("F")}
            </Kbd>
          ) : null}
        </div>
        {searching ? (
          <Command.List className="min-h-0 flex-1 overflow-y-auto pb-3">
            <Command.Empty className="px-2.5 py-6 text-center text-sm text-muted-foreground">
              {t("No matching setting")}
            </Command.Empty>
            {searchSettings(query).map((entry) => (
              <Command.Item
                key={`${entry.section}:${entry.label}`}
                value={`${entry.section}:${entry.label}`}
                onSelect={() => {
                  setQuery("");
                  onJump(entry);
                }}
                className="rounded-md px-2.5 py-1.5 data-[selected=true]:bg-foreground/8"
              >
                <span className="block text-sm font-medium">
                  {translate(entry.label)}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {isSettingsSection(entry)
                    ? t("Section")
                    : t(settingsSectionLabel(entry.section))}
                </span>
              </Command.Item>
            ))}
          </Command.List>
        ) : (
          <Tabs.List
            ref={listRef}
            aria-label={t("Settings sections")}
            // Radix would open the first or last section with these keys.
            onKeyDownCapture={(event) => {
              const page = document.querySelector('[data-slot="page-body"]');
              const step = (page?.clientHeight ?? 0) * 0.9;
              const top = {
                PageDown: step,
                PageUp: -step,
                End: page?.scrollHeight,
                Home: -(page?.scrollHeight ?? 0),
              }[event.key];
              if (top === undefined) return;
              event.preventDefault();
              event.stopPropagation();
              page?.scrollBy({ top });
            }}
            className="relative flex flex-col gap-0.5"
          >
            <NavHighlight ref={pillRef} />
            {SETTINGS_SECTIONS.map((item) => (
              <Tooltip key={item.id}>
                <Tabs.Trigger
                  value={item.id}
                  asChild
                  // A tab opens its section on focus, for the arrow keys. Focus
                  // that comes back from a dialog or another window must not.
                  onFocus={(event) => {
                    const list = listRef.current;
                    if (list?.contains(event.relatedTarget)) return;
                    // The tab list takes note of the focus unless it is stopped.
                    if (section === item.id) return;
                    event.preventDefault();
                    list
                      ?.querySelector<HTMLElement>('[data-active="true"]')
                      ?.focus();
                  }}
                >
                  <TooltipTrigger asChild>
                    <NavItem
                      icon={SECTION_ICONS[item.id]}
                      label={t(item.label)}
                      active={section === item.id}
                    />
                  </TooltipTrigger>
                </Tabs.Trigger>
                <TooltipContent
                  side="right"
                  sideOffset={8}
                  className="min-[600px]:hidden"
                >
                  {t(item.label)}
                </TooltipContent>
              </Tooltip>
            ))}
          </Tabs.List>
        )}
      </Command>
    </Sidebar>
  );
}
