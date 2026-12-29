/**
 * Returns `next` with every part that equals `previous` replaced by the
 * previous object, or `previous` itself when nothing changed. Polled JSON then
 * keeps its identity, and only screens whose data changed render again.
 */
export function reconcile<T>(previous: T, next: T): T {
  if (Object.is(previous, next)) return previous;
  if (Array.isArray(previous) && Array.isArray(next)) {
    let same = previous.length === next.length;
    const merged = next.map((value, index) => {
      const shared = reconcile(previous[index], value);
      if (shared !== previous[index]) same = false;
      return shared;
    });
    return (same ? previous : merged) as T;
  }
  if (isRecord(previous) && isRecord(next)) {
    const keys = Object.keys(next);
    let same = keys.length === Object.keys(previous).length;
    const merged: Record<string, unknown> = {};
    for (const key of keys) {
      merged[key] = reconcile(previous[key], next[key]);
      if (merged[key] !== previous[key] || !(key in previous)) same = false;
    }
    return (same ? previous : merged) as T;
  }
  return next;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
