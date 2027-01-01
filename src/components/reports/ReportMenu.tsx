import {
  CalendarDaysIcon,
  DownloadIcon,
  EllipsisIcon,
  EyeIcon,
  EyeOffIcon,
  MessagesSquareIcon,
  RotateCcwIcon,
  SearchIcon,
} from "lucide-react";
import { shortcutHint } from "@/lib/primary-modifier";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import { t } from "@/i18n";
import {
  isActiveLlmReportRun,
  type ReportListEntry,
} from "@/lib/llm-report-runs";
import { formatDayRange, localDay, parseReportPeriod } from "@/lib/report-text";
import type { ReportActions, RunBlockers } from "./actions";

/** Everything else one can do with a report, in its row and in its reader. */
export function ReportMenu({
  label = t("More actions"),
  size,
  entry,
  hidden,
  blockers,
  actions,
  find,
}: {
  /** Names the report when several menus are on screen. */
  label?: string;
  size?: "icon";
  entry: ReportListEntry;
  hidden: boolean;
  blockers: RunBlockers;
  actions: ReportActions;
  /** Finds text in the report that is open. */
  find?: { show: () => void; isOpen: () => boolean };
}) {
  const { report, run, sourceRun } = entry;
  const period = parseReportPeriod(report?.date_range ?? run?.date_range);
  const blocked = blockers[entry.kind];
  const canRunAgain = sourceRun && !isActiveLlmReportRun(sourceRun);
  const meeting = (report ?? run)?.meeting;
  // A day of transcripts does not hold what was said in a meeting.
  const sourceDay = !meeting && actions.openSourceDay && period?.startDay;
  const sourceMeeting = actions.openMeeting && meeting;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label={label} tooltip={t("More actions")} size={size}>
          <EllipsisIcon />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-64"
        onCloseAutoFocus={(event) => {
          // Find takes the focus instead of the menu button.
          if (find?.isOpen()) event.preventDefault();
        }}
      >
        {find ? (
          <DropdownMenuItem onSelect={find.show}>
            <SearchIcon />
            {t("Find in report")}
            <DropdownMenuShortcut>{shortcutHint("F")}</DropdownMenuShortcut>
          </DropdownMenuItem>
        ) : null}
        {report ? (
          <DropdownMenuItem onSelect={() => void actions.download(report)}>
            <DownloadIcon />
            {t("Download Markdown")}
          </DropdownMenuItem>
        ) : null}
        {canRunAgain ? (
          <DropdownMenuItem
            disabled={blocked !== null}
            className="items-start data-disabled:opacity-100"
            onSelect={() => actions.runAgain(sourceRun.run_id)}
          >
            <RotateCcwIcon className="mt-0.5 group-data-disabled/dropdown-menu-item:opacity-50" />
            <span className="min-w-0">
              <span className="block group-data-disabled/dropdown-menu-item:opacity-50">
                {t("Run again")}
              </span>
              {blocked ? (
                <span className="block text-xs text-muted-foreground">
                  {blocked.reason}
                </span>
              ) : null}
            </span>
          </DropdownMenuItem>
        ) : null}
        {sourceDay ? (
          <DropdownMenuItem onSelect={() => actions.openSourceDay?.(sourceDay)}>
            <CalendarDaysIcon />
            {t("Open transcripts from {day}", {
              day: formatDayRange(sourceDay, sourceDay, localDay(new Date())),
            })}
          </DropdownMenuItem>
        ) : null}
        {sourceMeeting ? (
          <DropdownMenuItem
            onSelect={() => actions.openMeeting?.(sourceMeeting.id)}
          >
            <MessagesSquareIcon />
            {t("Open meeting")}
          </DropdownMenuItem>
        ) : null}
        {report || canRunAgain || sourceDay || sourceMeeting ? (
          <DropdownMenuSeparator />
        ) : null}
        <DropdownMenuItem
          onSelect={() => void actions.setHidden([entry], !hidden)}
        >
          {hidden ? <EyeIcon /> : <EyeOffIcon />}
          {t(hidden ? "Restore to list" : "Hide from list")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
