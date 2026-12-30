import {
  EllipsisIcon,
  MicIcon,
  MonitorSpeakerIcon,
  PauseIcon,
  PlayIcon,
  TextCursorInputIcon,
  VideoIcon,
  YoutubeIcon,
} from "lucide-react";
import { memo } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CopyButton } from "@/components/ui/copy-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import type { TranslationPreferences } from "@/lib/text-translation";
import { formatLocalTimestamp } from "@/lib/transcript-history";
import {
  findInText,
  formatLocalClock,
  type TranscriptSourceKind,
  transcriptSource,
} from "@/lib/transcript-reading";
import type { RecentTranscript } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DROPDOWN_PARTS, RowMenuItems } from "./TranscriptMenu";
import { TranscriptTranslation } from "./TranscriptTranslation";

const SOURCE_ICON: Record<TranscriptSourceKind, typeof MicIcon> = {
  dictation: TextCursorInputIcon,
  microphone: MicIcon,
  meet: VideoIcon,
  youtube: YoutubeIcon,
  system: MonitorSpeakerIcon,
};

export interface TranscriptRowActions {
  press: (path: string, extend: boolean) => void;
  paint: (path: string) => void;
  toggle: (path: string, selected: boolean) => void;
  play: (entry: RecentTranscript) => void;
}

/** One transcript: time in the margin, text in the measure, actions at the end. */
export const TranscriptRow = memo(function TranscriptRow({
  entry,
  startsPassage,
  showsTime,
  namesSource,
  sourceLabels,
  selected,
  selectable,
  playback,
  menuOpen,
  query,
  currentMatch,
  translation,
  actions,
}: {
  entry: RecentTranscript;
  startsPassage: boolean;
  showsTime: boolean;
  namesSource: boolean;
  sourceLabels: Readonly<Record<string, string>>;
  selected: boolean;
  selectable: boolean;
  playback: "playing" | "paused" | null;
  /** Its context menu is open. */
  menuOpen: boolean;
  /** Text to mark, or an empty string. */
  query: string;
  /** Where the current match starts, when it is in this row. */
  currentMatch: number | null;
  translation?: TranslationPreferences;
  actions: TranscriptRowActions;
}) {
  const path = entry.transcript_path;
  const timestamp = formatLocalTimestamp(entry.recorded_at);
  const clock = formatLocalClock(entry.recorded_at);
  const named = timestamp || path;
  const source = transcriptSource(entry, sourceLabels);
  const SourceIcon = SOURCE_ICON[source.kind];
  return (
    <li
      data-path={path}
      data-selected={selected}
      data-passage={startsPassage}
      data-playback={playback ?? undefined}
      onPointerEnter={() => actions.paint(path)}
      className={cn(
        "group/row relative -mr-2 -ml-8 grid grid-cols-[5.5rem_minmax(0,68ch)_minmax(6.5rem,1fr)] rounded-lg py-1.5 pr-2 text-md transition-colors max-[900px]:-mr-1 max-[900px]:-ml-3 max-[900px]:grid-cols-[4.25rem_minmax(0,1fr)_6rem] max-[900px]:pr-1",
        startsPassage && "not-first:mt-7",
        "hover:bg-accent has-[[aria-expanded=true]]:bg-accent",
        menuOpen && "bg-accent",
        playback && "bg-foreground/6 hover:bg-foreground/8",
        selected &&
          // Neighbouring selected rows of a passage read as one block.
          "bg-primary/10 hover:bg-primary/14 has-[[aria-expanded=true]]:bg-primary/14 has-[+[data-selected=true][data-passage=false]]:rounded-b-none [[data-selected=true]+&[data-passage=false]]:rounded-t-none",
      )}
    >
      <div
        className="flex h-6.5 items-center gap-2 pl-2 select-none max-[900px]:relative max-[900px]:pl-3"
        onPointerDown={(event) => {
          if (event.button === 0 && !event.ctrlKey && selectable) {
            actions.press(path, event.shiftKey);
          }
        }}
        // Keeps the press from starting a text selection while rows are painted.
        onMouseDown={(event) => event.preventDefault()}
      >
        <Checkbox
          checked={selected}
          disabled={!selectable}
          aria-label={`Select transcript ${named}`}
          // The press above already handled the mouse; `detail` is 0 for keys.
          onClick={(event) => {
            if (event.detail > 0) event.preventDefault();
          }}
          onCheckedChange={(checked) => actions.toggle(path, checked === true)}
          // A small window has no room for both, so the box takes the time's place.
          className="peer opacity-0 group-hover/row:opacity-100 min-[900px]:group-data-[selecting=true]/list:opacity-100 focus-visible:opacity-100 data-[state=checked]:opacity-100 max-[900px]:absolute max-[900px]:left-3 max-[900px]:z-1"
        />
        <time
          dateTime={timestamp ? entry.recorded_at : undefined}
          title={`${named} · ${source.title}\n${path}`}
          className={cn(
            "translate-y-px text-sm text-muted-foreground tabular-nums transition-opacity",
            playback && "text-primary",
            !showsTime && "opacity-0 group-hover/row:opacity-100",
            "max-[900px]:group-hover/row:opacity-0 max-[900px]:peer-focus-visible:opacity-0 max-[900px]:peer-data-[state=checked]:opacity-0",
          )}
        >
          {clock || "--:--"}
        </time>
      </div>
      <div className="min-w-0">
        {namesSource ? (
          <p
            title={source.title}
            className="flex h-6.5 items-center gap-1.5 text-xs font-medium text-muted-foreground"
          >
            <SourceIcon aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">{source.label}</span>
          </p>
        ) : null}
        {entry.text.trim() ? (
          <p className="cursor-text whitespace-pre-wrap prose-text select-text">
            <MarkedText
              text={entry.text}
              query={query}
              current={currentMatch}
            />
          </p>
        ) : (
          <p className="text-muted-foreground">No speech recognized</p>
        )}
      </div>
      <div
        className={cn(
          "flex h-6.5 items-center justify-end gap-0.5 pl-3 opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100 has-[[aria-expanded=true]]:opacity-100",
          playback && "opacity-100",
        )}
      >
        {entry.audio_path ? (
          <IconButton
            size="icon-xs"
            label={`${playback === "playing" ? "Pause" : "Play"} recording from ${clock}`}
            aria-pressed={playback !== null}
            className={cn(playback && "text-primary")}
            onClick={() => actions.play(entry)}
          >
            {playback === "playing" ? (
              <PauseIcon className="fill-current" />
            ) : (
              <PlayIcon />
            )}
          </IconButton>
        ) : null}
        <CopyButton
          iconOnly
          size="icon-xs"
          variant="ghost"
          label={`Copy text from ${clock}`}
          text={entry.text.trim()}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={`More actions for ${clock}`}
            >
              <EllipsisIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto max-w-72 min-w-52">
            <RowMenuItems entry={entry} parts={DROPDOWN_PARTS} />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {translation ? (
        <TranscriptTranslation text={entry.text} preferences={translation} />
      ) : null}
    </li>
  );
});

function MarkedText({
  text,
  query,
  current,
}: {
  text: string;
  query: string;
  current: number | null;
}) {
  const parts = [];
  let end = 0;
  for (const match of findInText(text, query)) {
    parts.push(
      text.slice(end, match.start),
      <mark
        key={match.start}
        data-current={match.start === current}
        className="data-[current=true]:bg-warning data-[current=true]:text-background"
      >
        {text.slice(match.start, match.end)}
      </mark>,
    );
    end = match.end;
  }
  return (
    <>
      {parts}
      {text.slice(end)}
    </>
  );
}
