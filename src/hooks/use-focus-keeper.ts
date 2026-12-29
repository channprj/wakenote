import { useEffect } from "react";

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** Layers in front of the page. They hold focus only until they close. */
const LAYER =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

/** Where to start on a whole page or sidebar that took another one's place. */
const START = '[data-slot="page-body"], [data-active="true"]';

interface Place {
  element: HTMLElement;
  /** Its position among the controls of its row. */
  position: number;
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
  return { element, position: Math.max(0, position), path };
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
 * Keeps the keyboard's place in the app. When the focused control disappears,
 * such as a row that was hidden, or when a dialog closes, the browser drops
 * focus and Tab starts over. This moves it to what is there instead: the control
 * that opened the dialog, the next row, or the new page.
 */
export function useFocusKeeper() {
  useEffect(() => {
    let place: Place | null = null;
    const isLost = () =>
      !document.activeElement || document.activeElement === document.body;

    const remember = ({ target }: FocusEvent) => {
      if (target instanceof HTMLElement && !target.closest(LAYER)) {
        place = placeOf(target);
      }
    };
    const forget = ({ target, relatedTarget }: FocusEvent) => {
      if (relatedTarget || !(target instanceof HTMLElement)) return;
      // Some browsers report a removed control as blurred. Only a control that
      // is still usable was left on purpose, for example by a click on text.
      queueMicrotask(() => {
        if (isLost() && target.isConnected && !target.matches(":disabled")) {
          place = null;
        }
      });
    };
    const restore = () => {
      if (!place || !isLost()) return;
      const { element } = place;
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
