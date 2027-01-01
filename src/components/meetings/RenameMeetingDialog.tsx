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
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/hooks/use-app-snapshot";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { isComposingKey } from "@/lib/composition";
import type { MeetingSummary } from "@/lib/types";

type Renamed = Pick<MeetingSummary, "id" | "title">;

interface RenameMeetingDialogProps {
  onRename: (id: string, title: string) => Promise<void>;
  onClose: () => void;
}

/** Asks for the new name of `meeting`; null keeps it closed. */
export function RenameMeetingDialog({
  meeting,
  onCloseAutoFocus,
  ...props
}: RenameMeetingDialogProps & {
  meeting: Renamed | null;
  onCloseAutoFocus: (event: Event) => void;
}) {
  // The closing animation still shows the name.
  const shown = useRef(meeting);
  if (meeting) shown.current = meeting;
  return (
    <Dialog
      open={meeting !== null}
      onOpenChange={(open) => !open && props.onClose()}
    >
      {shown.current ? (
        <DialogContent
          className="sm:max-w-sm"
          showCloseButton={false}
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <RenameFields meeting={shown.current} {...props} />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function RenameFields({
  meeting,
  onRename,
  onClose,
}: RenameMeetingDialogProps & { meeting: Renamed }) {
  const id = useId();
  const [name, setName] = useState(meeting.title);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const title = name.trim();
    if (!title || title === meeting.title) {
      onClose();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onRename(meeting.id, title);
      onClose();
    } catch (cause) {
      setError(errorMessage(cause));
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(event) => void save(event)} className="contents">
      <DialogHeader>
        <DialogTitle>{t("Rename meeting")}</DialogTitle>
        <DialogDescription>
          {t("Only the name in WakeNote changes. The files keep theirs.")}
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-1.5">
        <Label htmlFor={id}>{t("Name")}</Label>
        <Input
          id={id}
          value={name}
          placeholder={meeting.title}
          maxLength={200}
          readOnly={saving}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            // This Enter ends a Korean or Japanese composition.
            if (event.key === "Enter" && isComposingKey(event.nativeEvent)) {
              event.preventDefault();
            }
          }}
          onChange={(event) => setName(event.currentTarget.value)}
        />
        {error ? (
          <p
            id={`${id}-error`}
            role="alert"
            className="text-xs text-destructive"
          >
            {backendText(error)}
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t("Cancel")}
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? <Spinner data-icon="inline-start" /> : null}
          {t("Rename")}
        </Button>
      </DialogFooter>
    </form>
  );
}
