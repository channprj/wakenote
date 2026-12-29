import type { LucideIcon } from "lucide-react";
import { Settings2Icon } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  SETTINGS_SEARCH,
  settingsSectionLabel,
  type SettingsSearchEntry,
} from "@/components/settings/search";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { PRIMARY_NAV, type PrimaryRoute } from "@/lib/navigation";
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

/**
 * ⌘K: every page, action, and setting by name. It opens and closes without
 * animation because people open it many times a day.
 */
export function CommandPalette({
  open,
  onOpenChange,
  actions,
  onNavigate,
  onOpenSetting,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: readonly CommandAction[];
  onNavigate: (route: PrimaryRoute) => void;
  onOpenSetting: (entry: SettingsSearchEntry) => void;
}) {
  const run = (action: () => void) => () => {
    onOpenChange(false);
    action();
  };
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/35" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          data-slot="command-palette"
          className="fixed top-[14vh] left-1/2 z-50 w-[calc(100vw-48px)] max-w-[560px] -translate-x-1/2 overflow-hidden rounded-2xl bg-popover text-popover-foreground shadow-pop outline-none"
        >
          <DialogPrimitive.Title className="sr-only">
            Search and commands
          </DialogPrimitive.Title>
          <Command label="Search and commands" loop>
            <CommandInput placeholder="Search pages, actions, and settings" />
            <CommandList>
              <CommandEmpty>Nothing matches</CommandEmpty>
              <CommandGroup heading="Actions">
                {actions.map((action) => {
                  const Icon = action.icon;
                  return (
                    <CommandItem
                      key={action.id}
                      value={`action ${action.label}`}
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
              <CommandGroup heading="Go to">
                {PRIMARY_NAV.map((item, index) => {
                  const Icon = NAV_ICONS[item.id];
                  return (
                    <CommandItem
                      key={item.id}
                      value={`page ${item.label}`}
                      onSelect={run(() => onNavigate(item.id))}
                    >
                      <Icon aria-hidden="true" />
                      <span className="flex-1">{item.label}</span>
                      <Kbd>⌘{index + 1}</Kbd>
                    </CommandItem>
                  );
                })}
                <CommandItem
                  value="page Settings"
                  onSelect={run(() => onNavigate("settings"))}
                >
                  <Settings2Icon aria-hidden="true" />
                  <span className="flex-1">Settings</span>
                  <Kbd>⌘,</Kbd>
                </CommandItem>
              </CommandGroup>
              <CommandGroup heading="Settings">
                {SETTINGS_SEARCH.map((entry) => (
                  <CommandItem
                    key={`${entry.section}:${entry.label}`}
                    value={`setting ${entry.label} ${settingsSectionLabel(entry.section)}`}
                    keywords={entry.keywords?.split(" ")}
                    onSelect={run(() => onOpenSetting(entry))}
                  >
                    <Settings2Icon aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">
                      {entry.label}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {settingsSectionLabel(entry.section)}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
