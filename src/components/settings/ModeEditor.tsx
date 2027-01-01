import { type FormEvent, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { HotkeyRecorder } from "@/hooks/use-hotkey-recorder";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import {
  addMode,
  AS_SPOKEN_MODE,
  defaultModePrompt,
  effectivePrompt,
  findMode,
  isBuiltInMode,
  modeName,
  renameMode,
  setModePrompt,
} from "@/lib/output-modes";
import type { AppSettings } from "@/lib/types";
import { HotkeyRow } from "./DictationHotkeys";

export interface ModeEditorTarget {
  /** Null adds a new mode. */
  id: string | null;
  /** Gets the focus back when the editor closes. */
  opener: HTMLElement;
}

interface ModeEditorProps {
  settings: AppSettings;
  recorder: HotkeyRecorder;
  onSave: (patch: Partial<AppSettings>) => void | Promise<void>;
  onClose: () => void;
}

export function ModeEditor({
  target,
  ...props
}: ModeEditorProps & { target: ModeEditorTarget | null }) {
  return (
    <Dialog
      open={target !== null}
      onOpenChange={(open) => !open && props.onClose()}
    >
      {target ? (
        <ModeForm key={target.id ?? "new"} target={target} {...props} />
      ) : null}
    </Dialog>
  );
}

function ModeForm({
  target,
  settings,
  recorder,
  onSave,
  onClose,
}: ModeEditorProps & { target: ModeEditorTarget }) {
  const id = useId();
  const mode = target.id === null ? null : findMode(settings, target.id);
  const builtIn = mode !== null && isBuiltInMode(mode.id);
  const standard = mode?.id === AS_SPOKEN_MODE;
  const [initial] = useState(() => ({
    name: mode?.name ?? "",
    prompt: mode ? effectivePrompt(mode) : "",
  }));
  const [name, setName] = useState(initial.name);
  const [prompt, setPrompt] = useState(initial.prompt);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false);
  const dirty = name !== initial.name || prompt !== initial.prompt;
  const blank = !name.trim() || !prompt.trim();
  const defaultPrompt = mode ? defaultModePrompt(mode.id) : "";

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving.current || standard || blank) return;
    saving.current = true;
    setPending(true);
    setError(null);
    try {
      await onSave(
        mode
          ? setModePrompt(
              { ...settings, ...renameMode(settings, mode.id, name) },
              mode.id,
              prompt,
            )
          : addMode(settings, name, prompt),
      );
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setPending(false);
      saving.current = false;
    }
  }

  return (
    <DialogContent
      showCloseButton={!pending}
      onEscapeKeyDown={(event) => {
        // While recording, Escape only ends the recording.
        if (saving.current || recorder.recording) event.preventDefault();
      }}
      onInteractOutside={(event) => {
        // A stray click must not throw away a draft.
        if (saving.current || dirty) event.preventDefault();
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        target.opener.focus();
      }}
    >
      <form onSubmit={(event) => void save(event)} className="contents">
        <DialogHeader>
          <DialogTitle className="truncate pr-8">
            {mode ? modeName(mode) : t("New mode")}
          </DialogTitle>
          <DialogDescription>
            {t(
              standard
                ? "As spoken types your words without AI, so it has no instructions."
                : "Every mode treats what you say as text to rewrite, never answers it, and keeps your language.",
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-1 grid min-h-0 content-start gap-4 overflow-y-auto px-1 py-1">
          {builtIn ? null : (
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-name`}>{t("Name")}</Label>
              <Input
                id={`${id}-name`}
                value={name}
                disabled={pending}
                placeholder={t("Meeting notes")}
                autoFocus={mode === null}
                onChange={(event) => setName(event.currentTarget.value)}
              />
            </div>
          )}
          {standard ? null : (
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-prompt`}>{t("Instructions")}</Label>
              <Textarea
                id={`${id}-prompt`}
                rows={8}
                className="max-h-72 resize-y"
                value={prompt}
                disabled={pending}
                placeholder={t("Rewrite the text as short meeting notes.")}
                aria-invalid={error ? true : undefined}
                aria-describedby={`${id}-prompt-help`}
                onChange={(event) => setPrompt(event.currentTarget.value)}
              />
              <div className="flex min-h-7 items-center gap-3">
                <p
                  id={`${id}-prompt-help`}
                  className="min-w-0 flex-1 text-xs text-muted-foreground"
                >
                  {t(
                    prompt.trim() || !mode
                      ? "How your words are rewritten."
                      : "Instructions cannot be empty.",
                  )}
                </p>
                {builtIn && prompt !== defaultPrompt ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => setPrompt(defaultPrompt)}
                  >
                    {t("Reset to default")}
                  </Button>
                ) : null}
              </div>
            </div>
          )}
          {mode ? (
            <div className="rounded-lg ring-1 ring-border">
              <HotkeyRow
                field={`mode_shortcut:${mode.id}`}
                label="Mode shortcut"
                description={
                  settings.dictation_enabled
                    ? "Press to select this mode. Saved as soon as you record it."
                    : "Turn on Dictate with a shortcut to set it."
                }
                recordingHint="Press the new keys, with a main key such as M. Esc cancels."
                value={settings.mode_shortcuts[mode.id] ?? ""}
                resetTo=""
                stacked
                recorder={recorder}
                disabled={!settings.dictation_enabled}
              />
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              {t("You can set a shortcut after adding the mode.")}
            </p>
          )}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {backendText(error)}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          {standard ? (
            <Button type="button" onClick={onClose}>
              {t("Done")}
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={onClose}
              >
                {t("Cancel")}
              </Button>
              <Button type="submit" disabled={pending || blank}>
                {t(mode ? "Save" : "Add mode")}
              </Button>
            </>
          )}
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
