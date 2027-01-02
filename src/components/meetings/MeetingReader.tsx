import {
  AudioLinesIcon,
  ChevronLeftIcon,
  CircleAlertIcon,
  CircleSlashIcon,
  EllipsisIcon,
  EyeIcon,
  EyeOffIcon,
  FileTextIcon,
  FolderOpenIcon,
  ListIcon,
  LocateFixedIcon,
  MicOffIcon,
  PencilIcon,
  SearchIcon,
  SpellCheckIcon,
  Trash2Icon,
} from "lucide-react";
import {
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { AudioPlayer } from "@/components/audio/AudioPlayer";
import { CorrectWordContext } from "@/components/dictionary/CorrectWord";
import { selectedWord } from "@/components/dictionary/selected-word";
import { useEscape } from "@/components/reports/use-escape";
import { flashRow } from "@/components/settings/setting-id";
import { Page } from "@/components/shell/Page";
import { TranscriptNotices } from "@/components/transcripts/TranscriptNotices";
import { Button } from "@/components/ui/button";
import { CopyButton, useCopy } from "@/components/ui/copy-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { LAYER } from "@/hooks/use-focus-keeper";
import { useKeptScroll } from "@/hooks/use-kept-scroll";
import { t, translate } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { isComposingKey } from "@/lib/composition";
import { shortcutHint, showInFileManagerLabel } from "@/lib/primary-modifier";
import { dayLabel } from "@/lib/day-label";
import { meetingTime } from "@/lib/meeting-days";
import {
  canResumeMeeting,
  formatDuration,
  isMeetingActive,
  meetingRunState,
} from "@/lib/meeting-progress";
import {
  lineIndexAt,
  meetingTranscriptBlocks,
  type TranscriptLine,
  transcriptText,
} from "@/lib/meeting-transcript";
import { speakerLabels } from "@/lib/model-choice";
import {
  formatModelLabel,
  modelSupportsMultipleLanguageHints,
} from "@/lib/models";
import { localDateKey } from "@/lib/transcription-costs";
import { TRANSCRIPTION_LANGUAGE_OPTIONS } from "@/lib/transcription-languages";
import type {
  MeetingDetail,
  MeetingPhase,
  MeetingRecord,
  ModelDescriptor,
  TranscriptionLanguage,
} from "@/lib/types";
import { FindBar } from "./FindBar";
import { MeetingReportContext, MeetingReportItems } from "./MeetingReportMenu";
import { useNow } from "./MeetingRow";
import { focusPassage, passageInView } from "./passage";
import type { SpeakerNaming } from "./SpeakerName";
import { TranscriptDocument } from "./TranscriptDocument";
import { useFind } from "./use-find";
import { scrollToRead, useFollowPlayback } from "./use-follow-playback";
import type { MeetingReportState } from "./use-meeting-reports";
import type { LiveMeeting } from "./use-meetings";

export interface MeetingReaderProps {
  detail: MeetingDetail;
  live: LiveMeeting | undefined;
  canceling: boolean;
  /** The meeting is hidden from the normal list. */
  hidden: boolean;
  /** The words that found the meeting. It opens where they were said. */
  initialFind?: string;
  /** When the passage starts that a report led to. It opens there. */
  initialPassage?: number;
  models: ModelDescriptor[];
  /** How the reports on this meeting are doing. */
  report?: MeetingReportState;
  /** Where `onBack` leads. */
  backLabel?: string;
  onBack: () => void;
  onTranscribe: () => void;
  onResume: () => void;
  onCancel: () => void;
  onOpenFolder: () => void;
  onSetHidden: (hidden: boolean) => void;
  onRename: () => void;
  onTrash: () => void;
  /** An empty name brings the letter of the speaker back. */
  onNameSpeaker: (speaker: string, name: string) => Promise<void>;
}

/** How far each recording was played, kept while the app is open. */
const playbacks = new Map<string, { seconds: number; following: boolean }>();

/** One meeting: its transcript, with the recording playing underneath. */
export function MeetingReader({
  detail,
  live,
  canceling,
  hidden,
  initialFind,
  initialPassage,
  models,
  report,
  backLabel = t("Meetings"),
  onBack,
  onTranscribe,
  onResume,
  onCancel,
  onOpenFolder,
  onSetHidden,
  onRename,
  onTrash,
  onNameSpeaker,
}: MeetingReaderProps) {
  const { record, transcript } = detail;
  const active = isMeetingActive(record.status);
  const blocks = useMemo(
    () => meetingTranscriptBlocks({ record, transcript }),
    [record, transcript],
  );
  const lines = useMemo(() => blocks.flatMap((block) => block.lines), [blocks]);
  const lettersRestart = blocks.some((block) => block.lettersRestart);
  // Going on with a transcription can give the same letter to someone else.
  const canName =
    record.status === "completed" &&
    !lettersRestart &&
    blocks.some((block) => block.speaker);
  // It stays after the first name, so that the text does not move.
  const [namingHint] = useState(
    () => Object.keys(record.speaker_names ?? {}).length === 0,
  );
  // A fallback that takes over works in parts.
  const inOnePiece =
    Boolean(record.transcription_request?.speaker_separation_enabled) &&
    Boolean(
      speakerLabels(models.find(({ id }) => id === record.model_id))
        ?.wholeMeeting,
    ) &&
    (live?.progress?.payload ?? record.progress).segments_total <= 1;
  const reports = useContext(MeetingReportContext);
  const correctWord = useContext(CorrectWordContext);
  const { copy } = useCopy();
  /** What was selected in the text when the menu opened. */
  const wrongWord = useRef("");
  const canReport = record.status === "completed" && lines.length > 0;
  const summary = reports?.reportsOf(record.id).summary.finished;

  const body = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  useKeptScroll(body, `meeting:${record.id}`);
  useSteadyScroll(body, head);
  const startReading = (match?: Element | null) => {
    if (!body.current) return;
    focusPassage(
      match?.closest<HTMLElement>("[data-passage]") ??
        passageInView(body.current, "[data-passage]"),
    );
  };
  useLayoutEffect(() => {
    if (initialFind) return;
    const passage = body.current
      ?.querySelector(`[data-start="${initialPassage}"]`)
      ?.closest<HTMLElement>("[data-passage]");
    if (body.current && passage) {
      scrollToRead(body.current, passage, "instant");
      flashRow(passage);
    }
    startReading(passage);
  }, []);

  const [playback] = useState(() => {
    const kept = playbacks.get(record.id) ?? { seconds: 0, following: true };
    // Playing starts at the passage that the reader came for.
    if (initialPassage !== undefined) kept.seconds = initialPassage / 1000;
    playbacks.set(record.id, kept);
    return kept;
  });
  const [paused, setPaused] = useState(true);
  const [seek, setSeek] = useState<{ seconds: number; key: number } | null>(
    playback.seconds > 0 ? { seconds: playback.seconds, key: 0 } : null,
  );
  const [playingLine, setPlayingLine] = useState(-1);
  const { following, setFollowing, reveal, hold } = useFollowPlayback({
    body,
    line: playingLine,
    playing: !paused,
    initiallyFollowing: playback.following,
  });
  useEffect(() => {
    playback.following = following;
  }, [following, playback]);
  const showTime = (ms: number) =>
    // A moment early, so a seek to a line never lands on the one before.
    setPlayingLine(lineIndexAt(lines, ms + 50));
  const playFrom = (ms: number, clicked?: TranscriptLine) => {
    setSeek((last) => ({ seconds: ms / 1000, key: (last?.key ?? 0) + 1 }));
    // The player reports the new time later, and until then the page would
    // follow the line that was played before.
    showTime(ms);
    hold(clicked?.index ?? -1);
    setFollowing(true);
    setPaused(false);
  };
  const togglePlay = () => setPaused((current) => !current);
  usePlayKey(togglePlay);

  const nameSpeaker = useRef(onNameSpeaker);
  nameSpeaker.current = onNameSpeaker;
  const naming = useMemo<SpeakerNaming | null>(() => {
    if (!canName) return null;
    const passages = new Map<string, number>();
    for (const { speaker } of blocks) {
      if (speaker) passages.set(speaker, (passages.get(speaker) ?? 0) + 1);
    }
    return {
      passages,
      // The page must not leave with the playback while a name is typed.
      onOpen: () => setFollowing(false),
      onName: (speaker, name) => nameSpeaker.current(speaker, name),
    };
  }, [blocks, canName, setFollowing]);

  const find = useFind(
    lines,
    () => {
      // Reading a match and following the playback cannot both hold the page.
      setFollowing(false);
      reveal("[data-current-match]");
    },
    () => startReading(body.current?.querySelector("[data-current-match]")),
    initialFind,
  );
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
          {backLabel}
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
            label={t("Find in transcript")}
            inputRef={find.inputRef}
            query={find.query}
            total={find.matches.length}
            position={find.position}
            onQueryChange={find.setQuery}
            onMove={find.move}
            onLeave={find.leave}
            onClose={find.close}
          />
        ) : (
          <>
            {lines.length > 0 ? (
              <CopyButton
                size="default"
                text={() => transcriptText(blocks)}
                label={t("Copy transcript")}
              />
            ) : null}
            {!reports || !canReport ? null : summary ? (
              <Button
                type="button"
                onClick={() => reports.onOpen(summary.run_id)}
              >
                <FileTextIcon data-icon="inline-start" />
                {t("Open summary")}
              </Button>
            ) : (
              <Button
                type="button"
                // It keeps the focus while the report is written.
                aria-disabled={report?.running}
                onClick={() => {
                  if (!report?.running) reports.onReport(record.id, "summary");
                }}
              >
                <FileTextIcon data-icon="inline-start" />
                {t("Summarize")}
              </Button>
            )}
            <DropdownMenu
              onOpenChange={(open) => {
                if (open && body.current) {
                  wrongWord.current = selectedWord(body.current);
                }
              }}
            >
              <DropdownMenuTrigger asChild>
                <IconButton label={t("More actions")} size="icon">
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
                <MeetingReportItems
                  id={record.id}
                  canReport={canReport}
                  underButton={canReport}
                />
                {lines.length > 0 ? (
                  <DropdownMenuItem onSelect={find.show}>
                    <SearchIcon />
                    {t("Find in transcript")}
                    <DropdownMenuShortcut>{shortcutHint("F")}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                ) : null}
                {lines.length > 0 && lines[0].startMs !== null ? (
                  <DropdownMenuItem
                    onSelect={() => {
                      const text = transcriptText(blocks, { times: true });
                      void copy(text).then(
                        (copied) => copied && toast.success(t("Copied")),
                      );
                    }}
                  >
                    <ListIcon />
                    {t("Copy with times")}
                  </DropdownMenuItem>
                ) : null}
                {correctWord && lines.length > 0 ? (
                  <DropdownMenuItem
                    onSelect={() => correctWord(wrongWord.current)}
                  >
                    <SpellCheckIcon />
                    {t("Correct a word…")}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem onSelect={onRename}>
                  <PencilIcon />
                  {t("Rename…")}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onOpenFolder}>
                  <FolderOpenIcon />
                  {t(showInFileManagerLabel())}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onSetHidden(!hidden)}>
                  {hidden ? <EyeIcon /> : <EyeOffIcon />}
                  {t(hidden ? "Restore to list" : "Hide from list")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={onTrash}>
                  <Trash2Icon />
                  {t("Move to Trash…")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )
      }
      toolbar={
        report && report.notices.length > 0 ? (
          <TranscriptNotices notices={report.notices} />
        ) : null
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
              {t("Back to now")}
            </Button>
          ) : null}
          <AudioPlayer
            path={detail.audio_path}
            label={t("Meeting recording")}
            title={t("Recording")}
            detail={backendText(record.source_filename)}
            paused={paused}
            playKey="K"
            seek={seek}
            onPausedChange={setPaused}
            // The recording starts over, so no passage is left to continue.
            onEnded={() => {
              setPaused(true);
              setPlayingLine(-1);
              playback.seconds = 0;
            }}
            onTimeChange={(seconds) => {
              playback.seconds = seconds;
              showTime(seconds * 1000);
            }}
          />
        </div>
      }
    >
      <div ref={head} data-passage className="pt-4 pb-3">
        {/* Screen readers get the title from the heading in the bar. */}
        <button
          type="button"
          aria-label={t("Rename meeting")}
          title={t("Rename meeting")}
          className="group/title -mx-2 mb-0.5 block max-w-[68ch] rounded-lg px-2 py-0.5 text-left text-2xl font-semibold tracking-[-0.014em] text-balance transition-colors prose-text outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-focus"
          onClick={(event) => {
            // WebKit does not focus a button it clicks, and the dialog gives
            // the focus back to what had it.
            event.currentTarget.focus();
            onRename();
          }}
        >
          {record.title}
          <PencilIcon
            aria-hidden="true"
            className="ml-2.5 inline size-4 align-baseline text-muted-foreground opacity-0 transition-opacity group-hover/title:opacity-100 group-focus-visible/title:opacity-100"
          />
        </button>
        <p className="text-sm text-muted-foreground tabular-nums">
          {meetingFacts(record, models)}
        </p>
        <div className="mt-4 divide-y border-y empty:hidden">
          {record.capture_warning ? (
            <Notice
              icon={<MicOffIcon className="text-warning" />}
              title={t("Partial audio")}
              description={backendText(record.capture_warning)}
            />
          ) : null}
          {active ? (
            <RunProgress
              record={record}
              live={live}
              inOnePiece={inOnePiece}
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
                  : t("You canceled this transcription")
              }
              description={
                <>
                  {record.status === "failed" && record.error ? (
                    <p>{backendText(record.error)}</p>
                  ) : null}
                  <p>{resumeHint(record)}</p>
                </>
              }
              actions={
                <>
                  <Button type="button" size="sm" onClick={onResume}>
                    {t("Resume")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={onTranscribe}
                  >
                    {t("Start over")}
                  </Button>
                </>
              }
            />
          ) : null}
        </div>
        {lettersRestart ? (
          <p className="mt-4 text-xs text-muted-foreground">
            {t(
              "Speaker letters start over after each divider, so the same letter further down can be someone else.",
            )}
          </p>
        ) : canName && namingHint ? (
          <p className="mt-4 text-xs text-muted-foreground">
            {t("Click a speaker to give them a name.")}
          </p>
        ) : null}
      </div>

      {blocks.length > 0 ? (
        <TranscriptDocument
          blocks={blocks}
          matches={find.matches}
          currentMatch={find.current}
          playingLine={playingLine}
          paused={paused}
          live={active}
          naming={naming}
          onPlayFrom={playFrom}
          onTogglePlay={togglePlay}
        />
      ) : record.status === "recorded" ? (
        <EmptyState
          icon={AudioLinesIcon}
          title={t("Not transcribed yet")}
          description={t(
            "The recording is saved. Choose a model and language to turn it into text.",
          )}
          action={
            <Button type="button" onClick={onTranscribe}>
              {t("Transcribe")}
            </Button>
          }
        />
      ) : record.status === "completed" ? (
        <EmptyState
          icon={MicOffIcon}
          title={t("No speech found")}
          description={t(
            "The transcription finished without finding any words in this recording.",
          )}
        />
      ) : active ? (
        <p className="py-6 text-sm text-muted-foreground">
          {t(
            inOnePiece
              ? "The transcript appears here when the whole meeting is done."
              : "The transcript appears here, part by part.",
          )}
        </p>
      ) : null}
    </Page>
  );
}

