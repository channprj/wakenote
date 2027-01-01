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
} from "@/components/ui/alert-dialog";
import { t } from "@/i18n";
import type { RecentTranscript } from "@/lib/types";

/** Asks before moving `targets` to the Trash; null keeps it closed. */
export function TrashDialog({
  targets,
  onClose,
  onConfirm,
}: {
  targets: readonly RecentTranscript[] | null;
  onClose: () => void;
  onConfirm: (targets: readonly RecentTranscript[]) => void;
}) {
  // The closing animation still shows the count.
  const shown = useRef<readonly RecentTranscript[]>([]);
  if (targets) shown.current = targets;
  const count = shown.current.length;
  return (
    <AlertDialog
      open={targets !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t(
              count === 1
                ? "Move {count} transcript to Trash?"
                : "Move {count} transcripts to Trash?",
              { count },
            )}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t(
              count === 1
                ? "This moves the recording, the transcript, and everything else WakeNote saved for this transcript. You can put it back until you empty the macOS Trash."
                : "This moves the recording, the transcript, and everything else WakeNote saved for each transcript. You can put them back until you empty the macOS Trash.",
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => onConfirm(shown.current)}
          >
            {t("Move to Trash")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
