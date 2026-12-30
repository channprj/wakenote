import { useEffect } from "react";

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

const DIALOG = '[role="dialog"], [role="alertdialog"]';

/** Layers in front of the page. They hold focus only until they close. */
export const LAYER = `${DIALOG}, [role="menu"], [role="listbox"]`;

/** Where to start on a whole page or sidebar that took another one's place. */
const PAGE = '[data-slot="page-body"]';
const START = `${PAGE}, [data-active="true"]`;

interface Place {
  element: HTMLElement;
  /** Its position among the controls of its row. */
  position: number;
  onPage: boolean;
  /** Every ancestor, with the child that led to the element. */
  path: { parent: Element; index: number }[];
}

function placeOf(element: HTMLElement): Place {
  const path: Place["path"] = [];
  for (
    let child: Element = element;
    child.parentElement;
    child = child.parentElement
  ) {
    const parent = child.parentElement;
    path.push({ parent, index: [...parent.children].indexOf(child) });
  }
  const row = element.closest("li, tr");
  const position = row
    ? [...row.querySelectorAll(FOCUSABLE)].indexOf(element)
    : 0;
  return {
    element,
    position: Math.max(0, position),
    onPage: element.closest(PAGE) !== null,
    path,
  };
}

function controlIn(container: Element | undefined, position: number) {
  if (!container) return null;
  if (container.matches(START)) return container as HTMLElement;
  const start = container.querySelector<HTMLElement>(START);
  if (start) return start;
  if (container.matches(FOCUSABLE)) return container as HTMLElement;
  const controls = container.querySelectorAll<HTMLElement>(FOCUSABLE);
  return controls[Math.min(position, controls.length - 1)] ?? null;
}

function openDialog(): Element | undefined {
  return [...document.querySelectorAll(DIALOG)]
    .filter((dialog) => dialog.getAttribute("data-state") !== "closed")
    .at(-1);
}

/** The control that took the place of one that is gone, or the one before it. */
function successor({ path, position }: Place): HTMLElement | null {
  for (const { parent, index } of path) {
    if (!parent.isConnected) continue;
    const next =
      controlIn(parent.children[index], position) ??
      controlIn(parent.children[index - 1], position);
    if (next) return next;
  }
  return null;
}

/**
 * Moves the keyboard into the page that a shortcut or ⌘K opened, so that Page
 * Down scrolls it and Space does not press the old menu item. A row that the
 * page focused itself, such as a found setting, keeps the focus.
 */
export function usePageFocus(visits: number) {
  useEffect(() => {
    if (visits === 0) return;
    // A closing dialog hands focus back to its opener in a task of its own.
    const timer = window.setTimeout(() => {
      const page = document.querySelector<HTMLElement>(PAGE);
      if (page?.contains(document.activeElement)) return;
      if (!document.querySelector(LAYER)) page?.focus({ preventScroll: true });
    });
    return () => window.clearTimeout(timer);
  }, [visits]);
}

/**
 * Keeps the keyboard's place in the app. When the focused control disappears,
 * such as a row that was hidden, or when a dialog closes, the browser drops
 * focus and Tab starts over. This moves it to what is there instead: the control
 * that opened the dialog, the next row, or the new page.
 */
export function useFocusKeeper() {
  useEffect(() => {
    // The first page takes the focus before this listens.
    const first = document.activeElement;
    let place =
      first instanceof HTMLElement && first !== document.body
        ? placeOf(first)
        : null;
    /** The control last used in each dialog. ⌘K can open over another one. */
    const inside = new WeakMap<Element, HTMLElement>();
    const isLost = () =>
      !document.activeElement || document.activeElement === document.body;

    const remember = ({ target }: FocusEvent) => {
      if (!(target instanceof HTMLElement)) return;
      const dialog = target.closest(DIALOG);
      if (dialog) inside.set(dialog, target);
      else if (!target.closest(LAYER)) place = placeOf(target);
    };
    const forget = ({ target, relatedTarget }: FocusEvent) => {
      if (relatedTarget || !(target instanceof HTMLElement)) return;
      // Some browsers report a removed control as blurred. Only a control that
      // is still usable was left on purpose, for example by a click on text.
      queueMicrotask(() => {
        if (isLost() && target.isConnected && !target.matches(":disabled")) {
          const dialog = target.closest(DIALOG);
          if (dialog) inside.delete(dialog);
          else place = null;
        }
      });
    };
    const restore = () => {
      if (!isLost()) return;
      const dialog = openDialog();
      if (dialog) {
        // The dialog itself takes over from a control that it removed.
        const last = inside.get(dialog);
        if (last?.isConnected && !last.matches(":disabled")) last.focus();
        return;
      }
      if (!place) return;
      const { element, onPage } = place;
      // The next page is still loading. Its arrival runs this again.
      if (onPage && !document.querySelector(PAGE)) return;
      // A control that is disabled while it works gets focus back afterwards.
      if (element.isConnected && element.matches(":disabled")) return;
      const next = element.isConnected ? element : successor(place);
      next?.focus({ preventScroll: true });
    };

    const observer = new MutationObserver(restore);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ["disabled"],
    });
    document.addEventListener("focusin", remember);
    document.addEventListener("focusout", forget);
    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", remember);
      document.removeEventListener("focusout", forget);
    };
  }, []);
}
