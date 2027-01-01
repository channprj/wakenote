import { useEffect, useRef } from "react";
import { t, type Text } from "@/i18n";
import { captionOutlineWidth, textOutline } from "@/lib/overlay-box";
import type { AppSettings } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DesktopBackdrop, exampleBox, withAlpha } from "./overlay-box-controls";

/** The text of the backend's on-screen preview. */
const SAMPLE_TEXT = "Subtitle preview · 자막 미리보기";

/**
 * A piece of the screen with a live caption on it at its real size. The caption
 * follows `.overlay-caption[data-growing]` in `src/overlay/overlay.css`.
 */
export function SubtitlePreviewStage({ settings }: { settings: AppSettings }) {
  const captionRef = useRef<HTMLDivElement>(null);
  const position = settings.floating_overlay_position;
  const outline = captionOutlineWidth(
    settings.subtitle_text_outline_width_px,
    settings.floating_overlay_font_size_px,
  );
  const animation = settings.subtitle_animation;
  // The overlay accepts the two heights in either order.
  const heights = [
    settings.subtitle_min_height_px,
    settings.subtitle_max_height_px,
  ];

  const shownAnimation = useRef(animation);
  useEffect(() => {
    if (shownAnimation.current === animation) return;
    shownAnimation.current = animation;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    if (animation === "instant") return;
    const from =
      animation === "fade"
        ? { opacity: 0 }
        : { opacity: 0, filter: "blur(8px)", transform: "scale(0.985)" };
    captionRef.current?.animate?.([from, {}], {
      duration: animation === "fade" ? 180 : 240,
      easing: "ease-out",
    });
  }, [animation]);

  return (
    <div
      role="img"
      aria-label={t("Subtitle example at its real size, {position}", {
        position: t(POSITION_LABEL[position]),
      })}
      className={cn(
        "relative flex h-48 overflow-hidden rounded-xl bg-muted p-4 ring-1 ring-border [@media(max-height:760px)]:h-40",
        position.startsWith("bottom") ? "items-end" : "items-start",
        position.endsWith("left")
          ? "justify-start"
          : position.endsWith("right")
            ? "justify-end"
            : "justify-center",
      )}
    >
      <DesktopBackdrop />
      <div
        ref={captionRef}
        data-slot="subtitle-sample"
        className="relative flex w-full items-start justify-start shadow-pop"
        style={{
          boxSizing: "border-box",
          maxWidth: `min(${settings.subtitle_max_width_px}px, 100%)`,
          minHeight: `min(${Math.min(...heights)}px, 100%)`,
          maxHeight: `min(${Math.max(...heights)}px, 100%)`,
          padding: `${settings.subtitle_padding_vertical_px}px ${settings.subtitle_padding_horizontal_px}px`,
          borderRadius: settings.subtitle_border_radius_px,
          border: `${settings.subtitle_border_width_px}px solid ${withAlpha(settings.subtitle_border_color, 16)}`,
          ...exampleBox(
            settings.subtitle_background_style,
            settings.floating_overlay_background_color,
            settings.floating_overlay_background_opacity,
          ),
        }}
      >
        <span
          className="block overflow-hidden text-start break-keep overflow-wrap-anywhere"
          style={{
            color: settings.floating_overlay_text_color,
            fontSize: settings.floating_overlay_font_size_px,
            fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif",
            fontWeight: 650,
            lineHeight: 1.25,
            maxHeight: "3.75em",
            filter:
              "drop-shadow(0 1px 1px rgb(0 0 0 / 0.8)) drop-shadow(0 0 9px rgb(0 0 0 / 0.5))",
            ...(outline > 0 && {
              ...textOutline(outline, settings.subtitle_text_outline_color),
              boxSizing: "content-box",
              margin: -outline,
              padding: outline,
            }),
          }}
        >
          {SAMPLE_TEXT}
        </span>
      </div>
    </div>
  );
}

export const POSITION_LABEL = {
  off: "Top center",
  top_left: "Top left",
  top: "Top center",
  top_right: "Top right",
  bottom_left: "Bottom left",
  bottom: "Bottom center",
  bottom_right: "Bottom right",
} as const satisfies Record<AppSettings["floating_overlay_position"], Text>;
