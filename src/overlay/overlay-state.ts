import type { OverlayBackgroundStyle } from "@/lib/types";

export type OverlayCaptionPhase = "idle" | "partial" | "refining" | "final";
export type OverlayCaptionSource =
  "live_transcription" | "dictation" | "preview";
export type FloatingOverlayPosition =
  | "off"
  | "top_left"
  | "top"
  | "top_right"
  | "bottom_left"
  | "bottom"
  | "bottom_right";
export type SubtitleAnimation = "instant" | "fade" | "dissolve";

export interface OverlayCaptionStyle {
  font_size_px: number;
  text_color: string;
  text_outline_width_px: number;
  text_outline_color: string;
  background_style: OverlayBackgroundStyle;
  background_color: string;
  background_opacity: number;
  animation: SubtitleAnimation;
  duration_seconds: number;
  padding_horizontal_px: number;
  padding_vertical_px: number;
  border_width_px: number;
  border_color: string;
  border_radius_px: number;
  max_width_px: number;
  min_height_px: number;
  max_height_px: number;
}

export interface OverlayCaptionSnapshot {
  generation: number;
  visible: boolean;
  source: OverlayCaptionSource;
  phase: OverlayCaptionPhase;
  chunk_id: number | null;
  audio_path: string | null;
  text: string;
  position: FloatingOverlayPosition;
  final_hold_ms: number | null;
  style: OverlayCaptionStyle;
}

export interface DictationOverlayStyle {
  text_outline_width_px: number;
  text_outline_color: string;
  background_style: OverlayBackgroundStyle;
  background_color: string;
  background_opacity: number;
}

/** `DICTATION_MAX_RECORDING_DURATION` in src-tauri/src/dictation.rs. */
export const DICTATION_LIMIT_SECONDS = 600;

const DICTATION_STATES = [
  "recording",
  "transcribing",
  "error",
  "notice",
] as const;

export interface DictationView {
  state: (typeof DICTATION_STATES)[number];
  message: string | null;
  style: DictationOverlayStyle;
  /** `performance.now()` when this recording began. */
  startedAt: number;
  /** Fading out; the capsule keeps its last content until it is gone. */
  leaving: boolean;
}

export interface OverlayState {
  caption: OverlayCaptionSnapshot;
  captionExiting: boolean;
  /** The text grew word by word, so its place on screen must not change. */
  captionGrowing: boolean;
  dictation: DictationView | null;
}

export type OverlayAction =
  | { type: "caption"; payload: unknown; hidden: boolean }
  | { type: "captionLeft" }
  | { type: "dictation"; payload: unknown; now: number }
  | { type: "dictationLeft" }
  | { type: "windowHidden" };

const DEFAULT_CAPTION_STYLE: OverlayCaptionStyle = {
  font_size_px: 24,
  text_color: "#ffffff",
  text_outline_width_px: 0,
  text_outline_color: "#000000",
  background_style: "translucent",
  background_color: "#000000",
  background_opacity: 82,
  animation: "fade",
  duration_seconds: 5,
  padding_horizontal_px: 18,
  padding_vertical_px: 14,
  border_width_px: 1,
  border_color: "#ffffff",
  border_radius_px: 8,
  max_width_px: 720,
  min_height_px: 58,
  max_height_px: 1_000,
};

const DEFAULT_DICTATION_STYLE: DictationOverlayStyle = {
  text_outline_width_px: 0,
  text_outline_color: "#000000",
  background_style: "translucent",
  background_color: "#000000",
  background_opacity: 88,
};

/** Rust hides the caption window after the same delays. */
const CAPTION_EXIT_MS: Record<SubtitleAnimation, number> = {
  instant: 0,
  fade: 180,
  dissolve: 240,
};

export function captionExitMs(style: OverlayCaptionStyle): number {
  return CAPTION_EXIT_MS[style.animation] ?? 0;
}

