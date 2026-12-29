import { type RefObject, useEffect, useLayoutEffect } from "react";

/**
 * Keeps the row at the top of the view in place while rows above it arrive,
 * leave, or grow, and starts at the top when `scope` changes. WebKit has no
 * scroll anchoring of its own.
 */
export function useReadingAnchor(
  body: RefObject<HTMLElement | null>,
  list: RefObject<HTMLElement | null>,
  scope: string,
  hasRows: boolean,
) {
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [body, scope]);

  useEffect(() => {
    const scroller = body.current;
    const rows = list.current;
    if (!scroller || !rows || typeof ResizeObserver === "undefined") return;
    let anchor: { row: Element; top: number } | null = null;

    const remember = () => {
      anchor = null;
      if (scroller.scrollTop <= 0) return;
      const edge = scroller.getBoundingClientRect().top;
      let low = 0;
      let high = rows.children.length - 1;
      while (low < high) {
        const middle = (low + high) >> 1;
        const { bottom } = rows.children[middle].getBoundingClientRect();
        if (bottom > edge) high = middle;
        else low = middle + 1;
      }
      const row = rows.children[low];
      if (row) anchor = { row, top: row.getBoundingClientRect().top };
    };

    const observer = new ResizeObserver(() => {
      if (anchor?.row.isConnected) {
        const moved = anchor.row.getBoundingClientRect().top - anchor.top;
        if (Math.abs(moved) >= 1) scroller.scrollTop += moved;
      }
      remember();
    });
    observer.observe(rows);
    scroller.addEventListener("scroll", remember, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", remember);
    };
  }, [body, list, scope, hasRows]);
}
