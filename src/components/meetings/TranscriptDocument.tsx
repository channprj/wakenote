import { PauseIcon, PlayIcon } from "lucide-react";
import { memo, type MouseEvent, useMemo } from "react";
import { t, useLanguage } from "@/i18n";
import {
  playbackStart,
  shownSpeakerName,
  type TranscriptBlock,
  type TranscriptLine,
  type TranscriptMatch,
} from "@/lib/meeting-transcript";
import { formatClock } from "@/lib/meeting-progress";
import { cn } from "@/lib/utils";
import { SpeakerNameButton, type SpeakerNaming } from "./SpeakerName";

/** Accent presets that tint speaker names, in order of first appearance. */
const SPEAKER_TINTS = ["blue", "orange", "violet", "teal", "pink"];

/**
 * The accent hue, pulled toward the text color until it reads well in both
 * themes.
 */
const SPEAKER =
  "text-sm leading-(--text-md--line-height) font-semibold text-[color-mix(in_oklab,oklch(0.68_var(--accent-chroma)_var(--accent-hue)),var(--foreground)_35%)]";

/**
 * The transcript as reading text. Everything with a time can be played: the
 * timestamp is the button, and the text itself plays from about where it is
 * clicked. The timestamp of the passage that is playing pauses it and goes on
 * with it.
 */
export function TranscriptDocument({
  blocks,
  matches,
  currentMatch,
  playingLine,
  paused,
  live,
  naming,
  onPlayFrom,
  onTogglePlay,
}: {
  blocks: readonly TranscriptBlock[];
  matches: readonly TranscriptMatch[];
  currentMatch: TranscriptMatch | undefined;
  /** Index of the line being played, or -1. */
  playingLine: number;
  paused: boolean;
  /** More text is still being added. */
  live: boolean;
  /** Null while speakers cannot be named. */
  naming: SpeakerNaming | null;
  /** `line` was clicked in its text, so it is in view already. */
  onPlayFrom: (ms: number, line?: TranscriptLine) => void;
  onTogglePlay: () => void;
}) {
  const tints = useMemo(() => {
    const speakers = new Set<string>();
    for (const { speaker } of blocks) if (speaker) speakers.add(speaker);
    return new Map(
      [...speakers].map((speaker, index) => [
        speaker,
        SPEAKER_TINTS[index % SPEAKER_TINTS.length],
      ]),
    );
  }, [blocks]);
  const matchesByBlock = useMemo(() => {
    const byBlock = new Map<string, TranscriptMatch[]>();
    let next = 0;
    for (const block of blocks) {
      const last = block.lines[block.lines.length - 1].index;
      const found: TranscriptMatch[] = [];
      while (next < matches.length && matches[next].line <= last) {
        found.push(matches[next++]);
      }
      if (found.length > 0) byBlock.set(block.key, found);
    }
    return byBlock;
  }, [blocks, matches]);

  return (
    <div
      role={live ? "log" : undefined}
      aria-label={live ? t("Live transcript") : undefined}
      className="flex flex-col"
      onClick={(event) => {
        const target = event.target as Element;
        const button = target.closest("button");
        if (button?.hasAttribute("data-toggle")) {
          onTogglePlay();
          return;
        }
        // Dragging over the text selects it and must not start playback.
        if (!button && window.getSelection()?.isCollapsed === false) return;
        const timed = target.closest<HTMLElement>("[data-start]");
        if (!timed) return;
        const line = blocks
          .flatMap((block) => block.lines)
          .find(({ index }) => String(index) === timed.dataset.line);
        if (line) {
          onPlayFrom(playbackStart(line, clickedOffset(timed, event)), line);
        } else {
          onPlayFrom(Number(timed.dataset.start));
        }
      }}
    >
      {blocks.map((block) => {
        const first = block.lines[0].index;
        const last = block.lines[block.lines.length - 1].index;
        const within = (line: number | undefined) =>
          line !== undefined && line >= first && line <= last;
        return (
          <Block
            key={block.key}
            block={block}
            naming={naming}
            tint={block.speaker ? tints.get(block.speaker) : undefined}
            matches={matchesByBlock.get(block.key)}
            currentMatch={within(currentMatch?.line) ? currentMatch : undefined}
            playingLine={within(playingLine) ? playingLine : -1}
            paused={paused && within(playingLine)}
          />
        );
      })}
    </div>
  );
}

