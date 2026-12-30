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
