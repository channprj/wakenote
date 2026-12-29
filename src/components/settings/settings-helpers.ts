import type { AppSettings } from "@/lib/types";

export function confirmSaveRootDisabledReason(
  settings: Pick<AppSettings, "save_root">,
): string | null {
  return settings.save_root.trim() ? null : "Enter a save folder first";
}

export function formatChunkDuration(value: number): string {
  return value % 60_000 === 0
    ? `${value / 60_000} min`
    : `${Math.round(value / 1_000)} sec`;
}
