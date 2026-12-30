import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { extendPathSelection } from "@/lib/transcript-reading";

const NONE: ReadonlySet<string> = new Set();

/**
 * Selected rows of the list. A click on a row, or a press in its margin, selects
 * or clears it. Dragging on from the margin paints the same over other rows, and
 * Shift extends from the last row. New rows can move a selected one to the next
 * page, so `paths` are those of the whole list and `pagePaths` the shown ones.
 * `scope` names the page the reader chose; another one starts empty.
 */
export function useRowSelection(
  paths: readonly string[],
  pagePaths: readonly string[],
  scope: string,
) {
  const [selected, setSelected] = useState(NONE);
  const anchor = useRef<string | null>(null);
  const painting = useRef<"select" | "clear" | null>(null);
  const latest = useRef({ paths, pagePaths, selected });
  latest.current = { paths, pagePaths, selected };

  const set = useCallback((path: string, on: boolean) => {
    setSelected((previous) => {
      if (previous.has(path) === on) return previous;
      const next = new Set(previous);
      if (on) next.add(path);
      else next.delete(path);
      return next;
    });
  }, []);

  const clear = useCallback(() => {
    anchor.current = null;
    setSelected(NONE);
  }, []);

  useEffect(clear, [clear, scope]);

  useEffect(() => {
    const stop = () => {
      painting.current = null;
    };
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, []);

  /** Handlers for rows. They keep their identity, so rows can be memoized. */
  const rows = useMemo(() => {
    /** Turns one row over, or adds every row since the last one. */
    const pick = (path: string, extend: boolean) => {
      const { paths, selected } = latest.current;
      if (extend) {
        const from = anchor.current;
        setSelected(extendPathSelection(paths, selected, from, path));
        if (!from || !paths.includes(from)) anchor.current = path;
        return;
      }
      anchor.current = path;
      set(path, !selected.has(path));
    };
    return {
      pick,
      press(path: string, extend: boolean) {
        if (!extend) {
          const on = !latest.current.selected.has(path);
          painting.current = on ? "select" : "clear";
        }
        pick(path, extend);
      },
      paint(path: string) {
        if (painting.current) set(path, painting.current === "select");
      },
      toggle(path: string, on: boolean) {
        anchor.current = path;
        set(path, on);
      },
    };
  }, [set]);

  /** Adds every row of the shown page. */
  const selectAll = useCallback(() => {
    const { pagePaths } = latest.current;
    anchor.current = pagePaths[0] ?? null;
    setSelected((previous) => new Set([...previous, ...pagePaths]));
  }, []);

  const remove = useCallback((removed: ReadonlySet<string>) => {
    setSelected(
      (previous) => new Set([...previous].filter((path) => !removed.has(path))),
    );
  }, []);

  return { selected, rows, selectAll, clear, remove };
}
