import {
  type RefObject,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { startInView } from "@/components/meetings/passage";

/** Rows a page takes on beyond its size before it is cut around the reader. */
const GROWTH = 100;

/** So many newer rows make the newest matter more than the place left. */
const FAR_BEHIND = 300;

/** What a click or a key acts on. Its row must not become another one. */
const CONTROL = "button, a, input, [data-control]";

/** Long enough to get from one control to the next. */
const RELEASE_MS = 500;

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
  /** The first row had a menu or a dialog open, or a control in use. */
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
 * first one on screen. Only a list at its very top shows new rows by moving, and
 * it waits while the pointer or the keyboard is on a control of a row.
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
  /** The pointer is on a control of that row. */
  const aimed = useRef(false);
  const [{ settle, remember, release, scrolled, restart, left }] = useState(
    () => {
      const keyOfRow = (row: Element) => row.getAttribute(attribute) as string;
      const contentTop = (row: Element, scroller: HTMLElement) =>
        // The page moves a little while it fades in; `offsetTop` leaves that out.
        row.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top +
        scroller.scrollTop +
        scroller.offsetTop;

      /** What rounding left of the last correction, for the next one to add. */
      let rest = 0;
      /** Where the list was scrolled to only to hold a row that began at the top. */
      let pushed: number | null = null;

      /** Key of the row whose control is about to be used. */
      const inUse = () => {
        const focused = document.activeElement;
        if (focused?.matches(CONTROL) && focused.matches(":focus-visible")) {
          const row = focused.closest(`[${attribute}]`);
          if (row && body.current?.contains(row)) return keyOfRow(row);
        }
        return aimed.current ? pointed.current : null;
      };

      /** Lets a list that is shorter than the page scroll to `top`. */
      const makeRoom = (top: number | null) => {
        const scroller = body.current;
        const content = scroller?.firstElementChild as HTMLElement | null;
        if (!scroller || !content) return;
        content.style.minHeight =
          top === null ? "" : `${scroller.clientHeight + top}px`;
      };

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
        const held = find(latestHeld.current ?? inUse());
        const best = Math.max(0, held >= 0 ? held : find(pointed.current));
        anchor.current = {
          scrollTop: scroller.scrollTop,
          // When the row itself goes, those above it stay, then those below.
          rows: [...rows.slice(0, best + 1).reverse(), ...rows.slice(best + 1)],
          held: held >= 0,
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
          const using =
            latestHeld.current === null && known.held && inUse() !== null;
          const atTop = from <= 0 || pushed !== null;
          const leaves =
            pushed !== null && !using && latestHeld.current === null;
          let stays =
            returns ||
            using ||
            latestHeld.current !== null ||
            (from > 0 && !leaves);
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
              row.getBoundingClientRect().bottom + (leaves ? before : 0) >
                scroller.getBoundingClientRect().bottom;
            break;
          }
          if (stays) {
            if (using && atTop && moved > 0) makeRoom(from + moved);
            if (from !== before) scroller.scrollTop = from + moved;
            // Setting `scrollTop` would drop part of a scroll that is under way.
            else if (Math.abs(moved) >= 1) scroller.scrollBy(0, moved);
            rest = from + moved - scroller.scrollTop;
            if (Math.abs(rest) >= 1) rest = 0;
            const top = scroller.scrollTop;
            const holds = using || (pushed !== null && !leaves);
            pushed = holds && atTop && !returns && top > 0 ? top : null;
          } else if (leaves) {
            pushed = null;
            makeRoom(null);
            scroller.scrollTop = 0;
          }
        }
        remember();
      };

      /** Follows a control that is in use no more. */
      const release = () => {
        remember();
        if (pushed !== null) settle();
      };

      const scrolled = () => {
        const top = body.current?.scrollTop ?? 0;
        if (top !== pushed) pushed = null;
        if (top <= 0) makeRoom(null);
        remember();
      };

      /** Another list came. */
      const restart = () => {
        anchor.current = null;
        pushed = null;
        makeRoom(null);
      };

      /** A list that was only pushed counts as one at its top. */
      const left = (): Anchor | null =>
        anchor.current && pushed !== null
          ? { ...anchor.current, scrollTop: 0, held: false }
          : anchor.current;
      return { settle, remember, release, scrolled, restart, left };
    },
  );

  const settled = useRef<{ list: string; turn: number } | null>(null);
  useLayoutEffect(() => {
    const scroller = body.current;
    if (!scroller) return;
    latestHeld.current = held;
    const same =
      settled.current?.list === list && settled.current.turn === turn;
    settled.current = { list, turn };
    if (!same) {
      restart();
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
        startInView(scroller, `[${attribute}]`);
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
    let timer = 0;
    const releaseSoon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(release, RELEASE_MS);
    };
    const pointAt = (key: string | null, control: boolean) => {
      if (key === pointed.current && control === aimed.current) return;
      if (aimed.current) releaseSoon();
      pointed.current = key;
      aimed.current = control;
      remember();
    };
    const point = ({ target }: PointerEvent) => {
      const element = target as Element;
      const row = element.closest(`[${attribute}]`);
      pointAt(
        row?.getAttribute(attribute) ?? null,
        row !== null && element.closest(CONTROL) !== null,
      );
    };
    const leave = () => pointAt(null, false);
    scroller.addEventListener("scroll", scrolled, { passive: true });
    scroller.addEventListener("pointerover", point);
    scroller.addEventListener("pointerleave", leave);
    scroller.addEventListener("focusin", remember);
    scroller.addEventListener("focusout", releaseSoon);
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
      window.clearTimeout(timer);
      scroller.removeEventListener("scroll", scrolled);
      scroller.removeEventListener("pointerover", point);
      scroller.removeEventListener("pointerleave", leave);
      scroller.removeEventListener("focusin", remember);
      scroller.removeEventListener("focusout", releaseSoon);
      observer?.disconnect();
    };
  }, [attribute, body, release, remember, scrolled, settle]);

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
      const anchor = left();
      return shown.current && anchor
        ? { list, span: shown.current.span, anchor }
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
