import { BookTextIcon, FileTextIcon, RotateCcwIcon } from "lucide-react";
import { createContext, useContext } from "react";
import {
  DROPDOWN_PARTS,
  MenuAction,
} from "@/components/transcripts/TranscriptMenu";
import { DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { t, translate } from "@/i18n";
import type { LlmReportKind } from "@/lib/types";
import type { MeetingReportRuns, MeetingReports } from "./use-meeting-reports";

/** Reports on meetings, shared by the rows and the open meeting. */
export interface MeetingReportCommands {
  /** Why the provider of each kind cannot run, or null when it can. */
  blockers: Readonly<Record<LlmReportKind, string | null>>;
  reportsOf: (meetingId: string) => MeetingReports;
  onReport: (meetingId: string, kind: LlmReportKind) => void;
  onOpen: (runId: string) => void;
}

/** Null where reports are not offered. */
export const MeetingReportContext = createContext<MeetingReportCommands | null>(
  null,
);

/** The reports a meeting has, and those that can be written. */
export function MeetingReportItems({
  id,
  canReport,
  underButton = false,
}: {
  id: string;
  /** The meeting is transcribed. */
  canReport: boolean;
  /** A button beside the menu already opens the summary or writes the first. */
  underButton?: boolean;
}) {
  const reports = useContext(MeetingReportContext);
  if (!reports) return null;
  const { summary, detailed_report: detailed } = reports.reportsOf(id);
  const openSummary = !underButton && summary.finished;
  const summarize = canReport && !(underButton && !summary.finished);
  if (!openSummary && !detailed.finished && !canReport) return null;
  const blocker = (kind: LlmReportKind, { unfinished }: MeetingReportRuns) => {
    if (!unfinished) {
      const reason = reports.blockers[kind];
      return reason && translate(reason);
    }
    return t(
      unfinished.status === "queued"
        ? "It is waiting for the report before it"
        : "It is being written",
    );
  };
  return (
    <>
      {openSummary ? (
        <MenuAction
          parts={DROPDOWN_PARTS}
          icon={FileTextIcon}
          label={t("Open summary")}
          onSelect={() => reports.onOpen(openSummary.run_id)}
        />
      ) : null}
      {detailed.finished ? (
        <MenuAction
          parts={DROPDOWN_PARTS}
          icon={BookTextIcon}
          label={t("Open detailed report")}
          onSelect={() =>
            detailed.finished && reports.onOpen(detailed.finished.run_id)
          }
        />
      ) : null}
      {summarize ? (
        <MenuAction
          parts={DROPDOWN_PARTS}
          icon={summary.finished ? RotateCcwIcon : FileTextIcon}
          label={t(summary.finished ? "Summarize again" : "Summarize")}
          blocker={blocker("summary", summary)}
          onSelect={() => reports.onReport(id, "summary")}
        />
      ) : null}
      {canReport ? (
        <MenuAction
          parts={DROPDOWN_PARTS}
          icon={detailed.finished ? RotateCcwIcon : BookTextIcon}
          label={t(
            detailed.finished
              ? "Create detailed report again"
              : "Create detailed report",
          )}
          blocker={blocker("detailed_report", detailed)}
          onSelect={() => reports.onReport(id, "detailed_report")}
        />
      ) : null}
      <DropdownMenuSeparator />
    </>
  );
}
