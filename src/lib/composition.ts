/** Longer than the gap between the two events, shorter than two key presses. */
const SAME_KEY_MS = 100;

let endedAt = Number.NEGATIVE_INFINITY;

if (typeof window !== "undefined") {
  window.addEventListener(
    "compositionend",
    () => {
      endedAt = performance.now();
    },
    true,
  );
}

/**
 * The key belongs to the input method, which is still building a word, such as
 * a Korean syllable. WebKit ends the word before it reports the key, so
 * `isComposing` alone is not enough there. It marks most such keys with 229,
 * but some input methods pass Escape on as itself.
 */
export function isComposingKey(event: KeyboardEvent): boolean {
  return (
    event.isComposing ||
    event.keyCode === 229 ||
    (event.key === "Escape" && performance.now() - endedAt < SAME_KEY_MS)
  );
}
