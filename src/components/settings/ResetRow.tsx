import { useRef } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { show, t, translate } from "@/i18n";
import { type Content, type Label, SettingRow } from "./settings-controls";

/** Puts a group of settings back to their defaults, after a question. */
export function ResetRow({
  label,
  description,
  atDefaults,
  question,
  consequence,
  onReset,
}: {
  label: Label;
  description: Label;
  atDefaults: boolean;
  question: Label;
  consequence: Content;
  onReset: () => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const done = useRef(false);
  return (
    <SettingRow label={label} description={description}>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            size="sm"
            variant="outline"
            disabled={atDefaults}
          >
            {t("Reset")}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            if (!done.current) return;
            done.current = false;
            // The button is off once everything is at its default.
            const row =
              triggerRef.current?.closest<HTMLElement>("[data-setting]");
            if (!row) return;
            event.preventDefault();
            row.tabIndex = -1;
            row.focus({ preventScroll: true });
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{translate(question)}</AlertDialogTitle>
            <AlertDialogDescription>
              {show(consequence)} {t("Your current values are not kept.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                done.current = true;
                onReset();
              }}
            >
              {t("Reset values")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingRow>
  );
}
