import { useCallback, useEffect, useRef, useState } from "react";
import {
  SettingRow,
  SettingSwitch,
} from "@/components/settings/settings-controls";
import { Button } from "@/components/ui/button";
import {
  loadRecognizedSources,
  loadSourceCaptureStatus,
  startSourceCapture,
  stopSourceCapture,
} from "@/lib/tauri-client";
import type {
  AppSettings,
  RecognizedSourceInfo,
  SourceCaptureStatus,
  SourcePayload,
} from "@/lib/types";

type BuiltInSource = Pick<
  RecognizedSourceInfo,
  "id" | "label" | "description" | "auto_prompt"
>;

/** Shown until the backend list arrives, and when it cannot be loaded. */
const BUILT_IN_SOURCES: readonly BuiltInSource[] = [
  {
    id: "meet",
    label: "Google Meet",
    description: "Google Meet tabs and floating meet.google.com call windows",
    auto_prompt: true,
  },
  {
    id: "zoom",
    label: "Zoom",
    description: "Zoom desktop app or windows titled Zoom Meeting",
    auto_prompt: true,
  },
  {
    id: "youtube",
    label: "YouTube",
    description: "YouTube tabs, videos, and YouTube Music windows",
    auto_prompt: true,
  },
];

/**
 * Rows under the system audio switch: the app heard right now, and which apps
 * are recorded without asking. Render it only while system audio is on.
 */
export function SystemAudioSettings({
  settings,
  onPatch,
  onPermissionRequired,
}: {
  settings: AppSettings;
  onPatch: (patch: Partial<AppSettings>) => void;
  onPermissionRequired: () => Promise<boolean>;
}) {
  const [sources, setSources] = useState(BUILT_IN_SOURCES);
  const { detected, capturing, busy, error, retry, act } = useSourceCapture();

  useEffect(() => {
    let cancelled = false;
    loadRecognizedSources()
      .then((list) => {
        const builtIn = list.filter((source) => !source.custom);
        if (!cancelled && builtIn.length > 0) setSources(builtIn);
      })
      .catch(() => {
        // The same three sources are already listed.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const resume = () =>
    detected &&
    act("Could not start the capture.", async () => {
      if (await onPermissionRequired()) {
        await startSourceCapture(detected.source_id);
      }
    });

  return (
    <>
      {detected ? (
        <SettingRow
          label={
            capturing
              ? `Capturing ${detected.label}`
              : `${detected.label} detected`
          }
          description={
            <span role="status">
              {capturing
                ? `Recording the sound of ${detected.app_name}.`
                : `Open in ${detected.app_name}. Its sound is not being recorded.`}
            </span>
          }
        >
          <Button
            type="button"
            size="sm"
            variant={capturing ? "outline" : "default"}
            disabled={busy}
            onClick={() =>
              void (capturing
                ? act("Could not pause the capture.", stopSourceCapture)
                : resume())
            }
          >
            {capturing ? "Pause capture" : "Resume capture"}
          </Button>
        </SettingRow>
      ) : null}
      {error ? (
        <div className="flex items-center justify-between gap-6 px-4 py-2.5">
          <p
            role="alert"
            className="min-w-0 text-xs text-destructive prose-text"
          >
            {error}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={retry}
          >
            Check again
          </Button>
        </div>
      ) : null}
      {sources.map((source) => (
        <SettingSwitch
          key={source.id}
          label={`Auto capture ${source.label}`}
          description={source.description}
          checked={
            settings.source_auto_prompt.find(
              (entry) => entry.source_id === source.id,
            )?.auto_prompt ?? source.auto_prompt
          }
          onCheckedChange={(auto_prompt) =>
            onPatch({
              source_auto_prompt: [
                ...settings.source_auto_prompt.filter(
                  (entry) => entry.source_id !== source.id,
                ),
                { source_id: source.id, auto_prompt },
              ],
            })
          }
        />
      ))}
    </>
  );
}

/** The detected source and its capture, kept current by backend events. */
function useSourceCapture() {
  const [status, setStatus] = useState<SourceCaptureStatus>({
    detected: null,
    capturing: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Counts loads and events, so an older answer never replaces a newer one.
  const revision = useRef(0);

  const load = useCallback(async () => {
    const current = ++revision.current;
    try {
      const next = await loadSourceCaptureStatus();
      if (revision.current === current) setStatus(next);
    } catch (caught) {
      if (revision.current === current) {
        setError(
          failure("Could not check which apps are playing sound.", caught),
        );
      }
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      revision.current += 1;
    };
  }, [load]);

  useEffect(() => {
    if (!window.__TAURI_INTERNALS__) return;
    let cancelled = false;
    const unlisteners: Array<() => void> = [];
    const change = (patch: Partial<SourceCaptureStatus>) => {
      revision.current += 1;
      setStatus((current) => ({ ...current, ...patch }));
    };
    const handlers: Record<string, (payload: unknown) => void> = {
      "source-detected": (payload) =>
        change({ detected: payload as SourcePayload }),
      "source-ended": () => change({ detected: null }),
      "source-capture-started": () => {
        setError(null);
        change({ capturing: true });
      },
      "source-capture-stopped": () => change({ capturing: false }),
      "source-capture-error": (payload) => {
        change({ capturing: false });
        setError(
          failure(
            "The capture stopped.",
            (payload as { error?: string } | null)?.error,
          ),
        );
      },
    };
    void (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      for (const [name, handler] of Object.entries(handlers)) {
        if (cancelled) return;
        const unlisten = await listen(name, (event) => handler(event.payload));
        if (cancelled) unlisten();
        else unlisteners.push(unlisten);
      }
    })().catch((caught: unknown) => {
      if (!cancelled) {
        setError(failure("Could not watch for apps that play sound.", caught));
      }
    });
    return () => {
      cancelled = true;
      for (const unlisten of unlisteners) unlisten();
    };
  }, []);

  const act = async (failed: string, action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (caught) {
      setError(failure(failed, caught));
    } finally {
      setBusy(false);
    }
  };

  const retry = () => {
    setError(null);
    void load();
  };

  return { ...status, busy, error, retry, act };
}

function failure(summary: string, caught: unknown): string {
  const detail = caught instanceof Error ? caught.message : (caught ?? "");
  return `${summary} ${String(detail)}`.trim();
}
