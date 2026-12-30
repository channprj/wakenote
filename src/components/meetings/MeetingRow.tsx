import {
  AudioLinesIcon,
  CircleAlertIcon,
  CircleSlashIcon,
  ClockIcon,
  EllipsisIcon,
  EyeIcon,
  EyeOffIcon,
  FolderOpenIcon,
  PencilIcon,
  RotateCcwIcon,
  ScrollTextIcon,
  Trash2Icon,
} from "lucide-react";
import { memo, type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import { Progress } from "@/components/ui/progress";
import { meetingTime } from "@/lib/meeting-days";
import {
  canResumeMeeting,
  canStartMeetingTranscription,
  formatDuration,
  meetingRunState,
  meetingStatusLabel,
} from "@/lib/meeting-progress";
import type { MeetingStatus, MeetingSummary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { MeetingReportItems } from "./MeetingReportMenu";
import { MatchPreview } from "./MatchPreview";
import type { LiveMeeting } from "./use-meetings";

/** A row of a page's list: a 16 px icon, then the text. */
export const LIST_ROW = cn(
  "group/row relative -mx-3 flex min-h-14 items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-accent has-aria-expanded:bg-accent data-selected:bg-primary/10 data-selected:hover:bg-primary/14",
  // Hairlines start at the text and step aside for a highlighted row.
  "before:absolute before:inset-x-3 before:top-0 before:left-10 before:h-px before:bg-border first:before:hidden hover:before:opacity-0 data-selected:before:opacity-0 [:hover+&]:before:opacity-0 [[data-selected]+&]:before:opacity-0",
);

/** What a row can ask for. Every callback keeps its identity between renders. */
export interface MeetingActions {
  /** `words` are what the search found in the meeting. */
  onOpen: (id: string, words?: string) => void;
  onTranscribe: (meeting: MeetingSummary) => void;
  onResume: (id: string) => void;
  onCancel: (id: string) => void;
  onOpenFolder: (id: string) => void;
  onSetHidden: (ids: string[], hidden: boolean) => void;
  onRename: (meeting: MeetingSummary) => void;
  onTrash: (meetings: MeetingSummary[]) => void;
  onSelect: (id: string, extend: boolean) => void;
}

interface MeetingRowProps extends MeetingActions {
  meeting: MeetingSummary;
  modelLabel: string;
  /** How the summary of the meeting stands, if it has one. */
  summary: string | null;
  /** The list shows hidden meetings. */
  hidden: boolean;
  selected: boolean;
  /** Something is selected, so every checkbox stays visible. */
  selecting: boolean;
  /** What was said around the first match of the search. */
  passage?: string;
  /** The searched words that `passage` has. */
  words?: string;
}

const STATUS_ICON: Partial<Record<MeetingStatus, ReactNode>> = {
  recorded: <AudioLinesIcon />,
  completed: <ScrollTextIcon />,
  failed: <CircleAlertIcon className="text-destructive" />,
  canceled: <CircleSlashIcon />,
};

export const MeetingRow = memo(function MeetingRow({
  meeting,
  modelLabel,
  summary,
  hidden,
  selected,
  selecting,
  passage,
  words,
  ...actions
}: MeetingRowProps) {
  const { id, title, status } = meeting;
  const resumable = canResumeMeeting(status);
  return (
    <Row
      meeting={meeting}
      icon={STATUS_ICON[status]}
      selected={selected}
      selecting={selecting}
      onOpen={actions.onOpen}
      onSelect={actions.onSelect}
    >
      <div className="min-w-0 flex-1">
        <Title meeting={meeting} words={words} onOpen={actions.onOpen} />
        <p className="truncate text-xs text-muted-foreground tabular-nums">
          {resumable ? (
            <>
              <span
                className={cn(
                  status === "failed" && "font-medium text-destructive",
                )}
              >
                {meetingStatusLabel(status)}
              </span>
              {" · "}
            </>
          ) : null}
          {[
            meetingTime(meeting.created_at),
            formatDuration(meeting.duration_ms),
            // It tells whether another model is worth a try.
            resumable ? modelLabel : null,
            summary,
          ]
            .filter(Boolean)
            .join(" · ")}
          {meeting.capture_warning ? (
            <span className="text-warning"> · Partial audio</span>
          ) : null}
        </p>
        <Passage passage={passage} words={words} />
      </div>
      <div className="grid shrink-0 items-center justify-items-end *:col-start-1 *:row-start-1">
        {status === "recorded" ? (
          <span className="text-xs text-muted-foreground transition-opacity group-hover/row:opacity-0 group-has-focus-visible/row:opacity-0 group-has-aria-expanded/row:opacity-0">
            {meetingStatusLabel(status)}
          </span>
        ) : null}
        <div className="relative flex items-center gap-1 opacity-0 transition-opacity group-hover/row:opacity-100 group-has-focus-visible/row:opacity-100 group-has-aria-expanded/row:opacity-100">
          {resumable ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={`Resume ${title}`}
              onClick={() => actions.onResume(id)}
            >
              Resume
            </Button>
          ) : status === "recorded" ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={`Transcribe ${title}`}
              onClick={() => actions.onTranscribe(meeting)}
            >
              Transcribe
            </Button>
          ) : null}
          <MeetingMenu meeting={meeting} hidden={hidden} {...actions} />
        </div>
      </div>
    </Row>
  );
});

