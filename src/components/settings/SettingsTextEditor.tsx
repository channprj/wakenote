import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { isComposingKey } from "@/lib/composition";
import { cn } from "@/lib/utils";

/** Text that is saved on purpose. Save appears once the draft differs. */
export function SettingsTextEditor({
  label,
  description,
  value,
  defaultValue,
  multiline = true,
  rows = 8,
  allowEmpty = false,
  onSave,
}: {
  label: string;
  description?: string;
  value: string;
  defaultValue?: string;
  multiline?: boolean;
  rows?: number;
  allowEmpty?: boolean;
  onSave: (value: string) => void | Promise<void>;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  const [baseline, setBaseline] = useState(value);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savingRef = useRef(false);
  const dirty = draft !== baseline;
  const resettable = defaultValue !== undefined && draft !== defaultValue;

  // Only a change from the persisted source may synchronize a clean editor.
  // Draft keystrokes and incoming snapshots must never overwrite one another.
  useEffect(() => {
    if (!dirty && !savingRef.current) {
      setDraft(value);
      setBaseline(value);
    }
  }, [value]);

  async function save() {
    if (savingRef.current || !dirty || (!allowEmpty && !draft.trim())) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await onSave(draft);
      setBaseline(draft);
      setSaved(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const inputProps = {
    id,
    value: draft,
    disabled: saving,
    "aria-invalid": Boolean(error),
    "aria-describedby": description ? `${id}-description` : undefined,
    onChange: (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => {
      setDraft(event.currentTarget.value);
      setError(null);
      setSaved(false);
    },
  };

  return (
    <div className="flex min-w-0 flex-col gap-2.5 px-4 py-3">
      <div>
        <Label htmlFor={id}>{label}</Label>
        {description ? (
          <p
            id={`${id}-description`}
            className="mt-0.5 text-xs text-muted-foreground prose-text"
          >
            {description}
          </p>
        ) : null}
      </div>
      {multiline ? (
        <Textarea {...inputProps} rows={rows} className="max-h-96 resize-y" />
      ) : (
        <Input
          {...inputProps}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !isComposingKey(event.nativeEvent)) {
              void save();
            }
          }}
        />
      )}
      {dirty && value !== baseline ? (
        <p className="text-xs text-muted-foreground">
          The saved value changed elsewhere. Your draft is preserved.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div
        className={cn(
          "flex flex-wrap items-center gap-2",
          !dirty && !saved && !resettable && "sr-only",
        )}
      >
        {dirty ? (
          <>
            <Button
              size="sm"
              disabled={saving || (!allowEmpty && !draft.trim())}
              aria-label={`Save ${label}`}
              onClick={() => void save()}
            >
              {saving ? <Spinner data-icon="inline-start" /> : null}
              {saving ? "Saving…" : "Save"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              aria-label={`Cancel ${label} changes`}
              onClick={() => {
                setDraft(value);
                setBaseline(value);
                setError(null);
                setSaved(false);
              }}
            >
              Cancel
            </Button>
          </>
        ) : null}
        {resettable ? (
          <Button
            size="sm"
            variant="ghost"
            className={cn(!dirty && "-ml-2.5")}
            disabled={saving}
            aria-label={`Reset ${label} to default`}
            onClick={() => {
              setDraft(defaultValue);
              setError(null);
              setSaved(false);
            }}
          >
            Reset to default
          </Button>
        ) : null}
        <p role="status" className="text-xs text-muted-foreground">
          {dirty ? "Unsaved changes" : saved ? "Saved" : ""}
        </p>
      </div>
    </div>
  );
}
