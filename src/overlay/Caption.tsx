import type { CSSProperties } from "react";
import { boxAlpha, captionOutlineWidth, textOutline } from "@/lib/overlay-box";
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

function captionBackground(style: OverlayCaptionStyle): string {
  const alpha = boxAlpha(style.background_style, style.background_opacity);
  return `rgb(${rgbTriplet(style.background_color)} / ${alpha})`;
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
  const opacity = boxAlpha(style.background_style, style.background_opacity);
  return {
    maxWidth: `min(${clamp(style.max_width_px, 0, 1_600)}px, calc(100vw - 24px))`,
    minHeight: `min(${minHeight}px, calc(100vh - 16px))`,
    maxHeight: `min(${maxHeight}px, calc(100vh - 16px))`,
    padding: `${clamp(style.padding_vertical_px, 0, 64)}px ${clamp(style.padding_horizontal_px, 0, 64)}px`,
    borderWidth: `${clamp(style.border_width_px, 0, 8)}px`,
    borderColor: `rgb(${rgbTriplet(style.border_color)} / 0.16)`,
    borderRadius: `${clamp(style.border_radius_px, 0, 48)}px`,
    backgroundColor:
      style.background_style === "glass" ? undefined : captionBackground(style),
    // The window ends 8px above and below the caption.
    boxShadow: `0 2px 6px rgb(0 0 0 / ${0.34 * opacity})`,
    color: style.text_color,
    fontSize: `${clamp(style.font_size_px, 10, 48)}px`,
  };
}

/** The tint lies on the glass; under it, the glass would wash it out. */
function glassStyle(style: OverlayCaptionStyle): CSSProperties {
  return {
    inset: -clamp(style.border_width_px, 0, 8),
    backgroundColor: captionBackground(style),
    colorScheme: style.background_color === "#ffffff" ? "light" : "dark",
  };
}

function captionTextStyle(
  style: OverlayCaptionStyle,
): CSSProperties | undefined {
  const width = captionOutlineWidth(
    style.text_outline_width_px,
    clamp(style.font_size_px, 10, 48),
  );
  if (width === 0) return undefined;
  return {
    ...textOutline(width, style.text_outline_color),
    // Keeps the outline inside the clipped box.
    margin: -width,
    padding: width,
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
  const { style } = caption;
  return (
    <div
      className="overlay-caption"
      data-source={caption.source}
      data-status={caption.phase}
      data-position={caption.position}
      data-growing={growing ? "" : undefined}
      data-animation={style.animation}
      data-visibility={exiting ? "exiting" : "visible"}
      role="status"
      aria-live="polite"
      style={captionStyle(style)}
    >
      {style.background_style === "glass" ? (
        <span
          className="overlay-caption__glass overlay-glass"
          style={glassStyle(style)}
        />
      ) : null}
      <span className="overlay-caption__text" style={captionTextStyle(style)}>
        {caption.text}
      </span>
    </div>
  );
}
