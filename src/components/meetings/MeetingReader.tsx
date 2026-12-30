import {
  AudioLinesIcon,
  ChevronLeftIcon,
  CircleAlertIcon,
  CircleSlashIcon,
  EllipsisIcon,
  EyeIcon,
  EyeOffIcon,
  FolderOpenIcon,
  LocateFixedIcon,
  MicOffIcon,
  SearchIcon,
} from "lucide-react";
import {
  type ReactNode,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AudioPlayer } from "@/components/audio/AudioPlayer";
import { useEscape } from "@/components/reports/use-escape";
import { Page } from "@/components/shell/Page";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Progress } from "@/components/ui/progress";
import { dayLabel } from "@/lib/day-label";
import { meetingTime } from "@/lib/meeting-days";
import {
  canResumeMeeting,
  formatDuration,
  isMeetingActive,
  meetingPhaseLabel,
  meetingRunState,
} from "@/lib/meeting-progress";
import {
  findInTranscript,
  lineIndexAt,
  meetingTranscriptBlocks,
} from "@/lib/meeting-transcript";
import {
  formatModelLabel,
  modelSupportsMultipleLanguageHints,
} from "@/lib/models";
import { localDateKey } from "@/lib/transcription-costs";
import { TRANSCRIPTION_LANGUAGE_OPTIONS } from "@/lib/transcription-languages";
import type {
  MeetingDetail,
  MeetingRecord,
  ModelDescriptor,
  TranscriptionLanguage,
} from "@/lib/types";
import { FindBar } from "./FindBar";
import { useNow } from "./MeetingRow";
import { TranscriptDocument } from "./TranscriptDocument";
import { useFollowPlayback } from "./use-follow-playback";
import type { LiveMeeting } from "./use-meetings";

export interface MeetingReaderProps {
  detail: MeetingDetail;
  live: LiveMeeting | undefined;
  canceling: boolean;
  /** The meeting is hidden from the normal list. */
  hidden: boolean;
  models: ModelDescriptor[];
  onBack: () => void;
  onTranscribe: () => void;
  onResume: () => void;
  onCancel: () => void;
  onOpenFolder: () => void;
  onSetHidden: (hidden: boolean) => void;
}

