import { useCallback, useEffect, useRef, useState } from "react";
import { reportError } from "@/hooks/use-app-snapshot";
import { subscribeMeetingEvents } from "@/lib/meeting-event-subscriptions";
import type { LiveMeetingProgress } from "@/lib/meeting-progress";
import {
  isTauriRuntime,
  listMeetings,
  meetingDetail,
} from "@/lib/tauri-client";
import type { MeetingDetail, MeetingStatus, MeetingSummary } from "@/lib/types";

/** What a running transcription reported since this screen opened. */
export interface LiveMeeting {
  progress?: LiveMeetingProgress;
  /** Text of the part that finished last. */
  latestText?: string;
}

function omit<T>(record: Record<string, T>, id: string): Record<string, T> {
  if (!(id in record)) return record;
  const { [id]: _removed, ...rest } = record;
  return rest;
}

/** The saved meetings, the open one, and what running work reports about them. */
export function useMeetings() {
  /** Null until the first load finishes. */
  const [meetings, setMeetings] = useState<MeetingSummary[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [liveById, setLiveById] = useState<Record<string, LiveMeeting>>({});
  const [detail, setDetail] = useState<MeetingDetail | null>(null);
  /** The meeting on screen or being opened. */
  const openId = useRef<string | null>(null);
  const listRequest = useRef(0);
  const detailRequest = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++listRequest.current;
    try {
      const next = await listMeetings();
      if (request !== listRequest.current) return;
      setMeetings(next);
      setLoadFailed(false);
    } catch (cause) {
      if (request !== listRequest.current) return;
      setLoadFailed(true);
      reportError(cause);
    }
  }, []);

  const open = useCallback(async (id: string): Promise<void> => {
    const request = ++detailRequest.current;
    const previous = openId.current;
    openId.current = id;
    try {
      const next = await meetingDetail(id);
      if (request === detailRequest.current) setDetail(next);
    } catch (cause) {
      if (request !== detailRequest.current) return;
      openId.current = previous;
      reportError(cause);
    }
  }, []);

  const close = useCallback(() => {
    detailRequest.current += 1;
    openId.current = null;
    setDetail(null);
  }, []);

  /** Reads the meeting again if it is the one on screen. */
  const reload = useCallback(
    async (id: string) => {
      if (openId.current === id) await open(id);
    },
    [open],
  );

  const setStatus = useCallback((id: string, status: MeetingStatus) => {
    setMeetings(
      (current) =>
        current?.map((meeting) =>
          meeting.id === id && meeting.status !== status
            ? { ...meeting, status }
            : meeting,
        ) ?? null,
    );
    setDetail((current) =>
      current?.record.id === id && current.record.status !== status
        ? { ...current, record: { ...current.record, status } }
        : current,
    );
  }, []);

  const forgetLive = useCallback(
    (id: string) => setLiveById((current) => omit(current, id)),
    [],
  );

  useEffect(() => {
    let disposed = false;
    let unlisteners: Array<() => void> = [];
    const start = async () => {
      if (isTauriRuntime()) {
        const { listen } = await import("@tauri-apps/api/event");
        const subscribed = await subscribeMeetingEvents(listen, {
          onProgress: (payload) => {
            setLiveById((current) => ({
              ...current,
              [payload.id]: {
                ...current[payload.id],
                progress: { payload, receivedAtMs: Date.now() },
              },
            }));
            setStatus(payload.id, payload.status);
          },
          onSegment: ({ id, text }) => {
            setLiveById((current) => ({
              ...current,
              [id]: { ...current[id], latestText: text.trim() },
            }));
            void reload(id);
          },
          onFinished: ({ id }) => {
            forgetLive(id);
            void refresh();
            void reload(id);
          },
        });
        if (disposed) {
          for (const unlisten of subscribed) unlisten();
          return;
        }
        unlisteners = subscribed;
      }
      await refresh();
    };
    start().catch((cause: unknown) => {
      if (disposed) return;
      reportError(cause);
      void refresh();
    });
    return () => {
      disposed = true;
      listRequest.current += 1;
      detailRequest.current += 1;
      for (const unlisten of unlisteners) unlisten();
    };
  }, [forgetLive, refresh, reload, setStatus]);

  return {
    meetings,
    loadFailed,
    liveById,
    detail,
    refresh,
    open,
    close,
    reload,
    setStatus,
    forgetLive,
  };
}
