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
import { t, useLanguage } from "@/i18n";
import { showInFileManagerLabel } from "@/lib/primary-modifier";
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
  "compact:min-h-8.5 compact:py-0.75",
  // Hairlines start at the text and step aside for a highlighted row.
  "before:absolute before:inset-x-3 before:top-0 before:left-10 before:h-px before:bg-border first:before:hidden hover:before:opacity-0 data-selected:before:opacity-0 [:hover+&]:before:opacity-0 [[data-selected]+&]:before:opacity-0",
);

// In compact, title and details share one line, and the details of rows that
// have ended form columns counted from the right.
export const ROW_TEXT =
  "min-w-0 flex-1 compact:flex compact:flex-wrap compact:items-center compact:gap-x-3";
export const ROW_TITLE = "compact:min-w-0 compact:flex-1";
export const ROW_DETAILS =
  "truncate text-xs text-muted-foreground tabular-nums compact:max-w-[70%]";
export const ROW_COLUMNS = "compact:flex compact:justify-end compact:gap-3";
export const ROW_TRUNCATE = "compact:min-w-0 compact:truncate";
/** A length or a count, the column before the time. */
export const ROW_AMOUNT = "compact:w-24 compact:shrink-0 compact:text-right";
/** The last column. In compact the actions take the place of the time. */
export const ROW_ACTIONS = "compact:w-10 compact:grid-cols-[100%]";

/** Gives way to the actions of a compact row. */
const YIELDS =
  "compact:transition-opacity compact:group-hover/row:opacity-0 compact:group-has-focus-visible/row:opacity-0 compact:group-has-aria-expanded/row:opacity-0";

/** Separates details in one line of text. Columns need none. */
export function Dot() {
  return <span className="compact:hidden"> · </span>;
}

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
  useLanguage();
  const { id, title, status } = meeting;
  const resumable = canResumeMeeting(status);
  // "Resume" and "Transcribe" are wider than the time they take the place of.
  const wide = resumable || status === "recorded";
  return (
    <Row
      meeting={meeting}
      icon={STATUS_ICON[status]}
      selected={selected}
      selecting={selecting}
      onOpen={actions.onOpen}
      onSelect={actions.onSelect}
    >
      <div className={ROW_TEXT}>
        <Title meeting={meeting} words={words} onOpen={actions.onOpen} />
        <p className={cn(ROW_DETAILS, ROW_COLUMNS)}>
          {resumable ? (
            <span className="compact:order-1">
              <span
                className={cn(
                  status === "failed" && "font-medium text-destructive",
                )}
              >
                {meetingStatusLabel(status)}
              </span>
              <Dot />
            </span>
          ) : null}
          <span
            className={cn(
              "compact:order-5 compact:w-10 compact:shrink-0 compact:text-right",
              YIELDS,
            )}
          >
            {meetingTime(meeting.created_at)}
          </span>
          <Dot />
          <span className={cn(ROW_AMOUNT, "compact:order-4", wide && YIELDS)}>
            {formatDuration(meeting.duration_ms)}
          </span>
          {/* Until it is transcribed, the saved model is only a default. */}
          {status === "recorded" ? (
            <span className="hidden compact:order-3 compact:inline">
              {meetingStatusLabel(status)}
            </span>
          ) : null}
          {/* It tells whether another model is worth a try. */}
          {resumable && meeting.model_id ? (
            <>
              <Dot />
              <span className={cn("compact:order-3", ROW_TRUNCATE)}>
                {modelLabel}
              </span>
            </>
          ) : null}
          {summary ? (
            <>
              <Dot />
              <span className={cn("compact:order-3", ROW_TRUNCATE)}>
                {summary}
              </span>
            </>
          ) : null}
          {meeting.capture_warning ? (
            <span className="text-warning compact:order-2">
              <Dot />
              {t("Partial audio")}
            </span>
          ) : null}
        </p>
        <Passage passage={passage} words={words} />
      </div>
      <div
        className={cn(
          "grid shrink-0 items-center justify-items-end *:col-start-1 *:row-start-1",
          ROW_ACTIONS,
          // The time is in the text here, so the actions lie over it.
          "compact:-ml-13",
        )}
      >
        {status === "recorded" ? (
          <span className="text-xs text-muted-foreground transition-opacity compact:hidden group-hover/row:opacity-0 group-has-focus-visible/row:opacity-0 group-has-aria-expanded/row:opacity-0">
            {meetingStatusLabel(status)}
          </span>
        ) : null}
        <div className="relative flex items-center gap-1 opacity-0 transition-opacity group-hover/row:opacity-100 group-has-focus-visible/row:opacity-100 group-has-aria-expanded/row:opacity-100">
          {resumable ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={t("Resume {title}", { title })}
              onClick={() => actions.onResume(id)}
            >
              {t("Resume")}
            </Button>
          ) : status === "recorded" ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={t("Transcribe {title}", { title })}
              onClick={() => actions.onTranscribe(meeting)}
            >
              {t("Transcribe")}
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
  useLanguage();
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
      <div className={ROW_TEXT}>
        <Title meeting={meeting} words={words} onOpen={actions.onOpen} />
        <p className={ROW_DETAILS}>
          {run.queued
            ? t("Waiting · starts when the meeting before it is done")
            : [canceling ? t("Canceling") : run.stage, run.part, run.time]
                .filter(Boolean)
                .join(" · ")}
        </p>
        {run.queued || onePiece ? null : (
          <div className="mt-1.5 flex items-center gap-3 compact:mt-1 compact:basis-full">
            <Progress
              value={run.percent}
              aria-label={t("{title} progress", { title: meeting.title })}
            />
            <span className="w-8 text-right text-xs text-muted-foreground tabular-nums">
              {run.percent}%
            </span>
          </div>
        )}
        <Passage passage={passage} words={words} />
        {live?.latestText && !passage ? (
          <p className="mt-1 truncate text-xs text-muted-foreground compact:mt-0.5 compact:basis-full">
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
          aria-label={t("Cancel {title}", { title: meeting.title })}
          onClick={() => actions.onCancel(meeting.id)}
        >
          {t("Cancel")}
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
          aria-label={t("Select {title}", { title: meeting.title })}
          // A larger target than the box itself.
          className={cn(
            "opacity-0 group-hover/row:opacity-100 group-has-focus-visible/row:opacity-100 after:absolute after:-inset-3 after:content-[''] compact:after:-inset-2",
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
    <p className="mt-0.5 truncate text-xs compact:mt-0 compact:basis-full">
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
      className={cn(
        "block max-w-full truncate text-left text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-3 focus-visible:after:ring-focus",
        ROW_TITLE,
      )}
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
          label={t("More actions for {title}", { title: meeting.title })}
          tooltip={t("More actions")}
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
                {t("Resume")}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={() => actions.onTranscribe(meeting)}>
              <AudioLinesIcon />
              {t(status === "recorded" ? "Transcribe…" : "Start over…")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <MeetingReportItems id={id} canReport={status === "completed"} />
        <DropdownMenuItem onSelect={() => actions.onRename(meeting)}>
          <PencilIcon />
          {t("Rename…")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.onOpenFolder(id)}>
          <FolderOpenIcon />
          {t(showInFileManagerLabel())}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.onSetHidden([id], !hidden)}>
          {hidden ? <EyeIcon /> : <EyeOffIcon />}
          {t(hidden ? "Restore to list" : "Hide from list")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => actions.onTrash([meeting])}
        >
          <Trash2Icon />
          {t("Move to Trash…")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
