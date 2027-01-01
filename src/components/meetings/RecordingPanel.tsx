import { CircleAlertIcon, InfoIcon, SquareIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { LiveWaveform } from "@/components/audio/LiveWaveform";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { formatClock } from "@/lib/meeting-progress";
import type { ManualMeetingRecordingStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ActivityDot } from "./MeetingRow";
import type { RecordingNotice } from "./use-manual-recording";

/** The meeting being recorded right now. */
export function RecordingPanel({
  status,
  busy,
  entering,
  onStop,
}: {
  status: ManualMeetingRecordingStatus;
  busy: boolean;
  /** The recording has just begun, on a list that was already on screen. */
  entering: boolean;
  onStop: () => void;
}) {
  // Decided once: the panel does not open again while it is on screen.
  const [opening] = useState(entering);
  return (
    <div
      data-open
      data-entering={opening ? "" : undefined}
      className="disclosure -mx-4 -mt-1 data-entering:starting:grid-rows-[0fr]"
    >
      <div className="min-h-0 overflow-hidden">
        {/* The room around the card is for its ring and shadow. */}
        <div className="px-4 pt-1 pb-7">
          <section
            aria-label={t("Meeting recording")}
            className={cn(
              "rounded-xl bg-card px-5 py-4 shadow-raised ring-1 ring-border",
              opening && "animate-row-in",
            )}
          >
            <div className="flex items-center gap-2 text-sm">
              <ActivityDot />
              <span role="status" className="font-medium text-primary">
                {t(busy ? "Saving" : "Recording|now")}
              </span>
              <span className="min-w-0 truncate text-muted-foreground">
                {t("Microphone and system audio")}
              </span>
              <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                {t("Stops by itself in {time}", {
                  time: formatClock(status.remaining_ms),
                })}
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
                {t("Stop and save")}
              </Button>
            </div>
          </section>
        </div>
      </div>
    </div>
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
        <p className="font-medium">{t(notice.title)}</p>
        <p className="text-muted-foreground">
          {backendText(notice.description)}
        </p>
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
          {t("Open meeting")}
        </Button>
      ) : null}
      <IconButton label={t("Dismiss")} onClick={onDismiss}>
        <XIcon />
      </IconButton>
    </div>
  );
}
