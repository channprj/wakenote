import { PlusIcon, Trash2Icon } from "lucide-react";
import { useRef, useState } from "react";
import { DictionaryEntryDialog } from "@/components/dictionary/DictionaryEntryDialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import type {
  AppSettings,
  DictionaryEntry,
  DictionaryFileStatus,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { neighborFocus } from "./focus-neighbor";
import { flashRow, settingId } from "./setting-id";
import { SettingNotice } from "./SettingNotice";
import {
  SettingsDisclosure,
  SettingsGroup,
  SettingSwitch,
} from "./settings-controls";

/** Points out the row of an entry that was just added. */
function showRow(row: HTMLElement | null) {
  if (!row) return;
  row.scrollIntoView?.({ block: "nearest" });
  flashRow(row);
}

const SHORT_LIST = 6;
const FILE_EXAMPLE = `WakeNote = wake note, wake-note
Qwen3 ASR = qwen 3 asr, 큐원 ASR`;

type SavePatch = (patch: Partial<AppSettings>) => void | Promise<void>;

const errorText = (caught: unknown) =>
  caught instanceof Error ? caught.message : String(caught);

export function DictionarySettingsCard({
  settings,
  status,
  onPatch,
  onOpenFile,
  onReloadFile,
}: {
  settings: AppSettings;
  status: DictionaryFileStatus;
  onPatch: SavePatch;
  onOpenFile: () => void | Promise<void>;
  onReloadFile: () => void | Promise<void>;
}) {
  const { dictionary } = settings;
  const [editing, setEditing] = useState<DictionaryEntry | "new" | null>(null);
  const [deleting, setDeleting] = useState<DictionaryEntry | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [added, setAdded] = useState<DictionaryEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  /** Set once the deletion is confirmed. */
  const focusNeighbor = useRef<(() => boolean) | null>(null);

  async function perform(action: () => void | Promise<void>) {
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(errorText(caught));
    }
  }

  const visible = showAll ? dictionary : dictionary.slice(0, SHORT_LIST);
  const openFile = (
    <Button
      size="sm"
      variant="outline"
      onClick={() => void perform(onOpenFile)}
    >
      {t("Open dictionary.txt")}
    </Button>
  );

  return (
    <SettingsGroup
      title="Entries"
      description="Names and terms WakeNote should spell your way, in dictation and transcripts."
      action={
        <>
          <span role="status" className="sr-only">
            {added ? t("{term} added", { term: added.term }) : null}
          </span>
          <div
            data-setting={settingId("Add Dictionary entry")}
            className="rounded-md data-[flash=true]:animate-flash"
          >
            <Button
              ref={addRef}
              size="sm"
              variant="outline"
              aria-label={t("Add Dictionary entry")}
              onClick={() => setEditing("new")}
            >
              <PlusIcon data-icon="inline-start" />
              {t("Add entry")}
            </Button>
          </div>
        </>
      }
    >
      <SettingSwitch
        label="Enable shared Dictionary"
        checked={settings.dictionary_enabled}
        help="Models that accept hints get these terms in advance. Afterwards WakeNote replaces what was heard with your spelling, whichever model you use."
        onCheckedChange={(dictionary_enabled) =>
          void perform(() => onPatch({ dictionary_enabled }))
        }
      />
      {status.error ? (
        <SettingNotice action={openFile}>
          {t("dictionary.txt was not loaded: {error}", {
            error: backendText(status.error),
          })}
        </SettingNotice>
      ) : null}
      {error ? <SettingNotice>{backendText(error)}</SettingNotice> : null}
      {dictionary.length > 0 ? (
        <ul
          aria-label={t("Dictionary entries")}
          className={cn("py-1.5", !settings.dictionary_enabled && "opacity-55")}
        >
          {visible.map((entry) => (
            <li
              key={entry.id}
              ref={entry.id === added?.id ? showRow : undefined}
              className="group/row flex min-h-9 scroll-my-16 items-center pr-3 transition-colors hover:bg-accent data-[flash=true]:animate-flash"
            >
              <button
                type="button"
                data-entry
                aria-label={t("Edit Dictionary entry {term}", {
                  term: entry.term,
                })}
                onClick={() => setEditing(entry)}
                className="flex min-w-0 flex-1 items-baseline gap-3 self-stretch py-2 pl-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <span
                  className={cn(
                    "w-2/5 max-w-44 shrink-0 truncate text-sm font-medium",
                    !entry.enabled && "text-muted-foreground",
                  )}
                >
                  {entry.term}
                </span>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                  {entry.aliases.join(", ")}
                </span>
                {entry.enabled ? null : (
                  <span className="text-xs text-muted-foreground">
                    {t("Off")}
                  </span>
                )}
              </button>
              <IconButton
                label={t("Delete Dictionary entry {term}", {
                  term: entry.term,
                })}
                tooltip={t("Delete")}
                className="opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100"
                onClick={(event) => {
                  openerRef.current = event.currentTarget;
                  focusNeighbor.current = null;
                  setDeleting(entry);
                  setConfirming(true);
                }}
              >
                <Trash2Icon />
              </IconButton>
            </li>
          ))}
          {dictionary.length > SHORT_LIST ? (
            <li className="px-1.5 pt-1">
              <Button
                size="sm"
                variant="ghost"
                aria-expanded={showAll}
                className="aria-expanded:bg-transparent"
                onClick={() => {
                  setAdded(null);
                  setShowAll((current) => !current);
                }}
              >
                {showAll
                  ? t("Show fewer")
                  : t("Show all {count}", { count: dictionary.length })}
              </Button>
            </li>
          ) : null}
        </ul>
      ) : (
        <p className="px-4 py-3 text-sm text-muted-foreground">
          {t("No entries yet. Add a name or term that comes out misspelled.")}
        </p>
      )}
      <SettingsDisclosure
        title="Edit as a text file"
        description={
          status.error
            ? "dictionary.txt has a mistake. The entries above stay in use."
            : "Changes you save in dictionary.txt load by themselves."
        }
      >
        <div className="flex flex-col gap-2.5 px-4 py-3">
          <pre
            role="region"
            aria-label={t("Dictionary file format example")}
            tabIndex={0}
            className="overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-xs leading-5 text-muted-foreground"
          >
            <code>{`${t("# Canonical term = aliases")}\n${FILE_EXAMPLE}`}</code>
          </pre>
          <p className="text-xs break-all text-muted-foreground">
            {status.path}
          </p>
          <div className="flex gap-2">
            {status.error ? null : openFile}
            <Button
              size="sm"
              variant="ghost"
              aria-label={t("Reload dictionary.txt")}
              onClick={() => void perform(onReloadFile)}
            >
              {t("Reload")}
            </Button>
          </div>
        </div>
      </SettingsDisclosure>

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      >
        {editing ? (
          <DictionaryEntryDialog
            key={editing === "new" ? "new" : editing.id}
            entry={editing === "new" ? null : editing}
            settings={settings}
            onPatch={onPatch}
            onSaved={(entry) => {
              if (editing !== "new") return;
              setShowAll(true);
              setAdded(entry);
            }}
            onClose={() => setEditing(null)}
          />
        ) : null}
      </Dialog>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            // The button that opened this dialog leaves with its row.
            if (!focusNeighbor.current) return;
            event.preventDefault();
            if (!focusNeighbor.current()) addRef.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Delete “{term}”?", { term: deleting?.term ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "WakeNote stops correcting this term in new text. This cannot be undone. To keep the entry without using it, turn it off instead.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                focusNeighbor.current = neighborFocus(
                  openerRef.current!,
                  "li",
                  "[data-entry]",
                );
                // Its id is free for another entry now.
                setAdded(null);
                void perform(() =>
                  onPatch({
                    dictionary: dictionary.filter(
                      ({ id }) => id !== deleting?.id,
                    ),
                  }),
                );
              }}
            >
              {t("Delete entry")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsGroup>
  );
}
