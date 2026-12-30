import { useEffect, useRef, useState } from "react";
import { Switch } from "@/components/ui/switch";
import {
  formatDictationShortcut,
  normalizeDictationShortcut,
} from "@/lib/dictation-shortcut";
import { cn } from "@/lib/utils";
import { Stage } from "./Stage";
import type { TourCopy } from "./tour-copy";
import { useHold } from "./use-hold";

const SYMBOLS: Record<string, string> = {
  Control: "⌃",
  Option: "⌥",
  Shift: "⇧",
  Command: "⌘",
};
const DEFAULT_SHORTCUT = "ctrl+shift";
const TYPING_MS = 28;

/** The keys of the hold shortcut, as they are written on a keyboard. */
export function shortcutKeys(shortcut: string): string[] {
  return formatDictationShortcut(shortcut || DEFAULT_SHORTCUT).split(" + ");
}

/** A chat to dictate into. The field is real, so real dictation works in it. */
export function DictationDemo({
  copy,
  shortcut,
  enabled,
  allowed,
  onEnabledChange,
}: {
  copy: TourCopy["dictation"];
  shortcut: string;
  enabled: boolean;
  /** Nothing else keeps the real shortcut from working. */
  allowed: boolean;
  onEnabledChange: (enabled: boolean) => void;
}) {
  const [text, setText] = useState("");
  const [typing, setTyping] = useState<string | null>(null);
  const turn = useRef(0);
  const { held, start, stop, handlers } = useHold(() => {
    setText("");
    setTyping(copy.replies[turn.current % copy.replies.length]);
    turn.current += 1;
  });

  useEffect(() => {
    if (typing === null) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setText(typing);
      return;
    }
    let length = 0;
    const timer = window.setInterval(() => {
      length += 1;
      setText(typing.slice(0, length));
      if (length >= typing.length) window.clearInterval(timer);
    }, TYPING_MS);
    return () => window.clearInterval(timer);
  }, [typing]);

  // The real shortcut answers once it is on. Until then the demo does.
  const listens =
    !enabled &&
    normalizeDictationShortcut(shortcut || DEFAULT_SHORTCUT) ===
      DEFAULT_SHORTCUT;
  useEffect(() => {
    if (!listens) return;
    const follow = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.shiftKey) start();
      else stop();
    };
    window.addEventListener("keydown", follow);
    window.addEventListener("keyup", follow);
    return () => {
      window.removeEventListener("keydown", follow);
      window.removeEventListener("keyup", follow);
    };
  }, [listens, start, stop]);

  return (
    <Stage active={held} className="flex flex-col">
      <div className="flex min-h-0 flex-1 flex-col justify-end gap-3 px-6 pt-5 pb-4">
        <p className="w-fit max-w-[80%] rounded-2xl rounded-bl-md bg-muted px-3.5 py-2 text-base">
          {copy.question}
        </p>
        <div className="relative mt-6">
          <span
            role="status"
            className={cn(
              "absolute -top-9 left-1/2 flex h-7 -translate-x-1/2 items-center gap-2 rounded-full bg-foreground px-3 text-xs font-medium text-background transition-[opacity,translate] duration-180 ease-out-soft",
              held ? "opacity-100" : "translate-y-2 opacity-0",
            )}
          >
            {held ? (
              <>
                <span
                  aria-hidden="true"
                  className="size-1.5 animate-pulse-dot rounded-full bg-current"
                />
                {copy.listening}
              </>
            ) : null}
          </span>
          <textarea
            rows={1}
            aria-label={copy.field}
            placeholder={copy.field}
            value={text}
            onChange={(event) => {
              setTyping(null);
              setText(event.target.value);
            }}
            className="block h-11 w-full resize-none rounded-xl border border-input bg-background px-3.5 py-2.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-focus"
          />
        </div>
      </div>
      <div className="flex flex-col items-center gap-3 border-t bg-muted/40 px-6 pt-5 pb-4">
        <button
          type="button"
          data-tour-try
          aria-label={shortcutKeys(shortcut).join("+")}
          className="flex touch-none gap-2.5 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-focus"
          {...handlers}
        >
          {shortcutKeys(shortcut).map((key) => (
            <kbd
              key={key}
              className={cn(
                "flex h-13 min-w-24 flex-col items-start justify-between rounded-xl border px-3 py-2 font-sans text-xs font-medium transition-[translate,background-color,border-color,color,box-shadow] duration-120 select-none",
                held
                  ? "translate-y-0.5 border-primary bg-primary text-primary-foreground"
                  : "bg-card text-muted-foreground shadow-[0_3px_0_var(--border)] hover:text-foreground",
              )}
            >
              <span aria-hidden="true" className="text-sm/none">
                {SYMBOLS[key.split(" ").at(-1) ?? ""]}
              </span>
              {key}
            </kbd>
          ))}
        </button>
        <div className="flex w-full items-center justify-between gap-4 text-xs text-muted-foreground">
          <p>
            {enabled
              ? allowed
                ? copy.ready
                : copy.blocked
              : listens
                ? copy.hold
                : copy.holdHere}
          </p>
          <label className="flex shrink-0 items-center gap-2.5 text-sm font-medium text-foreground">
            {copy.turnOn}
            <Switch checked={enabled} onCheckedChange={onEnabledChange} />
          </label>
        </div>
      </div>
    </Stage>
  );
}
