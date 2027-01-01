import { useEffect, useMemo, useState } from "react";
import { useLanguage } from "@/i18n";
import {
  activityAttentionAt,
  type ActivityAttention,
} from "@/lib/activity-attention";
import type { QueueJob } from "@/lib/types";

export interface ActivityAttentionState {
  attention: ActivityAttention | null;
  nowMs: number;
}

function nextLocalMidnight(nowMs: number): number {
  const now = new Date(nowMs);
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
  ).getTime();
}

export function useActivityAttention(jobs: QueueJob[]): ActivityAttentionState {
  const [wokenAt, setWokenAt] = useState(0);
  // Read again with each new job list, without rendering twice for it.
  const nowMs = useMemo(() => Math.max(Date.now(), wokenAt), [jobs, wokenAt]);
  const language = useLanguage();
  const attention = useMemo(
    () => activityAttentionAt(jobs, nowMs),
    [jobs, nowMs, language],
  );
  /** When a warning expires or the day ends, whichever comes first. */
  const wakeAt = Math.min(
    attention?.nextExpiryAt ?? Number.POSITIVE_INFINITY,
    nextLocalMidnight(nowMs),
  );

  useEffect(() => {
    const wake = () => setWokenAt(Math.max(Date.now(), wakeAt));
    const timer = window.setTimeout(wake, Math.max(0, wakeAt - Date.now()));
    // Timers stand still while the Mac sleeps, so the moment can be long past.
    const check = () => {
      if (Date.now() >= wakeAt) wake();
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [wakeAt]);

  return { attention, nowMs };
}
