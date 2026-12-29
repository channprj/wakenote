import type { CSSProperties } from "react";
import type {
  OverlayCaptionSnapshot,
  OverlayCaptionStyle,
} from "./overlay-state";

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, Math.round(value)));
}

function rgbTriplet(hex: string): string {
  const match = hex.trim().match(/^#?([0-9a-fA-F]{6})$/);
  if (!match) return "0 0 0";
  const value = Number.parseInt(match[1], 16);
  return [value >> 16, (value >> 8) & 255, value & 255].join(" ");
}

function captionVariables(style: OverlayCaptionStyle): CSSProperties {
  const minHeight = clamp(
    Math.min(style.min_height_px, style.max_height_px),
    0,
    1_200,
  );
  const maxHeight = clamp(
    Math.max(style.min_height_px, style.max_height_px),
    minHeight,
    1_200,
  );
  return {
    "--overlay-caption-font-size": `${clamp(style.font_size_px, 10, 48)}px`,
    "--overlay-caption-text-color": style.text_color,
    "--overlay-caption-background-rgb": rgbTriplet(style.background_color),
    "--overlay-caption-background-alpha": `${clamp(style.background_opacity, 0, 100) / 100}`,
    "--overlay-caption-padding-horizontal": `${clamp(style.padding_horizontal_px, 0, 64)}px`,
    "--overlay-caption-padding-vertical": `${clamp(style.padding_vertical_px, 0, 64)}px`,
    "--overlay-caption-border-width": `${clamp(style.border_width_px, 0, 8)}px`,
    "--overlay-caption-border-rgb": rgbTriplet(style.border_color),
    "--overlay-caption-border-radius": `${clamp(style.border_radius_px, 0, 48)}px`,
    "--overlay-caption-max-width": `${clamp(style.max_width_px, 0, 1_600)}px`,
    "--overlay-caption-min-height": `${minHeight}px`,
    "--overlay-caption-max-height": `${maxHeight}px`,
  } as CSSProperties;
}

export function Caption({
  caption,
  exiting,
}: {
  caption: OverlayCaptionSnapshot;
  exiting: boolean;
}) {
  return (
    <div
      className="overlay-caption"
      data-source={caption.source}
      data-status={caption.phase}
      data-animation={caption.style.animation}
      data-visibility={exiting ? "exiting" : "visible"}
      role="status"
      aria-live="polite"
      style={captionVariables(caption.style)}
    >
      <span className="overlay-caption__text">{caption.text}</span>
    </div>
  );
}
