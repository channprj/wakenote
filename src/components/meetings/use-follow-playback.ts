import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

const SCROLL_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
]);

/** Brings text to the upper part of the page, where people read. */
export function scrollToRead(
  scroller: HTMLElement,
  target: Element | Range,
  behavior: ScrollBehavior = "smooth",
) {
  const top =
    target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  const height = scroller.clientHeight;
  if (top >= 24 && top <= height * 0.6) {
    // It may be on its way out with a scroll that has only begun.
    scroller.scrollTo?.({ top: scroller.scrollTop, behavior: "instant" });
    return;
  }
  const reducedMotion = window.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  scroller.scrollTo?.({
    top: scroller.scrollTop + top - height * 0.25,
    behavior: reducedMotion ? "auto" : behavior,
  });
}

/**
 * Keeps the line being played in view until the user scrolls. Scrolling is
 * read from the wheel, keys, and scroll bar, because a scroll event looks the
 * same when the page moved itself.
 */
export function useFollowPlayback({
  body,
  line,
  playing,
  initiallyFollowing,
}: {
  body: RefObject<HTMLElement | null>;
  line: number;
  playing: boolean;
  initiallyFollowing: boolean;
}) {
  const [following, setFollowing] = useState(initiallyFollowing);

  const reveal = useCallback(
    (selector: string) => {
      const scroller = body.current;
      const target = scroller?.querySelector(selector);
      if (!scroller || !target) return;
      scrollToRead(scroller, target);
    },
    [body],
  );

  /**
   * A line whose text was clicked. A long one starts above the page, and going
   * there would take the clicked words away.
   */
  const held = useRef(-1);
  const hold = useCallback((clicked: number) => {
    held.current = clicked;
  }, []);
  useEffect(() => {
    if (!following) held.current = -1;
    if (!playing || !following || line < 0 || line === held.current) return;
    reveal(`[data-line="${line}"]`);
  }, [following, line, playing, reveal]);

  useEffect(() => {
    const scroller = body.current;
    if (!scroller || !playing || !following) return;
    const stop = () => setFollowing(false);
    const onKey = (event: KeyboardEvent) => {
      const field = (event.target as Element | null)?.closest?.(
        "input, textarea, [role=slider], [role=menu]",
      );
      if (field) return;
      // On a button, Space presses it.
      const pages =
        event.key === " " && !(event.target as Element).closest?.("button");
      if (pages || SCROLL_KEYS.has(event.key)) stop();
    };
    const onPointer = (event: PointerEvent) => {
      // Only the scroll bar belongs to the scrolling element itself.
      if (event.target === scroller) stop();
    };
    scroller.addEventListener("wheel", stop, { passive: true });
    scroller.addEventListener("touchmove", stop, { passive: true });
    scroller.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      scroller.removeEventListener("wheel", stop);
      scroller.removeEventListener("touchmove", stop);
      scroller.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [body, following, playing]);

  return { following, setFollowing, reveal, hold };
}