export function captionFromPayload(payload: unknown): OverlayCaptionSnapshot {
  const data = payload as Partial<OverlayCaptionSnapshot> | null;
  const source = data?.source;
  return {
    generation: 0,
    visible: false,
    phase: "idle",
    chunk_id: null,
    audio_path: null,
    text: "",
    position: "off",
    final_hold_ms: null,
    ...data,
    source:
      source === "dictation" || source === "preview"
        ? source
        : "live_transcription",
    style: { ...DEFAULT_CAPTION_STYLE, ...data?.style },
  };
}

export function levelsFromPayload(payload: unknown): number[] {
  const levels = (payload as { levels?: unknown } | null)?.levels;
  if (!Array.isArray(levels)) return [];
  return levels.map((level) =>
    typeof level === "number" && Number.isFinite(level)
      ? Math.max(0, Math.min(1, level))
      : 0,
  );
}

export function initialOverlayState(): OverlayState {
  return {
    caption: captionFromPayload(null),
    captionExiting: false,
    captionGrowing: false,
    dictation: null,
  };
}

/** The one thing the window shows. */
export function visibleLayer({
  caption,
  dictation,
}: OverlayState): "caption" | "dictation" | null {
  const hasCaption = caption.visible && Boolean(caption.text);
  if (!dictation) return hasCaption ? "caption" : null;
  // The window moves and resizes for a caption, so a capsule cannot finish
  // fading next to one.
  const givesWay =
    dictation.leaving ||
    (dictation.state === "transcribing" && caption.source === "dictation");
  return hasCaption && givesWay ? "caption" : "dictation";
}

function reduceDictation(
  state: OverlayState,
  payload: unknown,
  now: number,
): DictationView | null {
  const current = state.dictation;
  const data = payload as Partial<DictationView> | null;
  const next = DICTATION_STATES.find((known) => known === data?.state);
  if (!next) {
    return current && visibleLayer(state) === "dictation"
      ? { ...current, leaving: true }
      : null;
  }
  const continues = current?.state === "recording" && !current.leaving;
  return {
    state: next,
    message: typeof data?.message === "string" ? data.message : null,
    style: { ...DEFAULT_DICTATION_STYLE, ...data?.style },
    startedAt: continues ? current.startedAt : now,
    leaving: false,
  };
}

function withoutCaption(state: OverlayState): OverlayState {
  return {
    ...state,
    caption: { ...state.caption, visible: false },
    captionExiting: false,
  };
}

/** A final text counts as growing when it completes the words on screen. */
function captionGrows(
  { caption, captionGrowing }: OverlayState,
  next: OverlayCaptionSnapshot,
): boolean {
  if (next.phase !== "final") return true;
  return (
    captionGrowing &&
    caption.visible &&
    caption.source === next.source &&
    caption.chunk_id === next.chunk_id
  );
}

export function reduceOverlay(
  state: OverlayState,
  action: OverlayAction,
): OverlayState {
  switch (action.type) {
    case "caption": {
      const { caption } = state;
      if (!action.hidden) {
        const next = captionFromPayload(action.payload);
        return {
          ...state,
          caption: next,
          captionExiting: false,
          captionGrowing: captionGrows(state, next),
        };
      }
      return caption.visible && caption.text && captionExitMs(caption.style) > 0
        ? { ...state, captionExiting: true }
        : withoutCaption(state);
    }
    case "captionLeft":
      return withoutCaption(state);
    case "dictation": {
      const dictation = reduceDictation(state, action.payload, action.now);
      // Rust has just given the window the size of the bubble, so a subtitle
      // from before would be cut off. The next one brings its own size.
      const bubbleTakesOver =
        dictation?.leaving === false && state.caption.source === "dictation";
      return {
        ...(bubbleTakesOver ? withoutCaption(state) : state),
        dictation,
      };
    }
    case "dictationLeft":
      return { ...state, dictation: null };
    case "windowHidden": {
      // Nobody sees the rest of a fade, and whatever is still drawn would
      // flash the next time the window opens.
      const settled = state.captionExiting ? withoutCaption(state) : state;
      return settled.dictation?.leaving
        ? { ...settled, dictation: null }
        : settled;
    }
  }
}
