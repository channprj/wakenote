import type { DictionaryEntry } from "@/lib/types";

/** Spellings that share a key are the same to the Dictionary. */
export function dictionaryKey(value: string): string {
  return /^[\x00-\x7F]*$/.test(value) ? value.toLowerCase() : value;
}

export function nextDictionaryEntryId(entries: DictionaryEntry[]): string {
  const ids = new Set(entries.map((entry) => entry.id));
  let index = 1;
  while (ids.has(`dictionary-${index}`)) index += 1;
  return `dictionary-${index}`;
}

export function parseDictionaryAliases(value: string, term: string): string[] {
  const seen = new Set([dictionaryKey(term.trim())]);
  return value
    .split(",")
    .map((alias) => alias.trim())
    .filter((alias) => {
      const key = dictionaryKey(alias);
      if (!alias || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** Another entry that corrects one of the aliases of `entry` already. */
export function aliasOwner(
  entries: DictionaryEntry[],
  { id, aliases }: Pick<DictionaryEntry, "id" | "aliases">,
): { term: string; alias: string } | null {
  const keys = new Set(aliases.map(dictionaryKey));
  for (const other of entries) {
    if (other.id === id || !other.enabled) continue;
    const alias = other.aliases.find((item) => keys.has(dictionaryKey(item)));
    if (alias !== undefined) return { term: other.term, alias };
  }
  return null;
}

/**
 * The entries with `entry` changed or added. Only the first entry with an alias
 * corrects it, so the others give up those that `entry` has.
 */
export function withDictionaryEntry(
  entries: DictionaryEntry[],
  entry: DictionaryEntry,
): DictionaryEntry[] {
  const keys = new Set(entry.enabled ? entry.aliases.map(dictionaryKey) : []);
  const taken = (alias: string) => keys.has(dictionaryKey(alias));
  const next = entries.map((other) =>
    other.id === entry.id
      ? entry
      : other.enabled && other.aliases.some(taken)
        ? { ...other, aliases: other.aliases.filter((item) => !taken(item)) }
        : other,
  );
  return next.includes(entry) ? next : [...next, entry];
}