/** How many characters of `line` come before the click. */
function clickedOffset(
  line: HTMLElement,
  { clientX, clientY }: MouseEvent,
): number {
  const range = document.caretRangeFromPoint?.(clientX, clientY);
  if (!range || !line.contains(range.startContainer)) return 0;
  range.setStart(line, 0);
  return range.toString().length;
}

const Block = memo(function Block({
  block,
  naming,
  tint,
  matches,
  currentMatch,
  playingLine,
  paused,
}: {
  block: TranscriptBlock;
  naming: SpeakerNaming | null;
  tint: string | undefined;
  matches: readonly TranscriptMatch[] | undefined;
  currentMatch: TranscriptMatch | undefined;
  playingLine: number;
  /** The playback stands still in this block. */
  paused: boolean;
}) {
  useLanguage();
  const name =
    block.speaker && block.name
      ? shownSpeakerName(block.speaker, block.name)
      : null;
  const start = block.lines[0].startMs;
  const current = playingLine >= 0;
  const ToggleIcon = paused ? PlayIcon : PauseIcon;
  return (
    <div
      data-passage
      className={cn(
        "grid gap-x-4 rounded-lg py-2.5 compact:py-1 data-[flash=true]:-mx-3 data-[flash=true]:animate-flash data-[flash=true]:px-3",
        start !== null && "grid-cols-[3.25rem_minmax(0,1fr)]",
        block.lettersRestart &&
          "mt-3 rounded-none border-t pt-5 compact:mt-2 compact:pt-3",
      )}
    >
      {start === null ? null : (
        <button
          type="button"
          data-start={start}
          data-toggle={current || undefined}
          aria-label={t(
            !current
              ? "Play from {time}"
              : paused
                ? "Continue passage from {time}"
                : "Pause passage from {time}",
            { time: formatClock(start) },
          )}
          className={cn(
            "group/stamp relative -ml-1.5 h-(--text-md--line-height) self-start justify-self-start rounded-md px-1.5 text-xs text-muted-foreground tabular-nums transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-focus",
            current && "text-primary hover:text-primary",
          )}
        >
          {current ? (
            <>
              <span className="transition-opacity group-hover/stamp:opacity-0 group-focus-visible/stamp:opacity-0">
                {formatClock(start)}
              </span>
              <ToggleIcon
                aria-hidden="true"
                className="absolute inset-0 m-auto size-3.5 fill-current opacity-0 transition-opacity group-hover/stamp:opacity-100 group-focus-visible/stamp:opacity-100"
              />
            </>
          ) : (
            formatClock(start)
          )}
        </button>
      )}
      <div className="max-w-[68ch] min-w-0 text-md">
        {block.speaker && name ? (
          naming ? (
            <SpeakerNameButton
              speaker={block.speaker}
              name={name}
              naming={naming}
              data-accent={tint}
              className={SPEAKER}
            />
          ) : (
            <p data-accent={tint} className={SPEAKER}>
              {name}
            </p>
          )
        ) : null}
        <p className="whitespace-pre-line prose-text">
          {block.lines.map((line, index) => (
            <span key={line.index}>
              {index > 0 ? " " : null}
              <span
                data-line={line.index}
                data-start={line.startMs ?? undefined}
                aria-current={line.index === playingLine || undefined}
                className={cn(
                  "rounded-sm box-decoration-clone py-0.5 transition-colors",
                  line.startMs !== null && "hover:bg-accent",
                  line.index === playingLine &&
                    "bg-primary/14 hover:bg-primary/14",
                )}
              >
                <Highlighted
                  text={line.text}
                  matches={matches?.filter(
                    (match) => match.line === line.index,
                  )}
                  current={currentMatch}
                />
              </span>
            </span>
          ))}
        </p>
      </div>
    </div>
  );
});

function Highlighted({
  text,
  matches = [],
  current,
}: {
  text: string;
  matches?: readonly TranscriptMatch[];
  current: TranscriptMatch | undefined;
}) {
  if (matches.length === 0) return text;
  return (
    <>
      {matches.map((match, index) => (
        <span key={match.start}>
          {text.slice(matches[index - 1]?.end ?? 0, match.start)}
          <mark
            data-current-match={match === current || undefined}
            className={cn(
              match === current && "bg-primary text-primary-foreground",
            )}
          >
            {text.slice(match.start, match.end)}
          </mark>
        </span>
      ))}
      {text.slice(matches[matches.length - 1].end)}
    </>
  );
}
