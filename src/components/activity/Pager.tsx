import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { t, translate } from "@/i18n";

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
  const list = translate(label);
  return (
    <nav
      aria-label={t("{label} pages", { label: list })}
      className="mt-4 flex items-center justify-between gap-3 text-xs text-muted-foreground tabular-nums compact:mt-2"
    >
      <span>{t("{start}–{end} of {total}", { start, end, total })}</span>
      <span className="flex items-center gap-1">
        <IconButton
          label={t("Previous {label} page", { label: list })}
          side="top"
          disabled={disabled || page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeftIcon />
        </IconButton>
        <span role="status">
          {t("Page {page} of {pageCount}", { page, pageCount })}
        </span>
        <IconButton
          label={t("Next {label} page", { label: list })}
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
