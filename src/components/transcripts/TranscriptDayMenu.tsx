import {
  ArrowDownUpIcon,
  DownloadIcon,
  EllipsisIcon,
  FolderDownIcon,
  ListChecksIcon,
  RefreshCwIcon,
  RowsIcon,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { TRANSCRIPT_PAGE_SIZES } from "@/lib/transcript-reading";
import type { RecentTranscript } from "@/lib/types";
import type { HistorySortOrder } from "../DatePagePicker";
import { DROPDOWN_PARTS, MenuAction, ProcessItems } from "./TranscriptMenu";

const ORDER_LABEL: Record<HistorySortOrder, string> = {
  newest: "Newest first",
  oldest: "Oldest first",
};

/** Everything about the shown day that is not needed every time. */
export function TranscriptDayMenu({
  entries,
  exportDayBlocker,
  exportAllBlocker,
  reloadBlocker,
  order,
  pageSize,
  onExportDay,
  onExportAll,
  onReload,
  onSelectAll,
  onOrderChange,
  onPageSizeChange,
}: {
  /** The day's transcripts after filters. */
  entries: readonly RecentTranscript[];
  exportDayBlocker: string | null;
  exportAllBlocker: string | null;
  reloadBlocker: string | null;
  order: HistorySortOrder;
  pageSize: number;
  onExportDay: () => void;
  onExportAll: () => void;
  onReload: () => void;
  onSelectAll: () => void;
  onOrderChange: (order: HistorySortOrder) => void;
  onPageSizeChange: (pageSize: number) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label="More day actions"
        >
          <EllipsisIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {entries.length > 0 ? (
          <>
            <DropdownMenuLabel>
              {entries.length} transcript{entries.length === 1 ? "" : "s"}
            </DropdownMenuLabel>
            <ProcessItems targets={entries} parts={DROPDOWN_PARTS} dayWide />
            <DropdownMenuSeparator />
          </>
        ) : null}
        <MenuAction
          parts={DROPDOWN_PARTS}
          icon={DownloadIcon}
          label="Export day…"
          blocker={exportDayBlocker}
          onSelect={onExportDay}
        />
        <MenuAction
          parts={DROPDOWN_PARTS}
          icon={FolderDownIcon}
          label="Export all days…"
          blocker={exportAllBlocker}
          onSelect={onExportAll}
        />
        <MenuAction
          parts={DROPDOWN_PARTS}
          icon={RefreshCwIcon}
          label="Reload from iCloud"
          blocker={reloadBlocker}
          onSelect={onReload}
        />
        <DropdownMenuSeparator />
        {entries.length > 0 ? (
          <MenuAction
            parts={DROPDOWN_PARTS}
            icon={ListChecksIcon}
            label="Select all"
            onSelect={onSelectAll}
          />
        ) : null}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <ArrowDownUpIcon aria-hidden="true" />
            Order
            <span className="flex-1 text-right text-muted-foreground">
              {ORDER_LABEL[order]}
            </span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="min-w-40">
            <DropdownMenuRadioGroup
              value={order}
              onValueChange={(value) =>
                onOrderChange(value as HistorySortOrder)
              }
            >
              {(["newest", "oldest"] as const).map((value) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  {ORDER_LABEL[value]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <RowsIcon aria-hidden="true" />
            Per page
            <span className="flex-1 text-right text-muted-foreground tabular-nums">
              {pageSize}
            </span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="min-w-28">
            <DropdownMenuRadioGroup
              value={String(pageSize)}
              onValueChange={(value) => onPageSizeChange(Number(value))}
            >
              {TRANSCRIPT_PAGE_SIZES.map((size) => (
                <DropdownMenuRadioItem key={size} value={String(size)}>
                  {size}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
