import { type FormEvent, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/hooks/use-app-snapshot";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { isComposingKey } from "@/lib/composition";
import { shownSpeakerName, speakerName } from "@/lib/meeting-transcript";
import { cn } from "@/lib/utils";

/** Lets people name the speakers of a finished meeting. */
export interface SpeakerNaming {
  /** How many passages each speaker has. */
  passages: ReadonlyMap<string, number>;
  onOpen: () => void;
  /** An empty name brings the letter back. */
  onName: (speaker: string, name: string) => Promise<void>;
}

/** The name above a passage. A click on it gives the speaker another one. */
export function SpeakerNameButton({
  speaker,
  name,
  naming,
  className,
  ...props
}: {
  speaker: string;
  name: string;
  naming: SpeakerNaming;
} & React.ComponentProps<"button">) {
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) naming.onOpen();
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          title={t("Name this speaker")}
          className={cn(
            "-ml-1.5 block max-w-full rounded-md px-1.5 text-left overflow-wrap-anywhere transition-colors outline-none hover:bg-foreground/6 focus-visible:ring-3 focus-visible:ring-focus data-[state=open]:bg-foreground/6",
            className,
          )}
          {...props}
        >
          {name}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={t("Name this speaker")}
        onEscapeKeyDown={(event) => {
          if (isComposingKey(event)) event.preventDefault();
        }}
      >
        <NameForm
          name={name}
          letter={shownSpeakerName(speaker, speakerName(speaker))}
          passages={naming.passages.get(speaker) ?? 0}
          onName={(next) => naming.onName(speaker, next)}
          onClose={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}

function NameForm({
  name,
  letter,
  passages,
  onName,
  onClose,
}: {
  name: string;
  /** What the speaker is called without a name. */
  letter: string;
  passages: number;
  onName: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const id = useId();
  const [value, setValue] = useState(name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (next: string) => {
    if (saving) return;
    const wanted = next.trim() || letter;
    if (wanted === name) {
      onClose();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onName(wanted === letter ? "" : wanted);
      onClose();
    } catch (cause) {
      setError(errorMessage(cause));
      setSaving(false);
    }
  };

  return (
    <form
      className="grid gap-3"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void save(value);
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor={id}>{t("Name")}</Label>
        <Input
          id={id}
          value={value}
          placeholder={letter}
          maxLength={60}
          readOnly={saving}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-note`}
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            // This Enter ends a Korean or Japanese composition.
            if (event.key === "Enter" && isComposingKey(event.nativeEvent)) {
              event.preventDefault();
            }
          }}
          onChange={(event) => setValue(event.currentTarget.value)}
        />
        <p
          id={`${id}-note`}
          role={error ? "alert" : undefined}
          className={cn(
            "text-xs",
            error ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {error !== null
            ? backendText(error)
            : t(
                passages === 1
                  ? "Changes {count} passage"
                  : "Changes {count} passages",
                { count: passages },
              )}
        </p>
      </div>
      <div className="flex items-center justify-between gap-2">
        {name === letter ? null : (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="-ml-2.5"
            onClick={() => void save("")}
          >
            {t("Reset to {name}", { name: letter })}
          </Button>
        )}
        <Button type="submit" size="sm" className="ml-auto" disabled={saving}>
          {saving ? <Spinner data-icon="inline-start" /> : null}
          {t("Save")}
        </Button>
      </div>
    </form>
  );
}
