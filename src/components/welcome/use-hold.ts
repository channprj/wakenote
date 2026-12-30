import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

/** A quick click lasts this long too, so it shows what a real press does. */
const SHORTEST_MS = 900;

/**
 * A control that works while it is held: with the pointer, Space or Enter.
 * `onEnd` runs once after each hold.
 */
export function useHold(onEnd: () => void) {
  const [held, setHeld] = useState(false);
  const since = useRef<number | null>(null);
  const ending = useRef(0);
  const end = useRef(onEnd);
  end.current = onEnd;

  const start = useCallback(() => {
    if (since.current !== null) return;
    window.clearTimeout(ending.current);
    since.current = performance.now();
    setHeld(true);
  }, []);
  const stop = useCallback(() => {
    if (since.current === null) return;
    const rest = SHORTEST_MS - (performance.now() - since.current);
    since.current = null;
    ending.current = window.setTimeout(
      () => {
        setHeld(false);
        end.current();
      },
      Math.max(0, rest),
    );
  }, []);

  useEffect(() => {
    const events = ["pointerup", "pointercancel", "blur"] as const;
    for (const event of events) window.addEventListener(event, stop);
    return () => {
      for (const event of events) window.removeEventListener(event, stop);
      window.clearTimeout(ending.current);
    };
  }, [stop]);

  const onKey = (action: () => void) => (event: KeyboardEvent) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    if (!event.repeat) action();
  };
  return {
    held,
    start,
    stop,
    handlers: {
      onPointerDown: (event: PointerEvent) => {
        if (event.button === 0) start();
      },
      onKeyDown: onKey(start),
      onKeyUp: onKey(stop),
      onBlur: stop,
      // VoiceOver presses a button without a pointer or a key.
      onClick: (event: MouseEvent) => {
        if (event.detail > 0) return;
        start();
        stop();
      },
    },
  };
}
