import { PanelLeftIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { t } from "@/i18n";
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
      className="group/frame relative flex h-full min-w-0 bg-background text-foreground"
    >
      {/* Halfway between the centers of the window buttons and of the title. */}
      <div className="absolute top-2.75 left-21 z-10 flex items-center max-[900px]:group-has-data-[rail=true]/frame:top-13 max-[900px]:group-has-data-[rail=true]/frame:left-8.5">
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
            <span className="opacity-60">⌃⌘S</span>
          </TooltipContent>
        </Tooltip>
        {sidebarHidden ? capsule : null}
      </div>
      {sidebarHidden ? null : sidebar}
      <main
        data-slot="app-viewport"
        className={cn(
          "relative min-w-0 flex-1 overflow-hidden",
          // The buttons above end at 164px.
          sidebarHidden && "[--title-inset:--spacing(44)]",
        )}
      >
        {children}
      </main>
    </div>
  );
}
