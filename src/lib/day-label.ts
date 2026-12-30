/** Parts of a `YYYY-MM-DD` day for headings, such as "Today · Wed, Dec 30". */
export function dayLabel(
  day: string,
  todayDay: string,
): { title: string; detail: string | null } {
  const date = new Date(`${day}T12:00:00`);
  const today = new Date(`${todayDay}T12:00:00`);
  const full = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
  }).format(date);
  const daysAgo = Math.round((today.getTime() - date.getTime()) / 86_400_000);
  if (daysAgo === 0) return { title: "Today", detail: full };
  if (daysAgo === 1) return { title: "Yesterday", detail: full };
  return { title: full, detail: null };
}

/** The same day in little room: "Yesterday", "Dec 24", or "Dec 24, 2025". */
export function shortDay(day: string, todayDay: string): string {
  const { title, detail } = dayLabel(day, todayDay);
  if (detail) return title;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(day.slice(0, 4) === todayDay.slice(0, 4) ? {} : { year: "numeric" }),
  }).format(new Date(`${day}T12:00:00`));
}
