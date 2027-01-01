import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { meetingsPlace } from "@/components/MeetingTranscriptionPanel";
import { reportsPlace } from "@/components/ReportHistoryPanel";
import { t } from "@/i18n";
import { isActiveLlmReportRun } from "@/lib/llm-report-runs";
import { subscribeMeetingEvents } from "@/lib/meeting-event-subscriptions";
import type { PrimaryRoute } from "@/lib/navigation";
import {
  describeReport,
  explainReportFailure,
  localDay,
  parseReportPeriod,
  reportKindLabel,
} from "@/lib/report-text";
import {
  isTauriRuntime,
  meetingDetail,
  subscribeLlmReportRuns,
} from "@/lib/tauri-client";
import type { LlmReportRunSnapshot, MeetingFinishedPayload } from "@/lib/types";
import { reportError } from "./use-app-snapshot";

/** Long enough for someone who is reading something else. */
const NOTICE_MS = 10_000;

/**
 * Says that a transcription of a meeting or a report has ended, unless the
 * page on screen shows it. Only what was seen at work counts: the next start
 * reports what a quit interrupted, and that is no news.
 */
export function useFinishedNotices(props: {
  route: PrimaryRoute;
  /** Changes when Transcripts opens anew. */
  transcriptsKey?: number;
  onOpenMeeting: (id: string) => void;
  onOpenReport: (runId: string) => void;
}) {
  const current = useRef(props);
  current.current = props;
  /**
   * The report that Transcripts started last. That page says how it ends, for
   * as long as it stays open.
   */
  const ofTranscripts = useRef<string | null>(null);
  const { route, transcriptsKey } = props;
  useEffect(() => {
    ofTranscripts.current = null;
  }, [route, transcriptsKey]);

  useEffect(() => {
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    const release = () => {
      for (const unlisten of unlisteners.splice(0)) unlisten();
    };
    const keep = (added: Array<() => void>) => {
      unlisteners.push(...added);
      if (disposed) release();
    };

    const transcribing = new Set<string>();
    const onFinished = async ({ id, status }: MeetingFinishedPayload) => {
      if (!transcribing.delete(id)) return;
      if (status !== "completed" && status !== "failed") return;
      if (isMeetingShown(current.current.route, id)) return;
      const { title } = (await meetingDetail(id)).record;
      if (disposed) return;
      const options = {
        id: `transcribed:${id}`,
        duration: NOTICE_MS,
        action: {
          label: t("Open"),
          onClick: () => current.current.onOpenMeeting(id),
        },
      };
      if (status === "completed") {
        toast.success(t("{title} is transcribed", { title }), options);
      } else {
        toast.error(t("{title} could not be transcribed", { title }), {
          ...options,
          description: t("Open it to see why and to resume."),
        });
      }
    };

    const writing = new Set<string>();
    const onRun = (run: LlmReportRunSnapshot) => {
      const { run_id, status } = run;
      const { route } = current.current;
      if (isActiveLlmReportRun(run)) {
        if (!writing.has(run_id) && route === "transcripts") {
          ofTranscripts.current = run_id;
        }
        writing.add(run_id);
        return;
      }
      if (!writing.delete(run_id) || status === "cancelled") return;
      if (run_id === ofTranscripts.current || isReportShown(route, run)) return;
      const name = run.meeting
        ? t("{kind} of {title}", {
            kind: reportKindLabel(run.kind),
            title: run.meeting.title,
          })
        : describeReport(
            run.kind,
            parseReportPeriod(run.date_range),
            localDay(new Date()),
          );
      const options = {
        id: `report:${run_id}`,
        duration: NOTICE_MS,
        action: {
          label: t("Open"),
          onClick: () => current.current.onOpenReport(run_id),
        },
      };
      if (status === "completed") {
        toast.success(t("{name} is ready", { name }), options);
      } else {
        toast.error(t("{name} could not be written", { name }), {
          ...options,
          description: `${explainReportFailure(run.error).reason}.`,
        });
      }
    };

    void subscribeLlmReportRuns(onRun)
      .then((unlisten) => keep([unlisten]))
      .catch(reportError);
    if (isTauriRuntime()) {
      void import("@tauri-apps/api/event")
        .then(({ listen }) =>
          subscribeMeetingEvents(listen, {
            onProgress: ({ id }) => transcribing.add(id),
            onSegment: () => {},
            onFinished: (payload) => void onFinished(payload).catch(() => {}),
          }),
        )
        .then(keep)
        .catch(reportError);
    }
    return () => {
      disposed = true;
      release();
    };
  }, []);
}

function isMeetingShown(route: PrimaryRoute, id: string): boolean {
  if (route !== "meetings") return false;
  const { detail } = meetingsPlace;
  return detail
    ? detail.record.id === id
    : document.querySelector(`[data-meeting-open="${id}"]`) !== null;
}

function isReportShown(
  route: PrimaryRoute,
  { run_id, meeting }: LlmReportRunSnapshot,
): boolean {
  if (route === "meetings") {
    return meeting != null && meetingsPlace.detail?.record.id === meeting.id;
  }
  if (route !== "reports") return false;
  const { entry } = reportsPlace;
  return entry
    ? entry.sourceRun?.run_id === run_id
    : document.querySelector(`[data-key="run:${run_id}"]`) !== null;
}
