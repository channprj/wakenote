import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useFindShortcut } from "@/hooks/use-find-shortcut";
import { isPrimaryModifier } from "@/lib/primary-modifier";
import {
  findInTranscript,
  type TranscriptLine,
  type TranscriptMatch,
} from "@/lib/meeting-transcript";

/** Search state, its shortcuts, and which match the page is on. */
export function useFind(
  lines: readonly TranscriptLine[],
  /** `stepped` is false when the match is the first one of a new query. */
  onMoved: (match: TranscriptMatch, stepped: boolean) => void,
  /** The text takes the keyboard back, at the current match if there is one. */
  onLeave: (match: TranscriptMatch | undefined) => void,
  /** Opens with these words already searched for. */
  initialQuery = "",
) {
  const [open, setOpen] = useState(initialQuery !== "");
  const [query, setQuery] = useState(initialQuery);
  const [position, setPosition] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const searched = useDeferredValue(open ? query : "");
  const matches = useMemo(
    () => findInTranscript(lines, searched),
    [lines, searched],
  );
  // A running meeting adds text at the end, so the position stays valid.
  const at = Math.min(position, Math.max(0, matches.length - 1));
  const current = matches.at(at);
  const stepped = useRef(false);
  const moved = () => {
    if (current) onMoved(current, stepped.current);
  };

  const show = () => {
    setOpen(true);
    inputRef.current?.focus();
    inputRef.current?.select();
  };
  const close = () => {
    setOpen(false);
    onLeave(current);
  };
  const move = (step: 1 | -1) => {
    if (matches.length === 0) return;
    stepped.current = true;
    const next = (at + step + matches.length) % matches.length;
    setPosition(next);
    // The only match stays current, but the page may have left it.
    if (next === at) moved();
  };

  const latest = useRef({ open, move, moved });
  latest.current = { open, move, moved };
  const key = current ? `${searched}:${current.line}:${current.start}` : "";
  useEffect(() => {
    if (key) latest.current.moved();
  }, [key]);

  useFindShortcut(lines.length > 0 ? show : null);
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      const { open, move } = latest.current;
      if (event.code !== "KeyG" || !open) return;
      if (!isPrimaryModifier(event) || event.altKey) return;
      move(event.shiftKey ? -1 : 1);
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
      stepped.current = false;
      setQuery(next);
      setPosition(0);
    },
    matches,
    position: at,
    current,
    inputRef,
    show,
    close,
    leave: () => onLeave(current),
    move,
  };
}
