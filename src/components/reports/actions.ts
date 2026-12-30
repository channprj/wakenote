import type { ReportListEntry } from "@/lib/llm-report-runs";
import type { LlmReportHistoryItem, LlmReportKind } from "@/lib/types";

/** What can be done with a report. The object keeps its identity. */
export interface ReportActions {
  open: (entryKey: string) => void;
  cancel: (runId: string) => void;
  runAgain: (runId: string) => void;
  download: (report: LlmReportHistoryItem) => Promise<void>;
  setHidden: (
    entries: readonly ReportListEntry[],
    hidden: boolean,
  ) => Promise<boolean>;
  openIntegrations: () => void;
  openSourceDay?: (day: string) => void;
  openMeeting?: (id: string) => void;
}

export interface RunBlocker {
  reason: string;
}

/**
 * What keeps each kind of report from running, or null when it can. The fix is
 * made in Integrations.
 */
export type RunBlockers = Record<LlmReportKind, RunBlocker | null>;

export function runBlocker(providerReason: string | null): RunBlocker | null {
  return providerReason ? { reason: `${providerReason}.` } : null;
}
