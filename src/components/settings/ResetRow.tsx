import { type ReactNode, useRef } from "react";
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
import { SettingRow } from "./settings-controls";

/** Puts a group of settings back to their defaults, after a question. */
export function ResetRow({
  label,
  description,
  atDefaults,
  question,
  consequence,
  onReset,
}: {
  label: string;
  description: string;
  atDefaults: boolean;
  question: string;
  consequence: ReactNode;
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
            Reset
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
            <AlertDialogTitle>{question}</AlertDialogTitle>
            <AlertDialogDescription>
              {consequence} Your current values are not kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                done.current = true;
                onReset();
              }}
            >
              Reset values
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingRow>
  );
}
