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
            Move {count} transcript{count === 1 ? "" : "s"} to Trash?
          </AlertDialogTitle>
          <AlertDialogDescription>
            This moves the recording, the transcript, and everything else
            WakeNote saved for{" "}
            {count === 1 ? "this transcript" : "each transcript"}. You can put{" "}
            {count === 1 ? "it" : "them"} back until you empty the macOS Trash.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => onConfirm(shown.current)}
          >
            Move to Trash
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
