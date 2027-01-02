import { PanelLeftIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { t } from "@/i18n";
import { sidebarShortcutHint } from "@/lib/primary-modifier";
import { cn } from "@/lib/utils";

/**
 * The sidebar beside the page. The button that hides it stays beside the window
 * buttons, or below them in the icon rail. Without the sidebar the capsule joins
 * it there, and `--title-inset` tells the page where its title can begin.
 */
export function AppFrame({
  sidebar,
  sidebarHidden,
  onToggleSidebar,
  capsule,
  children,
}: {
  sidebar: ReactNode;
  sidebarHidden: boolean;
  onToggleSidebar: () => void;
  /** Recording state and its control, for while the sidebar is hidden. */
  capsule: ReactNode;
  children: ReactNode;
}) {
  const label = sidebarHidden ? t("Show sidebar") : t("Hide sidebar");
  return (
    <div
      data-slot="app-frame"
      className="relative flex h-full min-w-0 bg-background text-foreground"
    >
      {/* Halfway between the centers of the window buttons and of the title,
          which Compact brings together. */}
      <div className="pointer-events-none absolute top-0 left-[calc(84*var(--pt))] z-10 flex h-title-bar items-center pb-0.5 *:pointer-events-auto compact:pb-0 rail:top-[calc(36*var(--pt)+--spacing(4))] rail:left-0 rail:h-auto rail:pb-0 rail:w-rail rail:justify-center">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={label}
              className="text-muted-foreground"
              onClick={onToggleSidebar}
            >
              <PanelLeftIcon aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {label}
            <span className="opacity-60">{sidebarShortcutHint()}</span>
          </TooltipContent>
        </Tooltip>
        {sidebarHidden ? capsule : null}
      </div>
      {sidebarHidden ? null : sidebar}
      <main
        data-slot="app-viewport"
        className={cn(
          "relative min-w-0 flex-1 overflow-hidden",
          // The buttons above end 80px after they begin.
          sidebarHidden && "[--title-inset:calc(84*var(--pt)+--spacing(23))]",
        )}
      >
        {children}
      </main>
    </div>
  );
}
