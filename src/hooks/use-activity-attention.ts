import { useEffect, useMemo, useState } from "react";
import {
  activityAttentionAt,
  type ActivityAttention,
} from "@/lib/activity-attention";
import type { QueueJob } from "@/lib/types";

export interface ActivityAttentionState {
  attention: ActivityAttention | null;
  nowMs: number;
}

export function useActivityAttention(jobs: QueueJob[]): ActivityAttentionState {
  const [expiredAt, setExpiredAt] = useState(0);
  // Read again with each new job list, without rendering twice for it.
  const nowMs = useMemo(() => Math.max(Date.now(), expiredAt), [jobs, expiredAt]);
  const attention = useMemo(
    () => activityAttentionAt(jobs, nowMs),
    [jobs, nowMs],
  );

  useEffect(() => {
    if (attention?.nextExpiryAt == null) {
      return;
    }

    const expiryAt = attention.nextExpiryAt;
    const timer = window.setTimeout(
      () => setExpiredAt(expiryAt),
      Math.max(0, expiryAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [attention?.nextExpiryAt]);

  return { attention, nowMs };
}
