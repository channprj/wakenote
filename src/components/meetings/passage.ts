/**
 * Gives the keyboard to a part of the page without moving anything: Tab goes on
 * from there, and the scroll keys keep working, which a button would take over.
 */
export function focusPassage(passage: HTMLElement) {
  passage.tabIndex = -1;
  passage.style.outline = "none";
  passage.focus({ preventScroll: true });
}

/** The first of `selector` that starts in view, or the page when none does. */
export function passageInView(
  body: HTMLElement,
  selector: string,
): HTMLElement {
  const { top, bottom } = body.getBoundingClientRect();
  const topOf = (element: Element) => element.getBoundingClientRect().top;
  const passages = [...body.querySelectorAll<HTMLElement>(selector)];
  return (
    passages.find(
      (element) => topOf(element) >= top && topOf(element) <= bottom,
    ) ??
    passages.filter((element) => topOf(element) < top).at(-1) ??
    body
  );
}

/**
 * For a page that came back scrolled: Tab would jump to its first control.
 * Leaves the focus alone once something on the page has it.
 */
export function startInView(body: HTMLElement, selector: string) {
  if (body.scrollTop === 0) return;
  const passage = passageInView(body, selector);
  if (document.activeElement?.contains(passage)) focusPassage(passage);
}
