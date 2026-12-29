import { useEffect, useState } from "react";
import { reportTitle } from "@/lib/report-text";
import { loadLlmReportHistoryDetail } from "@/lib/tauri-client";
import type { LlmReportHistoryItem } from "@/lib/types";

const BATCH = 8;

/** Kept between visits so titles do not appear one by one every time. */
const titleByPath = new Map<string, string | null>();

export type ReportTitles = ReadonlyMap<string, string | null>;

/**
 * Titles by `report_path`, read from the reports themselves because the history
 * list carries only file names.
 */
// shortcut: reads every report once, newest first; a title in the backend's
// history list replaces this when there are thousands of reports.
export function useReportTitles(
  reports: readonly LlmReportHistoryItem[],
): ReportTitles {
  const [titles, setTitles] = useState<ReportTitles>(
    () => new Map(titleByPath),
  );

  useEffect(() => {
    let cancelled = false;
    const missing = reports.filter(
      (report) => !titleByPath.has(report.report_path),
    );
    void (async () => {
      for (let start = 0; start < missing.length; start += BATCH) {
        await Promise.all(
          missing.slice(start, start + BATCH).map(async (report) => {
            try {
              const { content } = await loadLlmReportHistoryDetail(
                report.report_id,
              );
              titleByPath.set(report.report_path, reportTitle(content));
            } catch {
              // The row keeps its generic title; opening it shows the error.
            }
          }),
        );
        if (cancelled) return;
        setTitles(new Map(titleByPath));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reports]);

  return titles;
}
