import type { AppSettings } from "@/lib/types";

export function confirmSaveRootDisabledReason(
  settings: Pick<AppSettings, "save_root">,
): string | null {
  return settings.save_root.trim() ? null : "Enter a save folder first";
}

/** The folder window spells out the home folder that settings shorten to `~`. */
export function isSameFolder(a: string, b: string): boolean {
  const key = (path: string) =>
    path
      .trim()
      .replace(/^\/Users\/(?!Shared(?:\/|$))[^/]+(?=\/|$)/, "~")
      .replace(/\/+$/, "");
  return key(a) === key(b);
}

export function formatChunkDuration(value: number): string {
  return value % 60_000 === 0
    ? `${value / 60_000} min`
    : `${Math.round(value / 1_000)} sec`;
}
