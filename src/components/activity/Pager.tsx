import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";

/** Page controls under a long list. Renders nothing for a single page. */
export function Pager({
  label,
  page,
  pageCount,
  start,
  end,
  total,
  disabled = false,
  onPage,
}: {
  /** Names the list, such as "Activity". */
  label: string;
  page: number;
  pageCount: number;
  start: number;
  end: number;
  total: number;
  disabled?: boolean;
  onPage: (page: number) => void;
}) {
  if (pageCount <= 1) return null;
  return (
    <nav
      aria-label={`${label} pages`}
      className="mt-4 flex items-center justify-between gap-3 text-xs text-muted-foreground tabular-nums compact:mt-2"
    >
      <span>
        {start}–{end} of {total}
      </span>
      <span className="flex items-center gap-1">
        <IconButton
          label={`Previous ${label} page`}
          side="top"
          disabled={disabled || page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeftIcon />
        </IconButton>
        <span role="status">
          Page {page} of {pageCount}
        </span>
        <IconButton
          label={`Next ${label} page`}
          side="top"
          disabled={disabled || page >= pageCount}
          onClick={() => onPage(page + 1)}
        >
          <ChevronRightIcon />
        </IconButton>
      </span>
    </nav>
  );
}
