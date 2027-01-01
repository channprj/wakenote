import { type CSSProperties, useEffect, useRef } from "react";
import { type Text, translate } from "@/i18n";
import { boxAlpha } from "@/lib/overlay-box";
import type { OverlayBackgroundStyle } from "@/lib/types";
import { cn } from "@/lib/utils";
import { type Label, SettingRow } from "./settings-controls";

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

export function withAlpha(color: string, percent: number): string {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`;
}

/** Only the overlay window can draw real glass, so an example comes close. */
export function exampleBox(
  style: OverlayBackgroundStyle,
  color: string,
  opacityPercent: number,
): CSSProperties {
  const background = withAlpha(color, 100 * boxAlpha(style, opacityPercent));
  if (style !== "glass") return { background };
  return {
    background,
    backdropFilter: "blur(6px) saturate(1.6)",
    boxShadow:
      "inset 0 1px 1px rgb(255 255 255 / 0.45), inset 0 -1px 1px rgb(255 255 255 / 0.2), var(--shadow-pop)",
  };
}

/** Something behind an example, so its opacity can be judged. */
export function DesktopBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 bg-linear-to-br from-primary/30 via-info/15 to-transparent"
    >
      <div className="absolute inset-x-[12%] top-6 -bottom-6 overflow-hidden rounded-xl bg-card shadow-pop">
        <div className="flex h-7 items-center gap-1.5 border-b px-3">
          <span className="size-2 rounded-full bg-foreground/15" />
          <span className="size-2 rounded-full bg-foreground/15" />
          <span className="size-2 rounded-full bg-foreground/15" />
        </div>
        <div className="flex flex-col gap-2.5 p-5">
          {["w-2/5", "w-11/12", "w-4/5", "w-10/12", "w-3/5"].map((width) => (
            <span
              key={width}
              className={cn("h-2 rounded-full bg-foreground/12", width)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

const COLOR_SAVE_MS = 300;

/**
 * The color panel reports every movement of the pointer, so the color is saved
 * once it rests, or when the row goes away before that.
 */
export function ColorRow({
  label,
  disabled,
  value,
  onDraft,
  onSave,
}: {
  label: Label;
  disabled?: boolean;
  value: string;
  onDraft: (value: string) => void;
  onSave: (value: string) => void;
}) {
  const timer = useRef(0);
  const pending = useRef<string | null>(null);
  const flush = useRef(() => {});
  flush.current = () => {
    window.clearTimeout(timer.current);
    if (pending.current === null) return;
    const color = pending.current;
    pending.current = null;
    onSave(color);
  };
  useEffect(() => () => flush.current(), []);

  return (
    <SettingRow label={label} disabled={disabled}>
      <span className="text-sm text-muted-foreground uppercase tabular-nums">
        {value}
      </span>
      <input
        type="color"
        aria-label={translate(label)}
        value={value}
        disabled={disabled}
        className="h-7 w-10 rounded-md border border-input bg-card p-0.5 outline-none disabled:opacity-45 focus-visible:ring-3 focus-visible:ring-focus [&::-webkit-color-swatch]:rounded-[5px] [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
        onChange={(event) => {
          const color = event.currentTarget.value;
          onDraft(color);
          pending.current = color;
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(
            () => flush.current(),
            COLOR_SAVE_MS,
          );
        }}
        onBlur={() => flush.current()}
      />
    </SettingRow>
  );
}
