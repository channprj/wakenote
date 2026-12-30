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

/**
 * Plain properties rather than variables: every sentence makes a new caption,
 * and WebKit keeps the styles below each element that sets a variable inline.
 */
function captionStyle(style: OverlayCaptionStyle): CSSProperties {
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
  const opacity = clamp(style.background_opacity, 0, 100) / 100;
  return {
    maxWidth: `min(${clamp(style.max_width_px, 0, 1_600)}px, calc(100vw - 24px))`,
    minHeight: `min(${minHeight}px, calc(100vh - 16px))`,
    maxHeight: `min(${maxHeight}px, calc(100vh - 16px))`,
    padding: `${clamp(style.padding_vertical_px, 0, 64)}px ${clamp(style.padding_horizontal_px, 0, 64)}px`,
    borderWidth: `${clamp(style.border_width_px, 0, 8)}px`,
    borderColor: `rgb(${rgbTriplet(style.border_color)} / 0.16)`,
    borderRadius: `${clamp(style.border_radius_px, 0, 48)}px`,
    backgroundColor: `rgb(${rgbTriplet(style.background_color)} / ${opacity})`,
    // The window ends 8px above and below the caption.
    boxShadow: `0 2px 6px rgb(0 0 0 / ${0.34 * opacity})`,
    color: style.text_color,
    fontSize: `${clamp(style.font_size_px, 10, 48)}px`,
  };
}

export function Caption({
  caption,
  exiting,
  growing,
}: {
  caption: OverlayCaptionSnapshot;
  exiting: boolean;
  growing: boolean;
}) {
  return (
    <div
      className="overlay-caption"
      data-source={caption.source}
      data-status={caption.phase}
      data-position={caption.position}
      data-growing={growing ? "" : undefined}
      data-animation={caption.style.animation}
      data-visibility={exiting ? "exiting" : "visible"}
      role="status"
      aria-live="polite"
      style={captionStyle(caption.style)}
    >
      <span className="overlay-caption__text">{caption.text}</span>
    </div>
  );
}
