import { useRef, useState } from "react";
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
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/hooks/use-app-snapshot";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { meetingTrashBlocker } from "@/lib/meeting-trash";
import type { MeetingSummary, TrashMeetingsResult } from "@/lib/types";

export type TrashedMeeting = Pick<MeetingSummary, "id" | "title" | "status">;

interface TrashMeetingsDialogProps {
  onTrash: (ids: string[]) => Promise<TrashMeetingsResult>;
  onClose: () => void;
}

/** Asks before moving `meetings` to the Trash; null keeps it closed. */
export function TrashMeetingsDialog({
  meetings,
  onCloseAutoFocus,
  ...props
}: TrashMeetingsDialogProps & {
  meetings: readonly TrashedMeeting[] | null;
  onCloseAutoFocus: (event: Event) => void;
}) {
  // The closing animation still shows what was asked.
  const shown = useRef<readonly TrashedMeeting[]>([]);
  if (meetings) shown.current = meetings;
  const busy = useRef(false);
  return (
    <AlertDialog
      open={meetings !== null}
      onOpenChange={(open) => {
        if (!open && !busy.current) props.onClose();
      }}
    >
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <TrashQuestion meetings={shown.current} busyRef={busy} {...props} />
      </AlertDialogContent>
    </AlertDialog>
  );
}

function TrashQuestion({
  meetings,
  busyRef,
  onTrash,
  onClose,
}: TrashMeetingsDialogProps & {
  meetings: readonly TrashedMeeting[];
  busyRef: React.RefObject<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  /** Why the last try left meetings where they were, by id. */
  const [failures, setFailures] = useState<ReadonlyMap<string, string>>();
  const reasonFor = ({ id, status }: TrashedMeeting) => {
    if (!failures) return meetingTrashBlocker(status);
    const error = failures.get(id);
    return error && backendText(error);
  };
  const staying = meetings.filter(reasonFor);
  // After a failure, only what is left is tried again.
  const moving = failures
    ? staying
    : meetings.filter((meeting) => !reasonFor(meeting));

  const move = async () => {
    const ids = moving.map(({ id }) => id);
    busyRef.current = true;
    setBusy(true);
    const failed = await onTrash(ids).then(
      (result) => result.failures.map(({ id, error }) => [id, error] as const),
      (cause: unknown) => ids.map((id) => [id, errorMessage(cause)] as const),
    );
    busyRef.current = false;
    setBusy(false);
    if (failed.length > 0) setFailures(new Map(failed));
    else onClose();
  };

  const only = meetings.length === 1 ? meetings[0] : null;
  const question = () => {
    if (failures) {
      return only
        ? t("Could not move “{title}” to Trash", { title: only.title })
        : t("Could not move {count} of {total} meetings to Trash", {
            count: staying.length,
            total: meetings.length,
          });
    }
    if (moving.length === 0) {
      return only
        ? t("Cannot move “{title}” to Trash yet", { title: only.title })
        : t("Cannot move these meetings to Trash yet");
    }
    return only
      ? t("Move “{title}” to Trash?", { title: only.title })
      : t(
          moving.length === 1
            ? "Move {count} meeting to Trash?"
            : "Move {count} meetings to Trash?",
          { count: moving.length },
        );
  };
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle className="max-w-full overflow-wrap-anywhere">
          {question()}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {meetings.length === 1 && staying.length === 1
            ? reasonFor(staying[0])
            : t(
                failures || moving.length === 0
                  ? "They are still in the list."
                  : moving.length === 1
                    ? "This moves the recording, the transcript, and everything else WakeNote saved for this meeting. You can put it back until you empty the macOS Trash."
                    : "This moves the recording, the transcript, and everything else WakeNote saved for each meeting. You can put them back until you empty the macOS Trash.",
              )}
        </AlertDialogDescription>
      </AlertDialogHeader>
      {meetings.length > 1 && staying.length > 0 ? (
        <section
          aria-label={t("Meetings that stay")}
          role={failures ? "alert" : undefined}
          className="min-w-0 border-t pt-3 text-sm"
        >
          {failures || moving.length === 0 ? null : (
            <p className="mb-1.5 text-muted-foreground">
              {t(
                staying.length === 1
                  ? "This one stays in the list:"
                  : "These stay in the list:",
              )}
            </p>
          )}
          <ul className="flex max-h-40 flex-col gap-2 overflow-y-auto">
            {staying.map((meeting) => (
              <li key={meeting.id}>
                <p className="truncate font-medium">{meeting.title}</p>
                <p className="text-xs overflow-wrap-anywhere text-muted-foreground">
                  {reasonFor(meeting)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <AlertDialogFooter>
        <AlertDialogCancel
          // The button that had the focus was disabled while it worked.
          key={failures ? "close" : "cancel"}
          autoFocus={failures !== undefined}
          disabled={busy}
        >
          {t(failures || moving.length === 0 ? "Close" : "Cancel")}
        </AlertDialogCancel>
        {moving.length > 0 ? (
          <AlertDialogAction
            variant="destructive"
            disabled={busy}
            onClick={(event) => {
              // It stays open to show the progress and what went wrong.
              event.preventDefault();
              void move();
            }}
          >
            {busy ? <Spinner data-icon="inline-start" /> : null}
            {t(failures ? "Try again" : "Move to Trash")}
          </AlertDialogAction>
        ) : null}
      </AlertDialogFooter>
    </>
  );
}
