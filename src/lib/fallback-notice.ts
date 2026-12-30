const NOTICE_INTERVAL_MS = 60 * 60 * 1_000;

/** An unreachable server fails on every sentence, so once an hour is enough. */
export function fallbackNoticeDue(
  shownAt: number | undefined,
  now: number,
): boolean {
  return shownAt === undefined || now - shownAt >= NOTICE_INTERVAL_MS;
}