export const ActiveMeetingRow = memo(function ActiveMeetingRow({
  meeting,
  live,
  canceling,
  hidden,
  selected,
  selecting,
  passage,
  words,
  ...actions
}: Omit<MeetingRowProps, "modelLabel" | "summary"> & {
  live: LiveMeeting | undefined;
  /** Cancel was asked for; the part being transcribed still has to finish. */
  canceling: boolean;
}) {
  const run = meetingRunState(meeting, live?.progress, useNow());
  // It would stay at 0% until everything is done.
  const onePiece =
    (live?.progress?.payload ?? meeting.progress).segments_total === 1;
  return (
    <Row
      meeting={meeting}
      icon={run.queued ? <ClockIcon /> : <ActivityDot />}
      selected={selected}
      selecting={selecting}
      onOpen={actions.onOpen}
      onSelect={actions.onSelect}
    >
      <div className="min-w-0 flex-1">
        <Title meeting={meeting} words={words} onOpen={actions.onOpen} />
        <p className="truncate text-xs text-muted-foreground tabular-nums">
          {run.queued
            ? "Waiting · starts when the meeting before it is done"
            : [canceling ? "Canceling" : run.stage, run.part, run.time]
                .filter(Boolean)
                .join(" · ")}
        </p>
        {run.queued || onePiece ? null : (
          <div className="mt-1.5 flex items-center gap-3">
            <Progress
              value={run.percent}
              aria-label={`${meeting.title} progress`}
            />
            <span className="w-8 text-right text-xs text-muted-foreground tabular-nums">
              {run.percent}%
            </span>
          </div>
        )}
        <Passage passage={passage} words={words} />
        {live?.latestText && !passage ? (
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {live.latestText}
          </p>
        ) : null}
      </div>
      <div className="relative flex shrink-0 items-center gap-1">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={canceling}
          aria-label={`Cancel ${meeting.title}`}
          onClick={() => actions.onCancel(meeting.id)}
        >
          Cancel
        </Button>
        <MeetingMenu meeting={meeting} hidden={hidden} {...actions} />
      </div>
    </Row>
  );
});

/** The current time, once a second. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export function ActivityDot() {
  return (
    <span
      aria-hidden="true"
      className="size-2 animate-pulse-dot place-self-center rounded-full bg-primary"
    />
  );
}

function Row({
  meeting,
  icon,
  selected,
  selecting,
  onSelect,
  children,
}: Pick<
  MeetingRowProps,
  "meeting" | "selected" | "selecting" | "onOpen" | "onSelect"
> & { icon: ReactNode; children: ReactNode }) {
  return (
    <li data-selected={selected || undefined} className={LIST_ROW}>
      <span className="relative z-1 grid size-4 shrink-0 place-items-center *:col-start-1 *:row-start-1">
        <span
          aria-hidden="true"
          className={cn(
            "grid size-4 place-items-center text-muted-foreground transition-opacity group-hover/row:opacity-0 group-has-focus-visible/row:opacity-0 [&_svg]:size-4",
            selecting && "opacity-0",
          )}
        >
          {icon}
        </span>
        <Checkbox
          checked={selected}
          aria-label={`Select ${meeting.title}`}
          // A larger target than the box itself.
          className={cn(
            "opacity-0 group-hover/row:opacity-100 group-has-focus-visible/row:opacity-100 after:absolute after:-inset-3 after:content-['']",
            selecting && "opacity-100",
          )}
          onClick={(event) => onSelect(meeting.id, event.shiftKey)}
        />
      </span>
      {children}
    </li>
  );
}

/** The words that the search found, when they were said in the meeting. */
function Passage({
  passage,
  words,
}: Pick<MeetingRowProps, "passage" | "words">) {
  if (!passage || !words) return null;
  return (
    <p className="mt-0.5 truncate text-xs">
      <MatchPreview text={passage} words={words} />
    </p>
  );
}

/** Opens the meeting. The whole row is its target. */
function Title({
  meeting,
  words,
  onOpen,
}: Pick<MeetingRowProps, "meeting" | "words" | "onOpen">) {
  return (
    <button
      type="button"
      title={meeting.title}
      data-meeting-open={meeting.id}
      onClick={() => onOpen(meeting.id, words)}
      className="block max-w-full truncate text-left text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-3 focus-visible:after:ring-focus"
    >
      {meeting.title}
    </button>
  );
}

function MeetingMenu({
  meeting,
  hidden,
  ...actions
}: MeetingActions & { meeting: MeetingSummary; hidden: boolean }) {
  const { id, status } = meeting;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          label={`More actions for ${meeting.title}`}
          tooltip="More actions"
        >
          <EllipsisIcon />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-44">
        {canStartMeetingTranscription(status) ? (
          <>
            {canResumeMeeting(status) ? (
              <DropdownMenuItem onSelect={() => actions.onResume(id)}>
                <RotateCcwIcon />
                Resume
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={() => actions.onTranscribe(meeting)}>
              <AudioLinesIcon />
              {status === "recorded" ? "Transcribe…" : "Start over…"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <MeetingReportItems id={id} canReport={status === "completed"} />
        <DropdownMenuItem onSelect={() => actions.onRename(meeting)}>
          <PencilIcon />
          Rename…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.onOpenFolder(id)}>
          <FolderOpenIcon />
          Show in Finder
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.onSetHidden([id], !hidden)}>
          {hidden ? <EyeIcon /> : <EyeOffIcon />}
          {hidden ? "Restore to list" : "Hide from list"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => actions.onTrash([meeting])}
        >
          <Trash2Icon />
          Move to Trash…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
