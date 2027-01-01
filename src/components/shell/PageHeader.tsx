import type { ReactNode } from "react";
import { titleIconsOnly } from "@/lib/icon-title";
import { cn } from "@/lib/utils";

/**
 * Title bar of a page. It doubles as the window's drag handle, so it stays in
 * place while the page scrolls.
 */
export function PageHeader({
  leading,
  title,
  meta,
  actions,
  className,
}: {
  /** Back button or similar, before the title. */
  leading?: ReactNode;
  title: ReactNode;
  /** Short status beside the title, such as a count. Cut before the title is. */
  meta?: ReactNode;
  actions?: ReactNode;
  /** Column width and padding, so the title lines up with the page body. */
  className?: string;
}) {
  return (
    <header
      data-slot="page-header"
      data-tauri-drag-region="deep"
      className="h-title-bar"
    >
      <div className={cn("flex h-full items-center gap-3", className)}>
        {leading}
        <h1 className="min-w-0 truncate text-lg font-semibold tracking-[-0.012em]">
          {title}
        </h1>
        {meta ? (
          <div className="min-w-0 shrink-99 translate-y-[1.5px] truncate text-sm text-muted-foreground tabular-nums narrow:sr-only">
            {meta}
          </div>
        ) : null}
        {actions ? (
          <div
            data-slot="page-header-actions"
            className="ml-auto flex shrink-0 items-center gap-2 narrow:icons-only narrow:gap-1"
            onPointerOver={titleIconsOnly}
          >
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
}
