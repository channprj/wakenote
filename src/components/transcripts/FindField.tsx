import {
  ChevronDownIcon,
  ChevronUpIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import type { RefObject } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { Kbd } from "@/components/ui/kbd";
import { isComposingKey } from "@/lib/composition";

/** Finds text in the shown day and steps through the matches. */
export function FindField({
  inputRef,
  query,
  position,
  total,
  onQueryChange,
  onStep,
  onLeave,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  /** 1-based number of the current match. */
  position: number;
  total: number;
  onQueryChange: (query: string) => void;
  onStep: (direction: 1 | -1) => void;
  /** The list takes the keyboard, at the current match if there is one. */
  onLeave: () => void;
}) {
  const active = query.trim() !== "";
  return (
    <search className="flex h-7 min-w-52 flex-1 items-center rounded-md border border-input bg-card pr-0.5 pl-2 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-focus min-[1200px]:max-w-72">
      <SearchIcon
        aria-hidden="true"
        className="size-3.5 shrink-0 text-muted-foreground"
      />
      <input
        ref={inputRef}
        type="text"
        value={query}
        aria-label="Find in this day"
        placeholder="Find in this day"
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (isComposingKey(event.nativeEvent)) return;
          if (event.key === "Enter") {
            event.preventDefault();
            onStep(event.shiftKey ? -1 : 1);
          } else if (event.key === "Escape") {
            event.preventDefault();
            if (query && total === 0) onQueryChange("");
            else onLeave();
          }
        }}
        className="h-full w-0 min-w-0 flex-1 bg-transparent px-1.5 text-sm outline-none placeholder:text-muted-foreground"
      />
      {query === "" ? (
        <Kbd className="mr-1">⌘F</Kbd>
      ) : (
        <>
          <span
            role="status"
            className="mr-1 shrink-0 text-xs text-muted-foreground tabular-nums"
          >
            {!active
              ? ""
              : total === 0
                ? "Not on this day"
                : `${position} of ${total}`}
          </span>
          {total > 0 ? (
            <>
              <IconButton
                label="Previous match"
                shortcut="⇧↵"
                className="size-6"
                onClick={() => onStep(-1)}
              >
                <ChevronUpIcon className="size-3.5" />
              </IconButton>
              <IconButton
                label="Next match"
                shortcut="↵"
                className="size-6"
                onClick={() => onStep(1)}
              >
                <ChevronDownIcon className="size-3.5" />
              </IconButton>
            </>
          ) : null}
          <IconButton
            label="Clear find"
            className="size-6"
            onKeyDown={(event) => {
              // Tab goes on from what has the focus then.
              if (event.key === "Tab" && !event.shiftKey && total > 0) {
                onLeave();
              }
            }}
            onClick={() => {
              onQueryChange("");
              inputRef.current?.focus();
            }}
          >
            <XIcon className="size-3.5" />
          </IconButton>
        </>
      )}
    </search>
  );
}
