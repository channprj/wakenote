import {
  ChevronDownIcon,
  ChevronUpIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { type RefObject, useEffect } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { t } from "@/i18n";
import { isComposingKey } from "@/lib/composition";
import { shortcutHint, usesMetaModifier } from "@/lib/primary-modifier";

/** Finds text in the open page. Enter and Shift+Enter move between the matches. */
export function FindBar({
  label,
  inputRef,
  query,
  total,
  position,
  onQueryChange,
  onMove,
  onLeave,
  onClose,
}: {
  label: string;
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  total: number;
  /** Index of the current match. */
  position: number;
  onQueryChange: (query: string) => void;
  onMove: (step: 1 | -1) => void;
  /** Tab is about to leave the bar. It goes on from what has focus then. */
  onLeave: () => void;
  onClose: () => void;
}) {
  // The last search is still there, and typing has to replace it.
  useEffect(() => inputRef.current?.select(), [inputRef]);
  return (
    <div role="search" className="flex items-center gap-1">
      <div className="relative w-64 max-[900px]:w-56 max-[640px]:w-48">
        <SearchIcon
          aria-hidden="true"
          className="absolute top-2 left-2.5 size-4 text-muted-foreground"
        />
        <Input
          ref={inputRef}
          autoFocus
          aria-label={label}
          placeholder={label}
          value={query}
          className="pr-16 pl-8"
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (isComposingKey(event.nativeEvent)) return;
            if (event.key === "Enter") onMove(event.shiftKey ? -1 : 1);
            else if (event.key === "Escape") onClose();
            else return;
            event.preventDefault();
          }}
        />
        <span
          role="status"
          className="absolute top-0 right-2.5 text-xs leading-8 text-muted-foreground tabular-nums"
        >
          {query.trim() === ""
            ? ""
            : total === 0
              ? t("No results")
              : t("{position} of {total}", { position: position + 1, total })}
        </span>
      </div>
      <IconButton
        label={t("Previous match")}
        shortcut={usesMetaModifier() ? "⇧⌘G" : "Ctrl+Shift+G"}
        disabled={total === 0}
        onClick={() => onMove(-1)}
      >
        <ChevronUpIcon />
      </IconButton>
      <IconButton
        label={t("Next match")}
        shortcut={shortcutHint("G")}
        disabled={total === 0}
        onClick={() => onMove(1)}
      >
        <ChevronDownIcon />
      </IconButton>
      <IconButton
        label={t("Close find")}
        shortcut="Esc"
        onClick={onClose}
        onKeyDown={(event) => {
          if (event.key === "Tab" && !event.shiftKey) onLeave();
        }}
      >
        <XIcon />
      </IconButton>
    </div>
  );
}
