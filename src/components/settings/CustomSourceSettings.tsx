import { PlusIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import { isComposingKey } from "@/lib/composition";
import type { AppSettings, CustomSourceEntry } from "@/lib/types";

const UNDO_TOAST = "custom-source-removed";

/** Editable list of apps and sites recognized by words in a window title. */
export function CustomSourceSettings({
  settings,
  onPatch,
}: {
  settings: AppSettings;
  onPatch: (patch: Partial<AppSettings>) => void;
}) {
  const saved = settings.custom_sources;
  const [adding, setAdding] = useState(false);
  // Leaving a field and pressing a button in one click saves twice; the second
  // save must build on the first.
  const latest = useRef(saved);
  useEffect(() => {
    latest.current = saved;
  }, [saved]);
  useEffect(() => () => void toast.dismiss(UNDO_TOAST), []);

  const save = (next: CustomSourceEntry[]) => {
    latest.current = next;
    onPatch({ custom_sources: next });
  };
  const update = (id: string, patch: Partial<CustomSourceEntry>) =>
    save(
      latest.current.map((source) =>
        source.id === id ? { ...source, ...patch } : source,
      ),
    );
  const remove = (source: CustomSourceEntry) => {
    const index = latest.current.findIndex(({ id }) => id === source.id);
    save(latest.current.filter(({ id }) => id !== source.id));
    toast(t("Removed {name}", { name: source.label }), {
      id: UNDO_TOAST,
      action: {
        label: t("Undo"),
        onClick: () =>
          save([
            ...latest.current.slice(0, index),
            source,
            ...latest.current.slice(index),
          ]),
      },
    });
  };

  return (
    <div className="px-4 py-3">
      {saved.length > 0 || adding ? (
        <>
          <div
            aria-hidden="true"
            className="flex items-center gap-3 pb-1.5 text-xs text-muted-foreground"
          >
            <span className="flex-1">{t("Words in the window title")}</span>
            <span>{t("Auto capture")}</span>
            <span className="w-7" />
          </div>
          <ul className="flex flex-col gap-2">
            {saved.map((source) => (
              <CustomSourceRow
                key={source.id}
                source={source}
                onChange={(patch) => update(source.id, patch)}
                onRemove={() => remove(source)}
              />
            ))}
            {adding ? (
              <li className="flex items-center gap-3">
                <PatternInput
                  autoFocus
                  label={t("New custom source")}
                  text=""
                  onSave={(patch) =>
                    save([
                      ...latest.current,
                      {
                        id: nextCustomSourceId(latest.current),
                        auto_prompt: true,
                        ...patch,
                      },
                    ])
                  }
                  onDone={() => setAdding(false)}
                />
                <span className="w-24 shrink-0" />
              </li>
            ) : null}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground prose-text">
            {t(
              "Separate words with commas. The first one is the name shown in transcripts.",
            )}
          </p>
        </>
      ) : (
        <p className="text-xs text-muted-foreground prose-text">
          {t(
            "Nothing added yet. Add an app or site that is not listed above, such as Slack huddle.",
          )}
        </p>
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="mt-3"
        disabled={adding}
        onClick={() => setAdding(true)}
      >
        <PlusIcon data-icon="inline-start" />
        {t("Add source")}
      </Button>
    </div>
  );
}

function CustomSourceRow({
  source,
  onChange,
  onRemove,
}: {
  source: CustomSourceEntry;
  onChange: (patch: Partial<CustomSourceEntry>) => void;
  onRemove: () => void;
}) {
  return (
    <li className="flex items-center gap-3">
      <PatternInput
        label={t("Window title words for {name}", { name: source.label })}
        text={customSourceText(source)}
        onSave={onChange}
      />
      <span className="flex w-14 shrink-0 justify-end">
        <Switch
          aria-label={t("Auto capture {name}", { name: source.label })}
          checked={source.auto_prompt}
          onCheckedChange={(auto_prompt) => onChange({ auto_prompt })}
        />
      </span>
      <IconButton
        label={t("Remove {name}", { name: source.label })}
        tooltip={t("Remove")}
        onClick={onRemove}
      >
        <Trash2Icon />
      </IconButton>
    </li>
  );
}

/** Saves on Enter or when left; Escape or an empty field keeps the old words. */
function PatternInput({
  label,
  text,
  autoFocus,
  onSave,
  onDone,
}: {
  label: string;
  text: string;
  autoFocus?: boolean;
  onSave: (patch: Pick<CustomSourceEntry, "label" | "title_patterns">) => void;
  onDone?: () => void;
}) {
  const [draft, setDraft] = useState(text);
  const canceled = useRef(false);
  useEffect(() => setDraft(text), [text]);

  return (
    <Input
      aria-label={label}
      autoFocus={autoFocus}
      value={draft}
      placeholder="Slack huddle, Discord"
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={() => {
        const next = parseCustomSourceInput(draft);
        if (canceled.current || next.title_patterns.length === 0) {
          setDraft(text);
        } else if (next.title_patterns.join(", ") !== text) {
          onSave(next);
        }
        canceled.current = false;
        onDone?.();
      }}
      onKeyDown={(event) => {
        if (isComposingKey(event.nativeEvent)) return;
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        canceled.current = event.key === "Escape";
        event.currentTarget.blur();
      }}
    />
  );
}

function customSourceText(source: CustomSourceEntry): string {
  return source.title_patterns.length > 0
    ? source.title_patterns.join(", ")
    : source.label;
}

function parseCustomSourceInput(
  value: string,
): Pick<CustomSourceEntry, "label" | "title_patterns"> {
  const title_patterns = value
    .split(",")
    .map((pattern) => pattern.trim())
    .filter(Boolean);
  return { label: title_patterns[0] ?? "", title_patterns };
}

function nextCustomSourceId(sources: readonly CustomSourceEntry[]): string {
  const used = new Set(sources.map((source) => source.id));
  let index = sources.length + 1;
  while (used.has(`custom-source-${index}`)) index += 1;
  return `custom-source-${index}`;
}
