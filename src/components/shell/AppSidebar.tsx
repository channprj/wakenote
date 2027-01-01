import {
  ActivityIcon,
  AudioLinesIcon,
  FileTextIcon,
  type LucideIcon,
  MessagesSquareIcon,
  ScrollTextIcon,
  SearchIcon,
  Settings2Icon,
  WebhookIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Kbd } from "@/components/ui/kbd";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { t } from "@/i18n";
import { shortcutHint } from "@/lib/primary-modifier";
import { PRIMARY_NAV, type PrimaryRoute } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { AppUpdateButton } from "./AppUpdates";
import {
  NavHighlight,
  NavItem,
  railHiddenClass,
  Sidebar,
  useNavHighlight,
} from "./Sidebar";

export const NAV_ICONS: Record<(typeof PRIMARY_NAV)[number]["id"], LucideIcon> =
  {
    capture: AudioLinesIcon,
    transcripts: ScrollTextIcon,
    meetings: MessagesSquareIcon,
    reports: FileTextIcon,
    activity: ActivityIcon,
    webhooks: WebhookIcon,
  };

/** The first tool after the everyday screens; a gap separates the two groups. */
const FIRST_SECONDARY_ROUTE: PrimaryRoute = "activity";

function attentionCountLabel(count: number): string {
  return count > 99 ? "99+" : String(count);
}

export function AppSidebar({
  activeRoute,
  queueAttentionCount,
  queueAttentionTone,
  onNavigate,
  onOpenCommands,
  capsule,
}: {
  activeRoute: PrimaryRoute;
  queueAttentionCount: number;
  queueAttentionTone: "warning" | "danger";
  onNavigate: (route: PrimaryRoute) => void;
  onOpenCommands: () => void;
  capsule?: ReactNode;
}) {
  const { listRef, pillRef } = useNavHighlight<HTMLElement>(activeRoute);
  return (
    <Sidebar
      label={t("Sidebar")}
      footer={
        <>
          {capsule}
          <AppUpdateButton />
        </>
      }
    >
      <button
        type="button"
        aria-label={t("Search and commands")}
        onClick={onOpenCommands}
        className="mb-3 flex h-8 shrink-0 items-center gap-2.5 rounded-md bg-foreground/5 px-2.5 text-sm text-muted-foreground transition-colors outline-none select-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-3 focus-visible:ring-focus max-[900px]:justify-center max-[900px]:px-0"
      >
        <SearchIcon className="size-4 shrink-0" aria-hidden="true" />
        <span className={cn("flex-1 text-left", railHiddenClass)}>
          {t("Search")}
        </span>
        <Kbd className={cn("bg-transparent px-0", railHiddenClass)}>
          {shortcutHint("K")}
        </Kbd>
      </button>
      <nav
        ref={listRef}
        aria-label={t("Primary navigation")}
        className="relative flex flex-1 flex-col gap-0.5"
      >
        <NavHighlight ref={pillRef} />
        {[...PRIMARY_NAV, { id: "settings", label: "Settings" } as const].map(
          (item, index) => {
            const active = activeRoute === item.id;
            const settings = item.id === "settings";
            const attention = item.id === "activity" && queueAttentionCount > 0;
            return (
              <Tooltip key={item.id}>
                <TooltipTrigger asChild>
                  <NavItem
                    icon={
                      item.id === "settings"
                        ? Settings2Icon
                        : NAV_ICONS[item.id]
                    }
                    label={t(item.label)}
                    aria-label={
                      attention
                        ? t("{page}, {count} need attention", {
                            page: t(item.label),
                            count: attentionCountLabel(queueAttentionCount),
                          })
                        : t(item.label)
                    }
                    active={active}
                    data-route={item.id}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      (item.id === FIRST_SECONDARY_ROUTE || settings) && "mt-4",
                    )}
                    onClick={() => onNavigate(item.id)}
                    trailing={
                      attention ? (
                        <>
                          <StatusBadge
                            tone={queueAttentionTone}
                            className={cn(
                              "h-4.5 min-w-4.5 px-1.5 text-2xs tabular-nums",
                              railHiddenClass,
                            )}
                          >
                            {attentionCountLabel(queueAttentionCount)}
                          </StatusBadge>
                          <span
                            aria-hidden="true"
                            className={cn(
                              "absolute top-1 left-1/2 ml-1 size-2 rounded-full ring-2 ring-sidebar min-[900px]:hidden",
                              queueAttentionTone === "danger"
                                ? "bg-destructive"
                                : "bg-warning",
                            )}
                          />
                        </>
                      ) : null
                    }
                  />
                </TooltipTrigger>
                <TooltipContent side="right" sideOffset={8}>
                  {t(item.label)}
                  {attention
                    ? t(" · {count} need attention", {
                        count: attentionCountLabel(queueAttentionCount),
                      })
                    : null}
                  <span className="opacity-60">
                    {settings ? shortcutHint(",") : shortcutHint(String(index + 1))}
                  </span>
                </TooltipContent>
              </Tooltip>
            );
          },
        )}
      </nav>
    </Sidebar>
  );
}
