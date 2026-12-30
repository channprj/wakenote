import {
  type RefObject,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

/** Rows a page takes on beyond its size before it is cut around the reader. */
const GROWTH = 100;

/** So many newer rows make the newest matter more than the place left. */
const FAR_BEHIND = 300;

/** Part of the list that is shown. Its first and last row hold it in place. */
interface Span {
  start: number;
  end: number;
  first?: string;
  last?: string;
  /** Items after the end. */
  below?: number;
}

/** Rows on screen, the one to hold first, and where they are in the content. */
interface Anchor {
  scrollTop: number;
  rows: { key: string; top: number }[];
  /** The first row had a menu or a dialog open. */
  held: boolean;
}

/** Enough to show the same rows at the same height another time. */
export interface ListPlace {
  list: string;
  span: Span;
  anchor: Anchor;
}

/**
 * One page of a list that new items keep changing. The page keeps its rows when
 * others come before them, and what is being read or aimed at stays at the same
 * height: the row with an open menu, else the one under the pointer, else the
 * first one on screen. Only a list at its very top shows new rows by moving.
 * The browser's own scroll anchoring, where there is one, knows neither.
 */
export function useSteadyList<Item>({
  body,
  attribute,
  items,
  keyOf,
  pageSize,
  list,
  held,
  startsAtTop = false,
  initialPlace = null,
}: {
  /** The scrolling element. */
  body: RefObject<HTMLElement | null>;
  /** Carries the key on every row that can hold its place. */
  attribute: "data-path" | "data-job-id";
  items: readonly Item[];
  /** Must keep its identity. */
  keyOf: (item: Item) => string;
  pageSize: number;
  /** Names the list. Another one starts at its first page. */
  list: string;
  /** Key of the row whose menu or dialog is open. */
  held: string | null;
  /** Another list or page scrolls to the top. */
  startsAtTop?: boolean;
  initialPlace?: ListPlace | null;
}) {
  const [asked, setAsked] = useState({
    list,
    start: 0,
    end: pageSize,
    turn: 0,
  });
  const { turn } = asked;
  const shown = useRef<{ list: string; turn: number; span: Span } | null>(null);
  /** The place to return to, until its rows are there. */
  const returning = useRef(initialPlace);
  const anchor = useRef<Anchor | null>(null);
  const latestHeld = useRef(held);

  const span = useMemo(() => {
    let from: Span = { start: 0, end: pageSize };
    let reader = anchor.current;
    const answered = (shown.current?.turn ?? 0) === turn;
    if (!answered && asked.list === list) {
      from = asked;
    } else if (answered && shown.current?.list === list) {
      from = shown.current.span;
    } else if (returning.current?.list === list) {
      const key = readingKey(returning.current.anchor);
      if (
        returning.current.span.start === 0 &&
        items.findIndex((item) => keyOf(item) === key) > FAR_BEHIND
      ) {
        returning.current = null;
      } else {
        from = returning.current.span;
        reader = returning.current.anchor;
      }
    }
    return follow(from, items, keyOf, pageSize, readingKey(reader));
  }, [asked, items, keyOf, list, pageSize, turn]);
  const { start, end } = span;

  const pointed = useRef<string | null>(null);
  const [{ settle, remember }] = useState(() => {
    const keyOfRow = (row: Element) => row.getAttribute(attribute) as string;
    const contentTop = (row: Element, scroller: HTMLElement) =>
      // The page moves a little while it fades in; `offsetTop` leaves that out.
      row.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top +
      scroller.scrollTop +
      scroller.offsetTop;

    /** What rounding left of the last correction, for the next one to add. */
    let rest = 0;

    const remember = () => {
      const scroller = body.current;
      if (!scroller) return;
      const view = scroller.getBoundingClientRect();
      const all = scroller.querySelectorAll(`[${attribute}]`);
      let low = 0;
      let high = all.length;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (all[middle].getBoundingClientRect().bottom > view.top) {
          high = middle;
        } else low = middle + 1;
      }
      const rows: Anchor["rows"] = [];
      for (; low < all.length; low += 1) {
        const row = all[low];
        if (row.getBoundingClientRect().top >= view.bottom) break;
        rows.push({
          key: keyOfRow(row),
          top: contentTop(row, scroller) - rest,
        });
      }
      const find = (key: string | null) =>
        rows.findIndex((row) => row.key === key);
      const menu = find(latestHeld.current);
      const best = Math.max(0, menu >= 0 ? menu : find(pointed.current));
      anchor.current = {
        scrollTop: scroller.scrollTop,
        // When the row itself goes, those above it stay, then those below.
        rows: [...rows.slice(0, best + 1).reverse(), ...rows.slice(best + 1)],
        held: menu >= 0,
      };
    };

    /** Takes back what a change above the held row moved it by. */
    const settle = (returns = false) => {
      const scroller = body.current;
      const known = anchor.current;
      rest = 0;
      if (scroller && known) {
        const before = scroller.scrollTop;
        // A list that became shorter can have cut the position at its end.
        const cut =
          before < known.scrollTop &&
          before >= scroller.scrollHeight - scroller.clientHeight - 1;
        const from = returns || cut ? known.scrollTop : before;
        let moved = 0;
        let stays = returns || from > 0 || latestHeld.current !== null;
        for (const [index, { key, top }] of known.rows.entries()) {
          const row = scroller.querySelector(
            `[${attribute}=${JSON.stringify(key)}]`,
          );
          if (!row) continue;
          moved = contentTop(row, scroller) - top;
          // At the top new rows push the others down, but not the one whose
          // menu has just closed out of sight.
          stays ||=
            known.held &&
            index === 0 &&
            row.getBoundingClientRect().bottom >
              scroller.getBoundingClientRect().bottom;
          break;
        }
        if (stays) {
          if (from !== before) scroller.scrollTop = from + moved;
          // Setting `scrollTop` would drop part of a scroll that is under way.
          else if (Math.abs(moved) >= 1) scroller.scrollBy(0, moved);
          rest = from + moved - scroller.scrollTop;
          if (Math.abs(rest) >= 1) rest = 0;
        }
      }
      remember();
    };
    return { settle, remember };
  });

  const settled = useRef<{ list: string; turn: number } | null>(null);
  useLayoutEffect(() => {
    const scroller = body.current;
    if (!scroller) return;
    latestHeld.current = held;
    const same =
      settled.current?.list === list && settled.current.turn === turn;
    settled.current = { list, turn };
    if (!same) {
      anchor.current = null;
      if (startsAtTop) scroller.scrollTop = 0;
    }
    const place = returning.current;
    if (scroller.querySelector(`[${attribute}]`)) {
      const page = items.slice(start, end);
      shown.current = {
        list,
        turn,
        span: {
          start,
          end,
          ...ends(page, keyOf),
          below: Math.max(0, items.length - end),
        },
      };
      returning.current = null;
      if (place?.list === list && place.anchor.scrollTop > 0) {
        anchor.current = place.anchor;
        settle(true);
        return;
      }
    }
    settle();
  });

  useLayoutEffect(() => {
    const scroller = body.current;
    if (!scroller) return;
    // A second correction by the browser would overshoot.
    scroller.style.setProperty("overflow-anchor", "none");
    const point = ({ target }: PointerEvent) => {
      const row = (target as Element).closest(`[${attribute}]`);
      const key = row?.getAttribute(attribute) ?? null;
      if (key === pointed.current) return;
      pointed.current = key;
      remember();
    };
    const leave = () => {
      pointed.current = null;
      remember();
    };
    scroller.addEventListener("scroll", remember, { passive: true });
    scroller.addEventListener("pointerover", point);
    scroller.addEventListener("pointerleave", leave);
    // Rows also grow by themselves, and the toolbar above them does.
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => settle());
    observer?.observe(scroller);
    if (scroller.firstElementChild) {
      observer?.observe(scroller.firstElementChild);
    }
    return () => {
      scroller.removeEventListener("scroll", remember);
      scroller.removeEventListener("pointerover", point);
      scroller.removeEventListener("pointerleave", leave);
      observer?.disconnect();
    };
  }, [attribute, body, remember, settle]);

  const show = useCallback(
    (start: number, end: number) =>
      setAsked((last) => ({ list, start, end, turn: last.turn + 1 })),
    [list],
  );
  // A page that new rows have moved starts between two multiples of its size.
  const before = start > 0 ? Math.max(1, Math.round(start / pageSize)) : 0;
  const total = items.length;
  return {
    items: useMemo(() => items.slice(start, end), [items, start, end]),
    page: before + 1,
    pageCount: before + 1 + Math.ceil(Math.max(0, total - end) / pageSize),
    start: total === 0 ? 0 : start + 1,
    end: Math.min(end, total),
    total,
    /** Changes when the reader turns the page. */
    turn,
    turnPage(direction: 1 | -1) {
      if (direction > 0) show(end, end + pageSize);
      else if (before > 1) show(start - pageSize, start);
      else show(0, start);
    },
    showItem(index: number) {
      const first = Math.floor(index / pageSize) * pageSize;
      show(first, first + pageSize);
    },
    /** For the next time the page opens. */
    place(): ListPlace | null {
      if (returning.current) return returning.current;
      return shown.current && anchor.current
        ? { list, span: shown.current.span, anchor: anchor.current }
        : null;
    },
  };
}

