import { TriangleAlertIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { t, type Text, tx, verbatim } from "@/i18n";
import { showInFileManagerLabel } from "@/lib/primary-modifier";
import { isComposingKey } from "@/lib/composition";
import type { AppSettings } from "@/lib/types";
import {
  SettingRow,
  SettingSegmented,
  SettingSelect,
  SettingSwitch,
  SettingsGroup,
  SettingsStack,
} from "./settings-controls";
import { confirmSaveRootDisabledReason } from "./settings-helpers";
import type { SettingsActions } from "./types";

const FORMAT_EFFECT: Record<AppSettings["audio_format"], Text> = {
  m4a: "Small files that play on Apple devices and in most apps.",
  mp3: "Small files that play almost anywhere.",
  wav: "Uncompressed and much larger: about 350 MB for an hour of recording.",
};

export function StorageSettings({
  settings,
  actions,
}: {
  settings: AppSettings;
  actions: SettingsActions;
}) {
  const { audio_format: format, audio_bitrate_kbps: bitrate } = settings;
  const compressed = format !== "wav";
  const megabytesPerHour = Math.round((bitrate * 3_600) / 8 / 1_000);
  const today = new Date();

  return (
    <SettingsStack>
      <SettingsGroup>
        <SaveFolderRow settings={settings} actions={actions} today={today} />
      </SettingsGroup>

      <SettingsGroup title="Audio files">
        <SettingSelect
          label="Audio format"
          description={FORMAT_EFFECT[format]}
          value={format}
          options={[
            { value: "m4a", label: "M4A (recommended)" },
            { value: "mp3", label: verbatim("MP3") },
            { value: "wav", label: verbatim("WAV") },
          ]}
          onValueChange={(audio_format) =>
            void actions.onPatch({ audio_format })
          }
        />
        <SettingSegmented
          label="Compressed bitrate"
          description={
            compressed
              ? t(
                  "About {size} MB for an hour of recording. Higher sounds better.",
                  { size: megabytesPerHour },
                )
              : "WAV files are not compressed, so this has no effect."
          }
          value={String(bitrate)}
          disabled={!compressed}
          options={[
            { value: "64", label: verbatim("64 kbps") },
            { value: "96", label: verbatim("96 kbps") },
            { value: "128", label: verbatim("128 kbps") },
          ]}
          onValueChange={(audio_bitrate_kbps) =>
            void actions.onPatch({
              audio_bitrate_kbps: Number(audio_bitrate_kbps),
            })
          }
        />
        <SettingSwitch
          label="Don't keep audio files"
          description="Deletes a recording's audio once its transcript is saved. You cannot play it back or transcribe it again."
          help="Recordings that fail, need review, or are transcribed again keep their audio. So do files you import."
          checked={settings.discard_transcript_audio}
          onCheckedChange={(discard_transcript_audio) =>
            void actions.onPatch({ discard_transcript_audio })
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Diagnostics">
        <SettingSwitch
          label="Diagnostic logs"
          description={
            <>
              {t(
                "Writes errors and events to a file, for finding the cause of a problem.",
              )}
              <span className="mt-0.5 block font-mono text-2xs overflow-wrap-anywhere">
                {settings.save_root || t("Save folder")}/logs/{logPath(today)}
              </span>
            </>
          }
          checked={settings.diagnostic_logging_enabled}
          onCheckedChange={(diagnostic_logging_enabled) =>
            void actions.onPatch({ diagnostic_logging_enabled })
          }
        />
      </SettingsGroup>
    </SettingsStack>
  );
}

function SaveFolderRow({
  settings,
  actions,
  today,
}: {
  settings: AppSettings;
  actions: SettingsActions;
  today: Date;
}) {
  // A saved folder becomes the live archive at once, so typing stays local
  // until the edit is finished.
  const [draft, setDraft] = useState(settings.save_root);
  const editing = useRef(false);
  const canceled = useRef(false);
  useEffect(() => {
    if (!editing.current) setDraft(settings.save_root);
  }, [settings.save_root]);
  const save = () => void actions.onPatch({ save_root: draft });
  const finishEdit = () => {
    editing.current = false;
    if (canceled.current || !draft.trim()) {
      canceled.current = false;
      setDraft(settings.save_root);
    } else if (draft !== settings.save_root) {
      save();
    }
  };
  const missing = confirmSaveRootDisabledReason({ save_root: draft }) !== null;

  return (
    <SettingRow
      stacked
      label="Save folder"
      htmlFor="save-folder"
      description="WakeNote saves here and shows only what is in this folder. Files already saved are not moved."
    >
      <div className="flex flex-wrap gap-2">
        <Input
          id="save-folder"
          className="w-auto min-w-52 flex-1"
          value={draft}
          title={draft || undefined}
          placeholder={t("Choose a folder")}
          spellCheck={false}
          onFocus={() => {
            editing.current = true;
          }}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={finishEdit}
          onKeyDown={(event) => {
            if (isComposingKey(event.nativeEvent)) return;
            if (event.key !== "Enter" && event.key !== "Escape") return;
            event.preventDefault();
            canceled.current = event.key === "Escape";
            event.currentTarget.blur();
          }}
        />
        <Button
          type="button"
          variant="outline"
          onClick={actions.onChooseSaveRoot}
        >
          {t("Change…")}
        </Button>
        {missing ? null : (
          <Button
            type="button"
            variant="ghost"
            onClick={actions.onRevealSaveFolder}
          >
            {t(showInFileManagerLabel())}
          </Button>
        )}
      </div>
      {missing ? (
        <p className="mt-2.5 flex items-center gap-1.5 text-xs text-warning">
          <TriangleAlertIcon aria-hidden="true" className="size-3.5 shrink-0" />
          {t("Choose a folder first. Recordings need a place to go.")}
        </p>
      ) : settings.save_root_confirmed ? null : (
        <div className="mt-2.5 flex items-center justify-between gap-4">
          <p className="flex items-center gap-1.5 text-xs text-warning">
            <TriangleAlertIcon
              aria-hidden="true"
              className="size-3.5 shrink-0"
            />
            {t("WakeNote picked this folder. Keep it, or change it first.")}
          </p>
          <Button type="button" size="sm" onClick={save}>
            {t("Use this folder")}
          </Button>
        </div>
      )}
      {settings.save_root ? (
        <p className="mt-2.5 text-xs text-muted-foreground overflow-wrap-anywhere">
          {tx("Example: {path}, with its transcript in .txt and .json", {
            path: (
              <span className="font-mono text-2xs">
                {settings.save_root}/{recordingPath(today)}.
                {settings.audio_format}
              </span>
            ),
          })}
        </p>
      ) : null}
    </SettingRow>
  );
}

function dateParts(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    year: String(date.getFullYear()),
    month: pad(date.getMonth() + 1),
    day: pad(date.getDate()),
  };
}

/** The layout the recorder uses: `20261230/261230-091204`. */
function recordingPath(date: Date): string {
  const { year, month, day } = dateParts(date);
  return `${year}${month}${day}/${year.slice(2)}${month}${day}-091204`;
}

/** The layout the logger uses: `2026/12/261230.log`. */
function logPath(date: Date): string {
  const { year, month, day } = dateParts(date);
  return `${year}/${month}/${year.slice(2)}${month}${day}.log`;
}
