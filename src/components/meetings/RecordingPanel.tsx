import { CircleAlertIcon, InfoIcon, SquareIcon, XIcon } from "lucide-react";
import { LiveWaveform } from "@/components/audio/LiveWaveform";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { formatClock } from "@/lib/meeting-progress";
import type { ManualMeetingRecordingStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ActivityDot } from "./MeetingRow";
import type { RecordingNotice } from "./use-manual-recording";

/** The meeting being recorded right now. */
export function RecordingPanel({
  status,
  busy,
  onStop,
}: {
  status: ManualMeetingRecordingStatus;
  busy: boolean;
  onStop: () => void;
}) {
  return (
    <section
      aria-label="Meeting recording"
      className="mb-7 animate-row-in rounded-xl bg-card px-5 py-4 shadow-raised ring-1 ring-border"
    >
      <div className="flex items-center gap-2 text-sm">
        <ActivityDot />
        <span role="status" className="font-medium text-primary">
          {busy ? "Saving" : "Recording"}
        </span>
        <span className="min-w-0 truncate text-muted-foreground">
          Microphone and system audio
        </span>
        <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
          Stops by itself in {formatClock(status.remaining_ms)}
        </span>
      </div>
      <div className="mt-2 flex items-center gap-6">
        <p className="shrink-0 text-3xl font-semibold tracking-[-0.02em] tabular-nums">
          {formatClock(status.elapsed_ms)}
        </p>
        <LiveWaveform
          state={busy ? "idle" : "recording"}
          className="h-14 min-w-0 flex-1"
        />
        <Button type="button" disabled={busy} onClick={onStop}>
          {busy ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <SquareIcon
              data-icon="inline-start"
              className="size-3 fill-current"
            />
          )}
          Stop and save
        </Button>
      </div>
    </section>
  );
}

/** Why a recording did not start or ended by itself. */
export function RecordingNoticeBar({
  notice,
  onOpen,
  onDismiss,
}: {
  notice: RecordingNotice;
  onOpen: (id: string) => void;
  onDismiss: () => void;
}) {
  const { meetingId } = notice;
  const failed = notice.tone === "error";
  const Icon = failed ? CircleAlertIcon : InfoIcon;
  return (
    <div
      role="alert"
      className="mb-6 flex items-start gap-3 border-b pb-4 text-sm"
    >
      <Icon
        aria-hidden="true"
        className={cn(
          "mt-0.5 size-4 shrink-0",
          failed ? "text-destructive" : "text-muted-foreground",
        )}
      />
      <div className="min-w-0 flex-1 overflow-wrap-anywhere">
        <p className="font-medium">{notice.title}</p>
        <p className="text-muted-foreground">{notice.description}</p>
      </div>
      {meetingId ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            onDismiss();
            onOpen(meetingId);
          }}
        >
          Open meeting
        </Button>
      ) : null}
      <IconButton label="Dismiss" onClick={onDismiss}>
        <XIcon />
      </IconButton>
    </div>
  );
}
