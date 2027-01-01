import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import { t } from "@/i18n";
import {
  meetingTranscriptBlocks,
  passageTimes,
} from "@/lib/meeting-transcript";
import { loadListVisibility, meetingDetail } from "@/lib/tauri-client";

/** Opens a meeting at the passage that starts at `ms`. */
export const OpenPassageContext = createContext<
  ((meetingId: string, ms: number) => void) | null
>(null);

export interface ReportPassages {
  meetingId: string;
  /** When each passage of the meeting starts, by the time as it is written. */
  times: ReadonlyMap<string, number>;
}

/** Null where the times of a report lead nowhere. */
export const ReportPassagesContext = createContext<ReportPassages | null>(null);

/** Null until they are read, and for a meeting that is hidden or gone. */
export function useReportPassages(
  meetingId: string | undefined,
): ReportPassages | null {
  const [passages, setPassages] = useState<ReportPassages | null>(null);
  useEffect(() => {
    if (!meetingId) return;
    let wanted = true;
    Promise.all([meetingDetail(meetingId), loadListVisibility()]).then(
      ([detail, { meetings: hidden }]) => {
        if (!wanted || hidden.includes(meetingId)) return;
        const times = passageTimes(meetingTranscriptBlocks(detail));
        setPassages({ meetingId, times });
      },
      () => {
        // Without the meeting, its times are plain text.
      },
    );
    return () => {
      wanted = false;
      setPassages(null);
    };
  }, [meetingId]);
  return passages;
}

/** A `[4:16]` in a report. It leads to the passage that starts then. */
export function PassageTime({ children }: { children?: ReactNode }) {
  const passages = useContext(ReportPassagesContext);
  const open = useContext(OpenPassageContext);
  const time = String(children).slice(1, -1);
  const at = passages?.times.get(time);
  if (!passages || !open || at === undefined) return children;
  return (
    <button
      type="button"
      aria-label={t("Open {time} in the meeting", { time })}
      title={t("Open in the meeting")}
      className="rounded-sm text-xs text-muted-foreground tabular-nums underline decoration-foreground/25 underline-offset-3 transition-colors outline-none hover:bg-accent hover:text-primary hover:decoration-primary/40 focus-visible:ring-3 focus-visible:ring-focus"
      onClick={() => open(passages.meetingId, at)}
    >
      {children}
    </button>
  );
}
