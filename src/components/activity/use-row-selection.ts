import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isComposingKey } from "@/lib/composition";

const NONE: ReadonlySet<never> = new Set<never>();

/**
 * Checkbox selection for a list. `ids` are all rows an action may reach,
 * `visibleIds` the rows on screen in order, which Shift-click fills between.
 * Rows that leave `ids` stop counting by themselves.
 */
export function useRowSelection<Id extends string | number>(
  ids: readonly Id[],
  visibleIds: readonly Id[],
) {
  const [picked, setPicked] = useState<ReadonlySet<Id>>(NONE);
  const anchor = useRef<Id | null>(null);
  const visible = useRef(visibleIds);
  visible.current = visibleIds;
  const selectedIds = useMemo(
    () => ids.filter((id) => picked.has(id)),
    [ids, picked],
  );

  const toggle = useCallback((id: Id, extend: boolean) => {
    const from = extend && anchor.current !== null ? anchor.current : id;
    anchor.current = id;
    const order = visible.current;
    const [first, last] = [order.indexOf(from), order.indexOf(id)].sort(
      (left, right) => left - right,
    );
    const range = first < 0 || from === id ? [] : order.slice(first, last + 1);
    setPicked((current) => {
      const next = new Set(current);
      if (range.length > 0) for (const item of range) next.add(item);
      else if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);
  const clear = useCallback(() => {
    anchor.current = null;
    setPicked(NONE);
  }, []);
  const deselect = useCallback((removed: readonly Id[]) => {
    setPicked((current) => {
      const next = new Set(current);
      for (const id of removed) next.delete(id);
      return next;
    });
  }, []);
  const selectAll = useCallback(() => setPicked(new Set(ids)), [ids]);

  const active = selectedIds.length > 0;
  useEffect(() => {
    if (!active) return;
    const clearOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (isComposingKey(event) || event.repeat) return;
      clear();
    };
    window.addEventListener("keydown", clearOnEscape);
    return () => window.removeEventListener("keydown", clearOnEscape);
  }, [active, clear]);

  return { picked, selectedIds, toggle, clear, deselect, selectAll };
}
