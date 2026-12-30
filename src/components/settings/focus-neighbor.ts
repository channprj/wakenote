/**
 * Call before the row of `button` is deleted. The returned function focuses the
 * `target` of the row that took its place, or of the one before it, and leaves
 * the page where it is. It returns false when no row is left.
 */
export function neighborFocus(
  button: HTMLElement,
  rows: string,
  target: string,
): () => boolean {
  const row = button.closest(rows);
  const list = row?.parentElement;
  if (!row || !list) return () => false;
  const index = [...list.children].indexOf(row);
  return () => {
    if (!list.isConnected) return false;
    // A slow save still shows the deleted row.
    const next = row.isConnected ? index + 1 : index;
    for (const at of [next, index - 1]) {
      const found = list.children[at]?.querySelector<HTMLElement>(target);
      if (found) {
        found.focus({ preventScroll: true });
        return true;
      }
    }
    return false;
  };
}
