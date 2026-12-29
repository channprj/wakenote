let endedAt = Number.NEGATIVE_INFINITY;

if (typeof window !== "undefined") {
  window.addEventListener(
    "compositionend",
    (event) => {
      endedAt = event.timeStamp;
    },
    true,
  );
}

/**
 * The key belongs to the input method, which is still building a word, such as
 * a Korean syllable. WebKit ends the word before it reports the key, so
 * `isComposing` alone is not enough there. It marks most such keys with 229.
 * Some input methods pass Escape on as itself, but it is still older than the
 * end of the word that it caused.
 */
export function isComposingKey(event: KeyboardEvent): boolean {
  return (
    event.isComposing ||
    event.keyCode === 229 ||
    (event.key === "Escape" && event.timeStamp <= endedAt)
  );
}
