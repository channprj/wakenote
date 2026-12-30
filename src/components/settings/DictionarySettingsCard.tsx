import { PlusIcon, Trash2Icon } from "lucide-react";
import { type FormEvent, useId, useRef, useState } from "react";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type {
  AppSettings,
  DictionaryEntry,
  DictionaryFileStatus,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { neighborFocus } from "./focus-neighbor";
import { flashRow } from "./setting-id";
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
const FILE_EXAMPLE = `# Canonical term = aliases
WakeNote = wake note, wake-note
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
      Open dictionary.txt
    </Button>
  );

  return (
    <SettingsGroup
      title="Dictionary"
      description="Names and terms WakeNote should spell your way, in dictation and transcripts."
      action={
        <>
          <span role="status" className="sr-only">
            {added ? `${added.term} added` : null}
          </span>
          <Button
            ref={addRef}
            size="sm"
            variant="outline"
            aria-label="Add Dictionary entry"
            onClick={() => setEditing("new")}
          >
            <PlusIcon data-icon="inline-start" />
            Add entry
          </Button>
        </>
      }
    >
      <SettingSwitch
        label="Enable shared Dictionary"
        checked={settings.dictionary_enabled}
        help="Models that accept hints get these terms in advance. Afterwards the listed aliases are replaced, whichever model you use."
        onCheckedChange={(dictionary_enabled) =>
          void perform(() => onPatch({ dictionary_enabled }))
        }
      />
      {status.error ? (
        <SettingNotice action={openFile}>
          dictionary.txt was not loaded: {status.error}
        </SettingNotice>
      ) : null}
      {error ? <SettingNotice>{error}</SettingNotice> : null}
      {dictionary.length > 0 ? (
        <ul
          aria-label="Dictionary entries"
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
                aria-label={`Edit Dictionary entry ${entry.term}`}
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
                  <span className="text-xs text-muted-foreground">Off</span>
                )}
              </button>
              <IconButton
                label={`Delete Dictionary entry ${entry.term}`}
                tooltip="Delete"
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
                {showAll ? "Show fewer" : `Show all ${dictionary.length}`}
              </Button>
            </li>
          ) : null}
        </ul>
      ) : (
        <p className="px-4 py-3 text-sm text-muted-foreground">
          No entries yet. Add a name or term that comes out misspelled.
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
            aria-label="Dictionary file format example"
            tabIndex={0}
            className="overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-xs leading-5 text-muted-foreground"
          >
            <code>{FILE_EXAMPLE}</code>
          </pre>
          <p className="text-xs break-all text-muted-foreground">
            {status.path}
          </p>
          <div className="flex gap-2">
            {status.error ? null : openFile}
            <Button
              size="sm"
              variant="ghost"
              aria-label="Reload dictionary.txt"
              onClick={() => void perform(onReloadFile)}
            >
              Reload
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
            dictionary={dictionary}
            onPatch={onPatch}
            onAdded={(entry) => {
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
            <AlertDialogTitle>Delete “{deleting?.term}”?</AlertDialogTitle>
            <AlertDialogDescription>
              WakeNote stops correcting this term in new text. This cannot be
              undone. To keep the entry without using it, turn it off instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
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
              Delete entry
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsGroup>
  );
}

function DictionaryEntryDialog({
  entry,
  dictionary,
  onPatch,
  onAdded,
  onClose,
}: {
  /** Null adds a new entry. */
  entry: DictionaryEntry | null;
  dictionary: DictionaryEntry[];
  onPatch: SavePatch;
  onAdded: (entry: DictionaryEntry) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [term, setTerm] = useState(entry?.term ?? "");
  const [aliases, setAliases] = useState(entry?.aliases.join(", ") ?? "");
  const [enabled, setEnabled] = useState(entry?.enabled ?? true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false);
  const title = entry ? "Edit Dictionary entry" : "Add Dictionary entry";
  const spelling = term.trim();
  // The same term twice makes dictionary.txt unreadable.
  const duplicate = dictionary.some(
    (other) =>
      other.id !== entry?.id &&
      dictionaryComparisonKey(other.term) === dictionaryComparisonKey(spelling),
  );

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving.current || !spelling || duplicate) return;
    const next: DictionaryEntry = {
      id: entry?.id ?? nextDictionaryEntryId(dictionary),
      term: spelling,
      aliases: parseDictionaryAliases(aliases, spelling),
      enabled,
    };
    saving.current = true;
    setPending(true);
    setError(null);
    try {
      await onPatch({
        dictionary: entry
          ? dictionary.map((other) => (other.id === entry.id ? next : other))
          : [...dictionary, next],
      });
      if (!entry) onAdded(next);
      onClose();
    } catch (caught) {
      setError(errorText(caught));
      setPending(false);
      saving.current = false;
    }
  }

  const keepOpenWhileSaving = (event: Event) => {
    if (saving.current) event.preventDefault();
  };

  return (
    <DialogContent
      aria-label={title}
      showCloseButton={!pending}
      onEscapeKeyDown={keepOpenWhileSaving}
      onInteractOutside={keepOpenWhileSaving}
    >
      <form onSubmit={(event) => void save(event)} className="contents">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            WakeNote replaces each alias with your spelling.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-term`}>Canonical term</Label>
            <Input
              id={`${id}-term`}
              value={term}
              disabled={pending}
              placeholder="WakeNote"
              aria-invalid={duplicate || undefined}
              aria-describedby={`${id}-term-help`}
              autoFocus
              onChange={(event) => setTerm(event.currentTarget.value)}
            />
            <p
              id={`${id}-term-help`}
              role={duplicate ? "alert" : undefined}
              className={cn(
                "text-xs",
                duplicate ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {duplicate
                ? "This term is already in the dictionary."
                : "The spelling you want."}
            </p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-aliases`}>Aliases</Label>
            <Input
              id={`${id}-aliases`}
              value={aliases}
              disabled={pending}
              placeholder="wake note, wake-note"
              aria-describedby={`${id}-aliases-help`}
              onChange={(event) => setAliases(event.currentTarget.value)}
            />
            <p
              id={`${id}-aliases-help`}
              className="text-xs text-muted-foreground"
            >
              What gets written instead, separated by commas. Optional.
            </p>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex-1">
              <Label htmlFor={`${id}-enabled`}>Enabled</Label>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Turn off to keep the entry without using it.
              </p>
            </div>
            <Switch
              id={`${id}-enabled`}
              aria-label="Enable Dictionary entry"
              checked={enabled}
              disabled={pending}
              onCheckedChange={setEnabled}
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            aria-label="Save Dictionary entry"
            disabled={pending || !spelling || duplicate}
          >
            Save
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

export function nextDictionaryEntryId(entries: DictionaryEntry[]): string {
  const ids = new Set(entries.map((entry) => entry.id));
  let index = 1;
  while (ids.has(`dictionary-${index}`)) index += 1;
  return `dictionary-${index}`;
}

export function parseDictionaryAliases(value: string, term: string): string[] {
  const canonicalKey = dictionaryComparisonKey(term.trim());
  const seen = new Set<string>();
  return value
    .split(",")
    .map((alias) => alias.trim())
    .filter((alias) => {
      const key = dictionaryComparisonKey(alias);
      if (!alias || key === canonicalKey || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function dictionaryComparisonKey(value: string): string {
  return /^[\x00-\x7F]*$/.test(value) ? value.toLowerCase() : value;
}
