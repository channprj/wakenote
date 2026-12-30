import { type RefObject, useLayoutEffect } from "react";

const kept = new Map<string, number>();

/**
 * Brings a page back to where it was scrolled when it was last open. The
 * positions last as long as the app runs. `ready` waits for content that is
 * still loading, because an empty page cannot scroll.
 */
export function useKeptScroll(
  body: RefObject<HTMLElement | null>,
  key: string,
  ready = true,
) {
  // Read before the page leaves the document, where it has no scroll position.
  useLayoutEffect(() => {
    const element = body.current;
    if (!element || !ready) return;
    const top = kept.get(key);
    if (top) element.scrollTop = top;
    return () => {
      kept.set(key, element.scrollTop);
    };
  }, [body, key, ready]);
}

/** Opens the page at its top the next time. */
export function forgetScroll(key: string) {
  kept.delete(key);
}
