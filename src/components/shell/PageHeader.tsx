import type { ReactNode } from "react";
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
  /** Short status beside the title, such as a count. */
  meta?: ReactNode;
  actions?: ReactNode;
  /** Column width and padding, so the title lines up with the page body. */
  className?: string;
}) {
  return (
    <header
      data-slot="page-header"
      data-tauri-drag-region="deep"
      className="h-13 shrink-0 border-b border-transparent transition-colors group-data-[scrolled=true]/page:border-border"
    >
      <div className={cn("flex h-full items-center gap-3", className)}>
        {leading}
        <h1 className="min-w-0 truncate text-lg font-semibold tracking-[-0.012em]">
          {title}
        </h1>
        {meta ? (
          <div className="min-w-0 truncate text-sm text-muted-foreground tabular-nums">
            {meta}
          </div>
        ) : null}
        {actions ? (
          <div
            data-slot="page-header-actions"
            className="ml-auto flex shrink-0 items-center gap-2"
          >
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
}
