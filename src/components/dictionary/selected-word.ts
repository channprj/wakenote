const EDGES = /^[\s.,!?…:;"'“”‘’()[\]]+|[\s.,!?…:;"'“”‘’()[\]]+$/g;
const LONGEST = 60;

/** The word or name selected in `area`, or "" for a passage or no selection. */
export function selectedWord(area: Element): string {
  const selection = window.getSelection();
  if (
    !selection ||
    selection.isCollapsed ||
    !area.contains(selection.anchorNode) ||
    !area.contains(selection.focusNode)
  ) {
    return "";
  }
  const word = selection.toString().replace(EDGES, "");
  // A comma would make two words of it.
  return word.length > LONGEST || /[\n,]/.test(word) ? "" : word;
}

/** How far beside its word a click may land, as on the comma after it. */
const NEAR = 8;

/** Selects and returns the word at a point, or "" when there is none. */
export function selectWordAt(area: Element, x: number, y: number): string {
  const selection = window.getSelection();
  const caret = document.caretRangeFromPoint?.(x, y);
  if (!selection || !caret || !area.contains(caret.startContainer)) return "";
  selection.collapse(caret.startContainer, caret.startOffset);
  selection.modify("move", "backward", "word");
  selection.modify("extend", "forward", "word");
  const word = selectedWord(area);
  const pointed =
    word !== "" &&
    [...selection.getRangeAt(0).getClientRects()].some(
      ({ left, right, top, bottom }) =>
        x >= left - NEAR && x <= right + NEAR && y >= top && y <= bottom,
    );
  return pointed ? word : "";
}
