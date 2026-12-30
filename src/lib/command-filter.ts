/** Separates a name from what only makes the entry unique. */
export const NAME_END = " › ";

/**
 * Ranks an entry of ⌘K or the settings search; 0 hides it. Every word typed has
 * to start a word of the name or the keywords. Korean and Japanese put words
 * together without spaces, so there any part of a word counts.
 */
export function commandFilter(
  value: string,
  search: string,
  keywords: readonly string[] = [],
): number {
  const query = search.trim().toLowerCase();
  const name = value.split(NAME_END)[0].toLowerCase();
  const other = keywords.join(" ").toLowerCase();
  const words = query.split(/\s+/);
  if (!words.every((word) => hasWord(name, word) || hasWord(other, word))) {
    return 0;
  }
  if (name === query) return 1;
  return words.every((word) => hasWord(name, word)) ? 0.8 : 0.4;
}

function hasWord(text: string, word: string): boolean {
  if (/[^\x00-\x7f]/.test(word)) return text.includes(word);
  if (startsWord(text, word)) return true;
  // "sounds" finds "sound"; its start alone would make "rounds" find "rounded".
  return /^[a-z]{4,}s$/.test(word) && startsWord(text, word.slice(0, -1), true);
}

function startsWord(text: string, word: string, whole = false): boolean {
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
    const end = at + word.length;
    if (
      !/[a-z0-9]/.test(text.charAt(at - 1)) &&
      !(whole && /[a-z0-9]/.test(text.charAt(end)))
    ) {
      return true;
    }
  }
  return false;
}
