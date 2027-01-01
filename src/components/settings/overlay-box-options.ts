import type { Text } from "@/i18n";
import type { OverlayBackgroundStyle } from "@/lib/types";

/** For the subtitles and the dictation bubble alike. */
export const BOX_STYLES = [
  { value: "translucent", label: "Translucent" },
  { value: "opaque", label: "Opaque" },
  { value: "glass", label: "Liquid Glass" },
] as const satisfies ReadonlyArray<{
  value: OverlayBackgroundStyle;
  label: Text;
}>;

export const OPACITY_NOTE = "For the translucent style." satisfies Text;
