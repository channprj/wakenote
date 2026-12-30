import type { MouseEvent } from "react";

/** Longer than opening takes, with the details loaded meanwhile. */
const FOLLOW_MS = 1000;
/** Between the row and the edge of what is visible. */
const EDGE = 8;

/**
 * Scrolls along while a row that someone opened grows, so that its details do
 * not end up below the window. A row taller than the page shows its beginning.
 * Any other input ends it.
 */
export function followOpening(control: Element) {
  const row = control.closest("li");
  const body = row?.closest('[data-slot="page-body"]');
  if (!row || !body || typeof ResizeObserver === "undefined") return;

  const follow = () => {
    const view = body.getBoundingClientRect();
    const bar = body.parentElement
      ?.querySelector('[data-slot="page-floating"]')
      ?.getBoundingClientRect().height;
    const { top, bottom } = row.getBoundingClientRect();
    const above = top - view.top - EDGE;
    const below = bottom - (view.bottom - (bar || EDGE));
    const move = above < 0 ? above : Math.min(above, Math.max(0, below));
    if (Math.abs(move) >= 1) body.scrollBy(0, move);
  };
  const observer = new ResizeObserver(follow);
  const inputs = new AbortController();
  const stop = () => {
    window.clearTimeout(timer);
    observer.disconnect();
    inputs.abort();
  };
  const timer = window.setTimeout(stop, FOLLOW_MS);
  observer.observe(row);
  // A row that closes above moves this one without changing its size.
  if (body.firstElementChild) observer.observe(body.firstElementChild);
  for (const input of ["wheel", "pointerdown", "keydown"]) {
    window.addEventListener(input, stop, {
      capture: true,
      passive: true,
      signal: inputs.signal,
    });
  }
}

/** Click on the button that opens and closes a row. */
export const toggleRow =
  (open: boolean, toggle: () => void) => (event: MouseEvent) => {
    // The row can leave the pointer while it opens, and the second click of a
    // double click would land on another one.
    if (event.detail > 1) return;
    if (!open) followOpening(event.currentTarget);
    toggle();
  };
