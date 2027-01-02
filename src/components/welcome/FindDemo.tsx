import { MessagesSquareIcon, ScrollTextIcon, SearchIcon } from "lucide-react";
import { useState } from "react";
import { Kbd } from "@/components/ui/kbd";
import { shortcutHint } from "@/lib/primary-modifier";
import { Stage } from "./Stage";
import type { TourCopy } from "./tour-copy";

/** ⌘K over a few made-up days. */
export function FindDemo({ copy }: { copy: TourCopy["find"] }) {
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase();
  const results = copy.results.filter(({ text }) =>
    text.toLowerCase().includes(words),
  );
  return (
    <Stage className="flex flex-col">
      <div className="flex h-13 shrink-0 items-center gap-3 border-b px-5">
        <SearchIcon
          aria-hidden="true"
          className="size-4.5 text-muted-foreground"
        />
        <input
          type="text"
          data-tour-try
          data-tour-find
          aria-label={copy.field}
          placeholder={copy.placeholder}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
        <Kbd>{shortcutHint("K")}</Kbd>
      </div>
      <div className="flex gap-1.5 px-5 pt-3">
        {copy.words.map((word) => (
          <button
            key={word}
            type="button"
            aria-pressed={query === word}
            onClick={() => setQuery(query === word ? "" : word)}
            className="h-7 rounded-full border px-3 text-sm transition-colors outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-focus aria-pressed:border-primary aria-pressed:bg-primary/8 aria-pressed:text-primary"
          >
            {word}
          </button>
        ))}
      </div>
      {results.length === 0 ? (
        <p role="status" className="px-5 pt-5 text-muted-foreground">
          {copy.none}
        </p>
      ) : (
        <ul className="px-2 pt-2">
          {results.map(({ when, text, meeting }) => {
            const Icon = meeting ? MessagesSquareIcon : ScrollTextIcon;
            return (
              <li
                key={text}
                className="flex h-10 animate-in items-center gap-3 rounded-lg px-3 text-base duration-180 fade-in-0"
              >
                <Icon
                  role={meeting ? "img" : undefined}
                  aria-label={meeting ? copy.meeting : undefined}
                  aria-hidden={meeting ? undefined : true}
                  className="size-4 shrink-0 text-muted-foreground"
                />
                <span className="min-w-0 flex-1 truncate">
                  {words ? <Marked text={text} words={words} /> : text}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {when}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Stage>
  );
}

function Marked({ text, words }: { text: string; words: string }) {
  const start = text.toLowerCase().indexOf(words);
  const end = start + words.length;
  return (
    <>
      {text.slice(0, start)}
      <mark>{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  );
}
