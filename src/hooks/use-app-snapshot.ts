import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  coalescedRunner,
  mockSnapshot,
  pollPlan,
  settleStatus,
} from "@/lib/app-state";
import { currentLanguage, t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { publishLiveLevels } from "@/lib/live-levels";
import { reconcile } from "@/lib/reconcile";
import {
  loadLiveStatus,
  loadRecentTranscripts,
  loadSnapshot,
  logFrontendError,
  saveSettingsPatch,
} from "@/lib/tauri-client";
import type { AppSettings, AppSnapshot } from "@/lib/types";

const ERROR_TOAST = "app-error";

export function errorMessage(caught: unknown): string {
  return caught instanceof Error ? caught.message : String(caught);
}

/**
 * Shows one failure; the same text while it is still visible is not repeated.
 * The log keeps the English message; `text` is shown for one built here.
 */
export function reportError(caught: unknown, text?: string) {
  const message = errorMessage(caught);
  const description = text ?? backendText(message);
  if (
    toast
      .getToasts()
      .some(
        (shown) => "description" in shown && shown.description === description,
      )
  ) {
    return;
  }
  logFrontendError(message);
  toast.error(t("That didn't work"), {
    id: ERROR_TOAST,
    description,
    duration: 12_000,
    closeButton: true,
  });
}

function mergeSnapshot(
  current: AppSnapshot,
  next: AppSnapshot,
  keepSettings: boolean,
): AppSnapshot {
  const status = settleStatus(current.status, next.status);
  return reconcile(current, {
    ...next,
    status,
    settings: keepSettings ? current.settings : next.settings,
    // The full snapshot does not carry recent transcripts.
    recent_transcripts:
      next.recent_transcripts.length > 0
        ? next.recent_transcripts
        : current.recent_transcripts,
  });
}

/**
 * The backend state every screen reads, and the only code that polls it.
 * Settings writes are serialized, and a snapshot loaded before a write cannot
 * undo it.
 */
export function useAppSnapshot({
  awaitingAutoStart,
}: {
  /** Input may still start by itself after launch; keep looking until it does. */
  awaitingAutoStart: boolean;
}) {
  const [snapshot, setSnapshot] = useState<AppSnapshot>(() => {
    const initial = mockSnapshot();
    // Until the saved settings arrive, the window keeps the language it had.
    initial.settings.app_language = currentLanguage();
    return initial;
  });
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(
    () =>
      typeof document !== "undefined" && document.visibilityState === "hidden",
  );
  const writes = useRef({ tail: Promise.resolve(), pending: 0, revision: 0 });
  const latest = useRef(snapshot);
  latest.current = snapshot;

  const accept = useCallback((next: AppSnapshot, revision: number) => {
    publishLiveLevels(next.status);
    const keepSettings =
      writes.current.pending > 0 || writes.current.revision !== revision;
    setSnapshot((current) => mergeSnapshot(current, next, keepSettings));
  }, []);

  /**
   * Call before loading; pass the loaded snapshot to the returned function. A
   * settings write in between then wins over the older snapshot.
   */
  const trackSnapshot = useCallback(() => {
    const { revision } = writes.current;
    return (next: AppSnapshot) => accept(next, revision);
  }, [accept]);

  /** Loads never overlap: calls during a slow load fold into one more load. */
  const [refreshQuietly] = useState(() =>
    coalescedRunner(async () => {
      if (writes.current.pending > 0) return;
      const commit = trackSnapshot();
      try {
        commit(await loadSnapshot());
      } catch (caught) {
        reportError(caught);
      }
    }),
  );

  const [refreshLevels] = useState(() => {
    let loading = false;
    return async () => {
      if (loading) return;
      loading = true;
      try {
        const next = await loadLiveStatus();
        publishLiveLevels(next);
        const { status, queue } = latest.current;
        const settled = settleStatus(status, {
          ...next,
          queue: { ...next.queue, jobs: queue.jobs },
        });
        if (settled !== status) {
          setSnapshot((current) => ({ ...current, status: settled }));
        }
        if (
          settled.live_input_active !== status.live_input_active ||
          next.queue.pending_count !== queue.pending_count ||
          next.queue.running_count !== queue.running_count ||
          next.queue.failed_count !== queue.failed_count
        ) {
          void refreshQuietly();
        }
      } catch (caught) {
        reportError(caught);
      } finally {
        loading = false;
      }
    };
  });

  const [refreshTranscripts] = useState(() =>
    coalescedRunner(async () => {
      try {
        const recent_transcripts = await loadRecentTranscripts();
        // Always a new list, even with equal rows: Recent dictations loads
        // again on it, and the typed text it shows is not part of these rows.
        setSnapshot((current) => ({
          ...current,
          recent_transcripts: [
            ...reconcile(current.recent_transcripts, recent_transcripts),
          ],
        }));
      } catch (caught) {
        reportError(caught);
      }
    }),
  );

  const { settings } = snapshot;
  const { liveMs, snapshotMs } = pollPlan(
    snapshot.status,
    snapshot.queue,
    snapshot.models,
    {
      launchAutoStartPending:
        awaitingAutoStart &&
        settings.permission_onboarding_seen &&
        settings.start_live_input_on_launch &&
        settings.recording_enabled &&
        !settings.pause_all &&
        !snapshot.status.live_input_active,
      hidden,
    },
  );
  useEffect(() => {
    if (liveMs === null) return;
    const timer = window.setInterval(() => void refreshLevels(), liveMs);
    return () => window.clearInterval(timer);
  }, [liveMs, refreshLevels]);
  useEffect(() => {
    if (snapshotMs === null) return;
    const timer = window.setInterval(() => void refreshQuietly(), snapshotMs);
    return () => window.clearInterval(timer);
  }, [snapshotMs, refreshQuietly]);

  // Settings, the menu bar, and hotkeys can change things while the window is
  // away, and an idle app does not poll.
  useEffect(() => {
    const update = () => {
      const nowHidden = document.visibilityState === "hidden";
      setHidden(nowHidden);
      if (!nowHidden) void refreshQuietly();
    };
    const focus = () => void refreshQuietly();
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", focus);
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", focus);
      publishLiveLevels(null);
    };
  }, [refreshQuietly]);

  /** Runs a user action with the busy state on and its failure reported. */
  const perform = useCallback(async <Result>(action: () => Promise<Result>) => {
    setBusy(true);
    toast.dismiss(ERROR_TOAST);
    try {
      return { ok: true as const, value: await action() };
    } catch (caught) {
      reportError(caught);
      return { ok: false as const, error: caught };
    } finally {
      setBusy(false);
    }
  }, []);

  const runAction = useCallback(
    async (action: () => Promise<AppSnapshot>, propagateError = false) => {
      const commit = trackSnapshot();
      const result = await perform(async () => commit(await action()));
      if (!result.ok && propagateError) throw result.error;
      return result.ok;
    },
    [perform, trackSnapshot],
  );

  /** Saves settings in call order and rejects when the write fails. */
  const saveSettings = useCallback(
    (patch: Partial<AppSettings>): Promise<void> => {
      const queue = writes.current;
      queue.pending += 1;
      queue.revision += 1;
      toast.dismiss(ERROR_TOAST);
      const pending = queue.tail.then(async () => {
        const next = await saveSettingsPatch(patch);
        publishLiveLevels(next.status);
        // With another write waiting, `next` does not contain it yet.
        setSnapshot((current) =>
          mergeSnapshot(current, next, queue.pending > 1),
        );
      });
      // One failed write must not poison later retries or unrelated fields.
      queue.tail = pending.catch(() => {});
      return pending.finally(() => {
        queue.pending -= 1;
      });
    },
    [],
  );

  /** Switches and sliders: shows the new value at once, and undoes a failure. */
  const patchSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const before = latest.current.settings;
      const apply = (values: Partial<AppSettings>) =>
        setSnapshot((current) => ({
          ...current,
          settings: { ...current.settings, ...values },
        }));
      apply(patch);
      try {
        await saveSettings(patch);
      } catch (caught) {
        apply(
          Object.fromEntries(
            Object.keys(patch).map((key) => [
              key,
              before[key as keyof AppSettings],
            ]),
          ),
        );
        reportError(caught);
      }
    },
    [saveSettings],
  );

  const update = useCallback(
    (change: (current: AppSnapshot) => AppSnapshot) => {
      setSnapshot(change);
    },
    [],
  );

  return {
    snapshot,
    busy,
    trackSnapshot,
    update,
    perform,
    runAction,
    saveSettings,
    patchSettings,
    refreshQuietly,
    refreshTranscripts,
  };
}