/** K plays and pauses, as in other players. Space scrolls the text. */
function usePlayKey(onToggle: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Physical keys: with a Korean layout `event.key` is a Hangul letter.
      if (event.code !== "KeyK" || event.repeat || event.defaultPrevented)
        return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
        return;
      if (isComposingKey(event) || document.querySelector(LAYER)) return;
      if ((event.target as Element).closest?.("input, textarea")) return;
      event.preventDefault();
      onToggle();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

/**
 * The notices and the status above the transcript come and go. Without this the
 * text would move under the reader's eyes when they do.
 */
function useSteadyScroll(
  body: React.RefObject<HTMLElement | null>,
  head: React.RefObject<HTMLElement | null>,
) {
  const last = useRef<{ head: number; above: number } | null>(null);
  useLayoutEffect(() => {
    const page = body.current;
    if (!page) return;
    const height = head.current?.offsetHeight ?? 0;
    const next = { head: height, above: page.offsetTop + height };
    if (last.current && page.scrollTop > last.current.head) {
      page.scrollTop += next.above - last.current.above;
    }
    last.current = next;
  });
}

function RunProgress({
  record,
  live,
  inOnePiece,
  canceling,
  onCancel,
}: {
  record: MeetingRecord;
  live: LiveMeeting | undefined;
  inOnePiece: boolean;
  canceling: boolean;
  onCancel: () => void;
}) {
  const run = meetingRunState(record, live?.progress, useNow());
  // Nothing tells how far a whole recording has come at the provider.
  const counted = run.queued || !inOnePiece;
  return (
    <div className="flex items-center gap-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-sm tabular-nums">
          {counted ? null : (
            <Spinner
              role="presentation"
              aria-label={undefined}
              className="mr-1 shrink-0 text-primary"
            />
          )}
          <span role="status" className="font-medium">
            {canceling ? t("Canceling") : run.stage}
          </span>
          <span className="min-w-0 truncate text-muted-foreground">
            {canceling
              ? counted && t("after this part")
              : run.queued
                ? t("Starts when the meeting before it is done")
                : [counted && run.part, run.time].filter(Boolean).join(" · ")}
          </span>
          {counted ? (
            <span className="ml-auto text-muted-foreground">
              {run.queued ? null : `${run.percent}%`}
            </span>
          ) : null}
        </p>
        {counted ? (
          <Progress
            value={run.percent}
            aria-label={t("Transcription progress")}
            className="mt-2"
          />
        ) : null}
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={canceling}
        onClick={onCancel}
      >
        {t("Cancel")}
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

const STOPPED_WHILE = {
  preparing_audio: "Stopped while preparing audio",
  splitting_audio: "Stopped while splitting audio",
  transcribing: "Stopped while transcribing",
  finalizing: "Stopped while finalizing transcript",
} as const satisfies Record<MeetingPhase, string>;

function failureTitle(record: MeetingRecord): string {
  const failed = record.failed_segments ?? 0;
  if (failed > 0) {
    return t(
      failed === 1
        ? "{count} part could not be transcribed"
        : "{count} parts could not be transcribed",
      { count: failed },
    );
  }
  return t(
    record.failed_phase
      ? STOPPED_WHILE[record.failed_phase]
      : "The transcription stopped",
  );
}

function resumeHint(record: MeetingRecord): string {
  const { segments_done: done, segments_total: total } = record.progress;
  return done > 0
    ? t("{done} of {total} parts are saved. Resume does the rest.", {
        done,
        total,
      })
    : t(
        "Nothing is transcribed yet. Resume tries again with the same settings.",
      );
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
    t("{day} at {time}", {
      day: detail ?? title,
      time: meetingTime(record.created_at),
    }),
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
    ? t("{model}, or {fallback} where it failed", {
        model,
        fallback: formatModelLabel(fallback_model_id, models),
      })
    : model;
}

function languages(record: MeetingRecord): string {
  const name = (language: TranscriptionLanguage) => {
    const label = TRANSCRIPTION_LANGUAGE_OPTIONS.find(
      (option) => option.value === language,
    )?.label;
    return label && translate(label);
  };
  const hints = record.transcription_request?.language_hints ?? [];
  if (modelSupportsMultipleLanguageHints(record.model_id) && hints.length > 0) {
    return hints.map(name).join(", ");
  }
  return name(record.language) ?? t("Language detected automatically");
}
