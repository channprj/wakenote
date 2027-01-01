import { useEffect, useState } from "react";
import {
  SettingRow,
  SettingSwitch,
} from "@/components/settings/settings-controls";
import { Button } from "@/components/ui/button";
import { isCallSource, useSourceCapture } from "@/hooks/use-source-capture";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import {
  loadRecognizedSources,
  startSourceCapture,
  stopSourceCapture,
} from "@/lib/tauri-client";
import type { AppSettings, RecognizedSourceInfo } from "@/lib/types";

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
              ? t("Capturing {name}", { name: detected.label })
              : t("{name} detected", { name: detected.label })
          }
          description={
            <span role="status">
              {capturing
                ? t("Recording the sound of {app}.", { app: detected.app_name })
                : t("Open in {app}. Its sound is not being recorded.", {
                    app: detected.app_name,
                  })}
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
            {capturing ? t("Pause capture") : t("Resume capture")}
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
            {t("Check again")}
          </Button>
        </div>
      ) : null}
      {sources.map((source) => (
        <SettingSwitch
          key={source.id}
          label={t("Auto capture {name}", { name: source.label })}
          description={
            isCallSource(source.id)
              ? t(
                  "{description}. Records your microphone too, and saves the call in Meetings.",
                  { description: backendText(source.description) },
                )
              : backendText(source.description)
          }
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
