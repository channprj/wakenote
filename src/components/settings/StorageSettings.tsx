import { TriangleAlertIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import {
  confirmSaveRootDisabledReason,
  isSameFolder,
} from "./settings-helpers";
import type { SettingsActions } from "./types";

const FORMAT_EFFECT: Record<AppSettings["audio_format"], string> = {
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
            { value: "mp3", label: "MP3" },
            { value: "wav", label: "WAV" },
          ]}
          onValueChange={(audio_format) =>
            void actions.onPatch({ audio_format })
          }
        />
        <SettingSegmented
          label="Compressed bitrate"
          description={
            compressed
              ? `About ${megabytesPerHour} MB for an hour of recording. Higher sounds better.`
              : "WAV files are not compressed, so this has no effect."
          }
          value={String(bitrate)}
          disabled={!compressed}
          options={[
            { value: "64", label: "64 kbps" },
            { value: "96", label: "96 kbps" },
            { value: "128", label: "128 kbps" },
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
              Writes errors and events to a file, for finding the cause of a
              problem.
              <span className="mt-0.5 block font-mono text-2xs overflow-wrap-anywhere">
                {settings.save_root || "Save folder"}/logs/{logPath(today)}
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
  useSaveFolderNotice(settings, actions);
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
    if (canceled.current) {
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
          placeholder="Choose a folder"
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
          Change…
        </Button>
        {missing ? null : (
          <Button
            type="button"
            variant="ghost"
            onClick={actions.onRevealSaveFolder}
          >
            Show in Finder
          </Button>
        )}
      </div>
      {missing ? (
        <p className="mt-2.5 flex items-center gap-1.5 text-xs text-warning">
          <TriangleAlertIcon aria-hidden="true" className="size-3.5 shrink-0" />
          Choose a folder first. Recordings need a place to go.
        </p>
      ) : settings.save_root_confirmed ? null : (
        <div className="mt-2.5 flex items-center justify-between gap-4">
          <p className="flex items-center gap-1.5 text-xs text-warning">
            <TriangleAlertIcon
              aria-hidden="true"
              className="size-3.5 shrink-0"
            />
            WakeNote picked this folder. Keep it, or change it first.
          </p>
          <Button type="button" size="sm" onClick={save}>
            Use this folder
          </Button>
        </div>
      )}
      {settings.save_root ? (
        <p className="mt-2.5 text-xs text-muted-foreground overflow-wrap-anywhere">
          Example:{" "}
          <span className="font-mono text-2xs">
            {settings.save_root}/{recordingPath(today)}.{settings.audio_format}
          </span>
          , with its transcript in .txt and .json
        </p>
      ) : null}
    </SettingRow>
  );
}

const FOLDER_TOAST = "save-folder-changed";

/**
 * Says where earlier recordings are once another folder is in use, however it
 * was picked. The notice outlives this page, because the lists that are empty
 * now are on other pages.
 */
function useSaveFolderNotice(
  { save_root: folder, save_root_confirmed: confirmed }: AppSettings,
  { onPatch }: SettingsActions,
) {
  const last = useRef({ folder, confirmed });
  /** Where Undo leads while the notice is up. */
  const offered = useRef<string | null>(null);
  useEffect(() => {
    const before = last.current;
    // An emptied field is not a place. The folder from before it still counts.
    if (folder.trim()) last.current = { folder, confirmed };
    // By Undo, or because the change could not be saved.
    const returned = offered.current === folder;
    if (!returned && isSameFolder(before.folder, folder)) return;
    offered.current = null;
    if (returned || !before.confirmed || !before.folder.trim()) {
      toast.dismiss(FOLDER_TOAST);
      return;
    }
    offered.current = before.folder;
    const forget = () => {
      offered.current = null;
    };
    toast("Save folder changed", {
      id: FOLDER_TOAST,
      description: `Earlier recordings stay in ${before.folder}.`,
      duration: 15_000,
      closeButton: true,
      action: {
        label: "Undo",
        onClick: () => void onPatch({ save_root: before.folder }),
      },
      onAutoClose: forget,
      onDismiss: forget,
    });
  }, [folder, confirmed, onPatch]);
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