/** One meeting: its transcript, with the recording playing underneath. */
export function MeetingReader({
  detail,
  live,
  canceling,
  hidden,
  models,
  onBack,
  onTranscribe,
  onResume,
  onCancel,
  onOpenFolder,
  onSetHidden,
}: MeetingReaderProps) {
  const { record, transcript } = detail;
  const active = isMeetingActive(record.status);
  const blocks = useMemo(
    () => meetingTranscriptBlocks({ record, transcript }),
    [record, transcript],
  );
  const lines = useMemo(() => blocks.flatMap((block) => block.lines), [blocks]);
  const speakers = blocks.some((block) => block.speaker);

  const body = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  useSteadyScroll(body, head);
  useEffect(() => head.current?.focus({ preventScroll: true }), []);

  const [paused, setPaused] = useState(true);
  const [seek, setSeek] = useState<{ seconds: number; key: number } | null>(
    null,
  );
  const [playingLine, setPlayingLine] = useState(-1);
  const { following, setFollowing, reveal } = useFollowPlayback({
    body,
    line: playingLine,
    playing: !paused,
  });
  const playFrom = (ms: number) => {
    setSeek((last) => ({ seconds: ms / 1000, key: (last?.key ?? 0) + 1 }));
    setFollowing(true);
    setPaused(false);
  };

  const find = useFind(lines, (step) => {
    // Reading a match and following the playback cannot both hold the page.
    if (step) setFollowing(false);
    reveal("[data-current-match]");
  });
  useEscape(true, find.open ? find.close : onBack);

  return (
    <Page
      slot="meeting"
      width="narrow"
      bodyRef={body}
      leading={
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="-ml-2"
          onClick={onBack}
        >
          <ChevronLeftIcon data-icon="inline-start" />
          Meetings
        </Button>
      }
      // The page opens with the whole title, so the bar names the meeting only
      // once that has scrolled away.
      title={
        <span className="block truncate opacity-0 transition-opacity duration-180 group-data-[scrolled=true]/page:opacity-100">
          {record.title}
        </span>
      }
      actions={
        find.open ? (
          <FindBar
            inputRef={find.inputRef}
            query={find.query}
            total={find.matches.length}
            position={find.position}
            onQueryChange={find.setQuery}
            onMove={find.move}
            onClose={find.close}
          />
        ) : (
          <>
            {lines.length > 0 ? (
              <CopyButton
                size="default"
                text={transcript.trim()}
                label="Copy transcript"
              />
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton label="More actions" size="icon">
                  <EllipsisIcon />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-auto min-w-52"
                onCloseAutoFocus={(event) => {
                  // Find takes the focus instead of the menu button.
                  if (find.isOpen()) event.preventDefault();
                }}
              >
                {lines.length > 0 ? (
                  <DropdownMenuItem onSelect={find.show}>
                    <SearchIcon />
                    Find in transcript
                    <DropdownMenuShortcut>⌘F</DropdownMenuShortcut>
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem onSelect={onOpenFolder}>
                  <FolderOpenIcon />
                  Show in Finder
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onSetHidden(!hidden)}>
                  {hidden ? <EyeIcon /> : <EyeOffIcon />}
                  {hidden ? "Restore to list" : "Hide from list"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )
      }
      floating={
        <div className="relative mx-auto max-w-[720px]">
          {!following && !paused && playingLine >= 0 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="absolute bottom-full left-1/2 mb-2 -translate-x-1/2 animate-rise-in rounded-full bg-popover shadow-pop"
              onClick={() => setFollowing(true)}
            >
              <LocateFixedIcon data-icon="inline-start" />
              Back to now
            </Button>
          ) : null}
          <AudioPlayer
            path={detail.audio_path}
            label="Meeting recording"
            title="Recording"
            detail={record.source_filename}
            paused={paused}
            seek={seek}
            onPausedChange={setPaused}
            // A moment early, so a seek to a line never lands on the one before.
            onTimeChange={(seconds) =>
              setPlayingLine(lineIndexAt(lines, seconds * 1000 + 50))
            }
          />
        </div>
      }
    >
      <div ref={head} tabIndex={-1} className="pt-4 pb-3 outline-none">
        {/* Screen readers get the title from the heading in the bar. */}
        <p
          aria-hidden="true"
          className="mb-1.5 max-w-[68ch] text-2xl font-semibold tracking-[-0.014em] text-balance prose-text"
        >
          {record.title}
        </p>
        <p className="text-sm text-muted-foreground tabular-nums">
          {meetingFacts(record, models)}
        </p>
        <div className="mt-4 divide-y border-y empty:hidden">
          {record.capture_warning ? (
            <Notice
              icon={<MicOffIcon className="text-warning" />}
              title="Partial audio"
              description={record.capture_warning}
            />
          ) : null}
          {active ? (
            <RunProgress
              record={record}
              live={live}
              canceling={canceling}
              onCancel={onCancel}
            />
          ) : canResumeMeeting(record.status) ? (
            <Notice
              alert={record.status === "failed"}
              icon={
                record.status === "failed" ? (
                  <CircleAlertIcon className="text-destructive" />
                ) : (
                  <CircleSlashIcon className="text-muted-foreground" />
                )
              }
              title={
                record.status === "failed"
                  ? failureTitle(record)
                  : "You canceled this transcription"
              }
              description={
                <>
                  {record.status === "failed" && record.error ? (
                    <p>{record.error}</p>
                  ) : null}
                  <p>{resumeHint(record)}</p>
                </>
              }
              actions={
                <>
                  <Button type="button" size="sm" onClick={onResume}>
                    Resume
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={onTranscribe}
                  >
                    Start over
                  </Button>
                </>
              }
            />
          ) : null}
        </div>
        {speakers ? (
          <p className="mt-4 text-xs text-muted-foreground">
            Speaker letters start over after each divider, so the same letter
            further down can be someone else.
          </p>
        ) : null}
      </div>

      {blocks.length > 0 ? (
        <TranscriptDocument
          blocks={blocks}
          matches={find.matches}
          currentMatch={find.current}
          playingLine={playingLine}
          live={active}
          onPlayFrom={playFrom}
        />
      ) : record.status === "recorded" ? (
        <EmptyState
          icon={AudioLinesIcon}
          title="Not transcribed yet"
          description="The recording is saved. Choose a model and language to turn it into text."
          action={
            <Button type="button" onClick={onTranscribe}>
              Transcribe
            </Button>
          }
        />
      ) : record.status === "completed" ? (
        <EmptyState
          icon={MicOffIcon}
          title="No speech found"
          description="The transcription finished without finding any words in this recording."
        />
      ) : active ? (
        <p className="py-6 text-sm text-muted-foreground">
          The transcript appears here, part by part.
        </p>
      ) : null}
    </Page>
  );
}

/**
 * The status above the transcript comes and goes. Without this the text would
 * move under the reader's eyes when it does.
 */
function useSteadyScroll(
  body: React.RefObject<HTMLElement | null>,
  head: React.RefObject<HTMLElement | null>,
) {
  const height = useRef<number | null>(null);
  useLayoutEffect(() => {
    const next = head.current?.offsetHeight ?? 0;
    const last = height.current;
    height.current = next;
    if (last !== null && body.current && body.current.scrollTop > last) {
      body.current.scrollTop += next - last;
    }
  });
}

/** Search state, its shortcuts, and which match the page is on. */
function useFind(
  lines: Parameters<typeof findInTranscript>[0],
  onMoved: (byUser: boolean) => void,
) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const searched = useDeferredValue(open ? query : "");
  const matches = useMemo(
    () => findInTranscript(lines, searched),
    [lines, searched],
  );
  // A running meeting adds text at the end, so the position stays valid.
  const at = Math.min(position, Math.max(0, matches.length - 1));
  const current = matches[at];
  const moved = useRef(onMoved);
  moved.current = onMoved;

  const show = () => {
    setOpen(true);
    inputRef.current?.focus();
    inputRef.current?.select();
  };
  const close = () => setOpen(false);
  const move = (step: 1 | -1) => {
    if (matches.length === 0) return;
    const next = (at + step + matches.length) % matches.length;
    setPosition(next);
    // The only match stays current, but the page may have left it.
    if (next === at) moved.current(true);
  };

  const key = current ? `${searched}:${current.line}:${current.start}` : "";
  useEffect(() => {
    if (key) moved.current(true);
  }, [key]);

  const latest = useRef({ open, enabled: lines.length > 0, show, move });
  latest.current = { open, enabled: lines.length > 0, show, move };
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      const { open, enabled, show, move } = latest.current;
      if (!event.metaKey || event.ctrlKey || event.altKey || !enabled) return;
      // Physical keys: with a Korean layout `event.key` is a Hangul letter.
      if (event.code === "KeyF" && !event.shiftKey) show();
      else if (event.code === "KeyG" && open) move(event.shiftKey ? -1 : 1);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);

  return {
    open,
    isOpen: () => latest.current.open,
    query,
    setQuery: (next: string) => {
      setQuery(next);
      setPosition(0);
    },
    matches,
    position: at,
    current,
    inputRef,
    show,
    close,
    move,
  };
}

function RunProgress({
  record,
  live,
  canceling,
  onCancel,
}: {
  record: MeetingRecord;
  live: LiveMeeting | undefined;
  canceling: boolean;
  onCancel: () => void;
}) {
  const run = meetingRunState(record, live?.progress, useNow());
  return (
    <div className="flex items-center gap-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="flex gap-1.5 text-sm tabular-nums">
          <span role="status" className="font-medium">
            {canceling ? "Canceling" : run.stage}
          </span>
          <span className="min-w-0 truncate text-muted-foreground">
            {canceling
              ? "after this part"
              : run.queued
                ? "Starts when the meeting before it is done"
                : [run.part, run.time].filter(Boolean).join(" · ")}
          </span>
          <span className="ml-auto text-muted-foreground">
            {run.queued ? null : `${run.percent}%`}
          </span>
        </p>
        <Progress
          value={run.percent}
          aria-label="Transcription progress"
          className="mt-2"
        />
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={canceling}
        onClick={onCancel}
      >
        Cancel
      </Button>
    </div>
  );
}

function Notice({
  icon,
  title,
  description,
  actions,
  alert = false,
}: {
  icon: ReactNode;
  title: string;
  description: ReactNode;
  actions?: ReactNode;
  alert?: boolean;
}) {
  return (
    <div
      role={alert ? "alert" : undefined}
      className="flex items-start gap-3 py-3 text-sm"
    >
      <span aria-hidden="true" className="mt-0.5 shrink-0 [&_svg]:size-4">
        {icon}
      </span>
      <div className="min-w-0 flex-1 overflow-wrap-anywhere">
        <p className="font-medium">{title}</p>
        <div className="text-muted-foreground prose-text">{description}</div>
      </div>
      {actions ? (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}

function failureTitle(record: MeetingRecord): string {
  const failed = record.failed_segments ?? 0;
  if (failed > 0) {
    return failed === 1
      ? "1 part could not be transcribed"
      : `${failed} parts could not be transcribed`;
  }
  return record.failed_phase
    ? `Stopped while ${meetingPhaseLabel(record.failed_phase).toLowerCase()}`
    : "The transcription stopped";
}

function resumeHint(record: MeetingRecord): string {
  const { segments_done: done, segments_total: total } = record.progress;
  return done > 0
    ? `${done} of ${total} parts are saved. Resume does the rest.`
    : "Nothing is transcribed yet. Resume tries again with the same settings.";
}

/** Such as `Monday, December 28 at 4:00 PM · 58 min · Korean · Whisper`. */
function meetingFacts(
  record: MeetingRecord,
  models: ModelDescriptor[],
): string {
  const today = localDateKey(new Date());
  const { title, detail } = dayLabel(
    localDateKey(new Date(record.created_at)),
    today,
  );
  return [
    `${detail ?? title} at ${meetingTime(record.created_at)}`,
    formatDuration(record.duration_ms),
    // Until it is transcribed, the saved model and language are only defaults.
    ...(record.status === "recorded"
      ? []
      : [languages(record), meetingModels(record, models)]),
  ].join(" · ");
}

function meetingModels(
  { model_id, fallback_model_id }: MeetingRecord,
  models: ModelDescriptor[],
): string {
  const model = formatModelLabel(model_id, models);
  return fallback_model_id
    ? `${model}, or ${formatModelLabel(fallback_model_id, models)} where it failed`
    : model;
}

function languages(record: MeetingRecord): string {
  const name = (language: TranscriptionLanguage) =>
    TRANSCRIPTION_LANGUAGE_OPTIONS.find((option) => option.value === language)
      ?.label;
  const hints = record.transcription_request?.language_hints ?? [];
  if (modelSupportsMultipleLanguageHints(record.model_id) && hints.length > 0) {
    return hints.map(name).join(", ");
  }
  return name(record.language) ?? "Language detected automatically";
}
