import { TriangleAlertIcon } from "lucide-react";
import { type FormEvent, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import type { AppSettings, DictionaryEntry } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  aliasOwner,
  dictionaryKey,
  nextDictionaryEntryId,
  parseDictionaryAliases,
  withDictionaryEntry,
} from "./entries";

/** What may be a Korean ending that sticks to the word before it. */
const KOREAN_ENDING =
  /[가-힣](은|는|이|가|을|를|의|에|도|로|와|과|에서|에게|입니다)$/;

/**
 * Adds or changes one spelling. A new one that the Dictionary has already gets
 * what was heard added to it.
 */
export function DictionaryEntryDialog({
  entry,
  heard,
  settings,
  onPatch,
  onSaved,
  onClose,
}: {
  /** Null adds a new entry. */
  entry: DictionaryEntry | null;
  /** The wrong word, or "" when it is not known, to correct what was read. */
  heard?: string;
  settings: Pick<AppSettings, "dictionary" | "dictionary_enabled">;
  onPatch: (patch: Partial<AppSettings>) => void | Promise<void>;
  onSaved: (entry: DictionaryEntry) => void;
  onClose: () => void;
}) {
  const { dictionary } = settings;
  const correcting = heard !== undefined;
  const id = useId();
  const [term, setTerm] = useState(entry?.term ?? "");
  const [aliasText, setAliasText] = useState(
    entry?.aliases.join(", ") ?? heard ?? "",
  );
  const [enabled, setEnabled] = useState(entry?.enabled ?? true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false);

  const spelling = term.trim();
  const same = dictionary.find(
    (other) =>
      other.id !== entry?.id &&
      dictionaryKey(other.term) === dictionaryKey(spelling),
  );
  const known = entry ? undefined : same;
  const aliases = parseDictionaryAliases(aliasText, spelling);
  const next: DictionaryEntry = known
    ? {
        ...known,
        aliases: parseDictionaryAliases(
          [...known.aliases, ...aliases].join(","),
          known.term,
        ),
        enabled: true,
      }
    : {
        id: entry?.id ?? nextDictionaryEntryId(dictionary),
        term: spelling,
        aliases,
        enabled,
      };
  const owner = next.enabled ? aliasOwner(dictionary, next) : null;
  const complete =
    known?.enabled === true && next.aliases.length === known.aliases.length;
  // The same term twice makes dictionary.txt unreadable.
  const refused = entry !== null && same !== undefined;
  const off = correcting && !settings.dictionary_enabled;
  const ready =
    spelling !== "" &&
    !refused &&
    (!complete || off) &&
    (!correcting || aliasText.trim() !== "");

  async function save(turnOn: boolean) {
    if (saving.current || !ready || (complete && !turnOn)) return;
    saving.current = true;
    setPending(true);
    setError(null);
    try {
      await onPatch({
        dictionary: withDictionaryEntry(dictionary, next),
        ...(turnOn ? { dictionary_enabled: true } : {}),
      });
      onSaved(next);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setPending(false);
      saving.current = false;
    }
  }

  const keepOpenWhileSaving = (event: Event) => {
    if (saving.current) event.preventDefault();
  };

  let termHelp = t("The way it should be written.");
  if (refused) termHelp = t("This term is already in the Dictionary.");
  else if (known && !known.enabled) {
    termHelp = t("{term} is in the Dictionary but off. Saving turns it on.", {
      term: known.term,
    });
  } else if (complete && aliases.length > 0) {
    termHelp = t("The Dictionary already corrects this to {term}.", {
      term: next.term,
    });
  } else if (known) {
    termHelp = t(
      !complete
        ? "{term} is already in the Dictionary. This adds what was heard."
        : known.term !== spelling
          ? "{term} is already in the Dictionary. To change its capitals, edit it in Settings › Dictionary."
          : "{term} is already in the Dictionary.",
      { term: known.term },
    );
  }
  const ending = aliases
    .map((alias) => KOREAN_ENDING.exec(alias)?.[1])
    .find((syllable) => syllable && !spelling.endsWith(syllable));
  let heardHelp = t(
    correcting
      ? "What WakeNote wrote instead. Separate several with commas."
      : "What WakeNote wrote instead. Separate several with commas. Optional.",
  );
  if (owner) {
    heardHelp = t("“{alias}” becomes {term} now. Saving changes that.", {
      alias: owner.alias,
      term: owner.term,
    });
  } else if (ending) {
    heardHelp = t(
      "If {ending} at the end is not part of the word, leave it out.",
      { ending },
    );
  } else if (
    correcting &&
    spelling &&
    aliases.length === 0 &&
    aliasText.trim()
  ) {
    heardHelp = t(
      "Only capital letters differ, which not every model follows.",
    );
  }

  return (
    <DialogContent
      showCloseButton={!pending}
      onEscapeKeyDown={keepOpenWhileSaving}
      onInteractOutside={keepOpenWhileSaving}
    >
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void save(off);
        }}
        className="contents"
      >
        <DialogHeader>
          <DialogTitle>
            {t(
              entry
                ? "Edit Dictionary entry"
                : correcting
                  ? "Correct a word"
                  : "Add Dictionary entry",
            )}
          </DialogTitle>
          <DialogDescription className="prose-text">
            {t(
              "WakeNote writes it your way in everything it transcribes from now on.",
            )}
            {correcting
              ? ` ${t("Text you already have stays as it is.")}`
              : null}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-term`}>{t("Correct spelling")}</Label>
            <Input
              id={`${id}-term`}
              value={term}
              disabled={pending}
              placeholder="WakeNote"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={refused || undefined}
              aria-describedby={`${id}-term-help`}
              autoFocus
              onChange={(event) => setTerm(event.currentTarget.value)}
            />
            <p
              id={`${id}-term-help`}
              aria-live="polite"
              className={cn(
                "text-xs",
                refused ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {termHelp}
            </p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-heard`}>{t("Heard as")}</Label>
            <Input
              id={`${id}-heard`}
              value={aliasText}
              disabled={pending}
              placeholder="wake note, wake-note"
              autoComplete="off"
              spellCheck={false}
              aria-describedby={`${id}-heard-help`}
              onChange={(event) => setAliasText(event.currentTarget.value)}
            />
            <p
              id={`${id}-heard-help`}
              aria-live="polite"
              className="text-xs text-muted-foreground"
            >
              {heardHelp}
            </p>
          </div>
          {entry ? (
            <div className="flex items-center gap-4">
              <div className="flex-1">
                <Label htmlFor={`${id}-enabled`}>{t("Enabled")}</Label>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {t("Turn off to keep the entry without using it.")}
                </p>
              </div>
              <Switch
                id={`${id}-enabled`}
                aria-label={t("Enable Dictionary entry")}
                checked={enabled}
                disabled={pending}
                onCheckedChange={setEnabled}
              />
            </div>
          ) : null}
          {off ? (
            <p className="flex items-center gap-2 text-sm">
              <TriangleAlertIcon
                aria-hidden="true"
                className="size-4 shrink-0 text-warning"
              />
              {t("The Dictionary is off, so nothing is corrected yet.")}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {backendText(error)}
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
            {t("Cancel")}
          </Button>
          {off ? (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={pending || !ready || complete}
                onClick={() => void save(false)}
              >
                {t("Save only")}
              </Button>
              <Button type="submit" disabled={pending || !ready}>
                {t("Save and turn on")}
              </Button>
            </>
          ) : (
            <Button
              type="submit"
              aria-label={t("Save Dictionary entry")}
              disabled={pending || !ready}
            >
              {t("Save")}
            </Button>
          )}
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