function ends<Item>(page: readonly Item[], keyOf: (item: Item) => string) {
  if (page.length === 0) return {};
  return { first: keyOf(page[0]), last: keyOf(page[page.length - 1]) };
}

/** The value from before `held`, so nothing changes under an open menu. */
export function useHeldValue<Value>(value: Value, held: boolean): Value {
  const kept = useRef(value);
  useLayoutEffect(() => {
    if (!held) kept.current = value;
  });
  return held ? kept.current : value;
}

/** The row being read, or null while the list is at its top. */
function readingKey(anchor: Anchor | null): string | null {
  if (!anchor || (anchor.scrollTop <= 0 && !anchor.held)) return null;
  return anchor.rows[0]?.key ?? null;
}

/** Where a page is after items came, went, or changed. */
function follow<Item>(
  span: Span,
  items: readonly Item[],
  keyOf: (item: Item) => string,
  size: number,
  reading: string | null,
): Span {
  const indexOf = (key: string) =>
    items.findIndex((item) => keyOf(item) === key);
  let { start } = span;
  if (start > 0 && span.first !== undefined) {
    const moved = indexOf(span.first);
    if (moved >= 0) start = moved;
  }
  if (start >= items.length) {
    start = Math.floor(Math.max(0, items.length - 1) / size) * size;
  }
  let end = span.first === undefined ? span.end : start + size;
  if ((start > 0 || reading !== null) && span.last !== undefined) {
    const last = indexOf(span.last);
    // When the last row is gone, the next one takes its place, so the page
    // keeps its height and the rows above stay.
    end =
      last >= 0
        ? Math.max(end, last + 1)
        : Math.max(
            end,
            start + span.end - span.start,
            items.length - (span.below ?? items.length),
          );
  }
  if (reading !== null && end - start > size + GROWTH) {
    const at = indexOf(reading);
    // The first page always begins with the first item. Nothing on it would
    // tell that there are others before the ones it shows.
    if (start > 0) start = Math.max(0, at - Math.floor(size / 2));
    end = Math.max(start + size, at + Math.ceil(size / 2));
  }
  return { start, end };
}
