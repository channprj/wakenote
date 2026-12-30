import { memo, useMemo } from "react";
import {
  speakerName,
  type TranscriptBlock,
  type TranscriptMatch,
} from "@/lib/meeting-transcript";
import { formatClock } from "@/lib/meeting-progress";
import { cn } from "@/lib/utils";

/** Accent presets that tint speaker names, in order of first appearance. */
const SPEAKER_TINTS = ["blue", "orange", "violet", "teal", "pink"];

/**
 * The transcript as reading text. Everything with a time can be played: the
 * timestamp is the button, and the text itself is a larger mouse target.
 */
export function TranscriptDocument({
  blocks,
  matches,
  currentMatch,
  playingLine,
  live,
  onPlayFrom,
}: {
  blocks: readonly TranscriptBlock[];
  matches: readonly TranscriptMatch[];
  currentMatch: TranscriptMatch | undefined;
  /** Index of the line being played, or -1. */
  playingLine: number;
  /** More text is still being added. */
  live: boolean;
  onPlayFrom: (ms: number) => void;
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
      aria-label={live ? "Live transcript" : undefined}
      className="flex flex-col"
      onClick={(event) => {
        // Dragging over the text selects it and must not start playback.
        if (window.getSelection()?.isCollapsed === false) return;
        const start = (event.target as Element)
          .closest("[data-start]")
          ?.getAttribute("data-start");
        if (start) onPlayFrom(Number(start));
      }}
    >
      {blocks.map((block, index) => {
        const first = block.lines[0].index;
        const last = block.lines[block.lines.length - 1].index;
        const within = (line: number | undefined) =>
          line !== undefined && line >= first && line <= last;
        return (
          <Block
            key={block.key}
            block={block}
            tint={block.speaker ? tints.get(block.speaker) : undefined}
            divided={index > 0 && block.startsPart && tints.size > 0}
            matches={matchesByBlock.get(block.key)}
            currentMatch={within(currentMatch?.line) ? currentMatch : undefined}
            playingLine={within(playingLine) ? playingLine : -1}
          />
        );
      })}
    </div>
  );
}

const Block = memo(function Block({
  block,
  tint,
  divided,
  matches,
  currentMatch,
  playingLine,
}: {
  block: TranscriptBlock;
  tint: string | undefined;
  divided: boolean;
  matches: readonly TranscriptMatch[] | undefined;
  currentMatch: TranscriptMatch | undefined;
  playingLine: number;
}) {
  const start = block.lines[0].startMs;
  return (
    <div
      data-passage
      className={cn(
        "grid gap-x-4 py-2.5",
        start !== null && "grid-cols-[3.25rem_minmax(0,1fr)]",
        divided && "mt-3 border-t pt-5",
      )}
    >
      {start === null ? null : (
        <button
          type="button"
          data-start={start}
          aria-label={`Play from ${formatClock(start)}`}
          className={cn(
            "-ml-1.5 h-[26px] self-start justify-self-start rounded-md px-1.5 text-xs text-muted-foreground tabular-nums transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-focus",
            playingLine >= 0 && "text-primary",
          )}
        >
          {formatClock(start)}
        </button>
      )}
      <div className="max-w-[68ch] min-w-0">
        {block.speaker ? (
          <p
            data-accent={tint}
            // The accent hue, pulled toward the text color until it reads well
            // in both themes.
            className="text-sm leading-[26px] font-semibold text-[color-mix(in_oklab,oklch(0.68_var(--accent-chroma)_var(--accent-hue)),var(--foreground)_35%)]"
          >
            {speakerName(block.speaker)}
          </p>
        ) : null}
        <p className="text-md whitespace-pre-line prose-text">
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
