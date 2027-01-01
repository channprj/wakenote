import type { CSSProperties } from "react";
import type { OverlayBackgroundStyle } from "./types";

/**
 * Keeps text on the system's glass above 4.5:1 in front of any page. The blur
 * that stands in for it has a second tint in `overlay.css`.
 */
const GLASS_TINT = 0.35;

/** How much the background color covers what is behind an overlay box. */
export function boxAlpha(
  style: OverlayBackgroundStyle,
  opacityPercent: number,
): number {
  if (style === "opaque") return 1;
  if (style === "glass") return GLASS_TINT;
  return Math.max(0, Math.min(100, Math.round(opacityPercent))) / 100;
}

/** A wider outline would cover the letters of the line above. */
export function captionOutlineWidth(widthPx: number, fontPx: number): number {
  return Math.max(0, Math.min(6, Math.round(widthPx), fontPx / 4));
}

/**
 * An outline around the letters. The letter covers the inner half of its
 * stroke, so the stroke is twice as wide as the outline.
 */
export function textOutline(widthPx: number, color: string): CSSProperties {
  return {
    WebkitTextStroke: `${widthPx * 2}px ${color}`,
    paintOrder: "stroke fill",
    strokeLinejoin: "round",
  };
}
