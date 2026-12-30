import { BookTextIcon, FileTextIcon } from "lucide-react";
import { createContext, useContext } from "react";
import {
  DROPDOWN_PARTS,
  MenuAction,
} from "@/components/transcripts/TranscriptMenu";
import { DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import type { LlmReportKind, MeetingStatus } from "@/lib/types";

/** Reports on meetings, shared by the rows and the open meeting. */
export interface MeetingReportCommands {
  /** Why a report cannot start, or null when it can. */
  blockers: Readonly<Record<LlmReportKind, string | null>>;
  onReport: (meetingId: string, kind: LlmReportKind) => void;
}

/** Null where reports are not offered. */
export const MeetingReportContext = createContext<MeetingReportCommands | null>(
  null,
);

/** What a finished meeting can be turned into. */
export function MeetingReportItems({
  id,
  status,
}: {
  id: string;
  status: MeetingStatus;
}) {
  const reports = useContext(MeetingReportContext);
  if (!reports || status !== "completed") return null;
  return (
    <>
      <MenuAction
        parts={DROPDOWN_PARTS}
        icon={FileTextIcon}
        label="Summarize"
        blocker={reports.blockers.summary}
        onSelect={() => reports.onReport(id, "summary")}
      />
      <MenuAction
        parts={DROPDOWN_PARTS}
        icon={BookTextIcon}
        label="Create detailed report"
        blocker={reports.blockers.detailed_report}
        onSelect={() => reports.onReport(id, "detailed_report")}
      />
      <DropdownMenuSeparator />
    </>
  );
}
