import { ACTIVE_RUN_REASON } from "@/lib/report-composer";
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
  /** The fix is made in Integrations. */
  setup: boolean;
}

/** Why a report of each kind cannot run right now, or null when it can. */
export type RunBlockers = Record<LlmReportKind, RunBlocker | null>;

export function runBlocker(
  providerReason: string | null,
  hasActiveRun: boolean,
): RunBlocker | null {
  if (providerReason) return { reason: `${providerReason}.`, setup: true };
  return hasActiveRun ? { reason: ACTIVE_RUN_REASON, setup: false } : null;
}
