import { sizeCanvas } from "@/components/audio/canvas";

/** `live` follows the microphone, `busy` ripples, `still` stops drawing. */
export type MeterMode = "live" | "busy" | "still";

export interface LevelMeter {
  /** Starts on a canvas; use as a ref. Returns the cleanup. */
  attach: (canvas: HTMLCanvasElement | null) => (() => void) | undefined;
  /** Newest levels, 0 to 1. */
  push: (levels: number[]) => void;
  /** Changes the motion and picks up the canvas's current text color. */
  show: (mode: MeterMode) => void;
}

const BARS = 11;
const BAR_WIDTH = 3;
const GAP = 2;
export const METER_WIDTH = BARS * (BAR_WIDTH + GAP) - GAP;
export const METER_HEIGHT = 20;

/** Bars drop when the microphone has delivered nothing for this long. */
const STALE_MS = 250;
const RISE_MS = 35;
const FALL_MS = 110;
const RIPPLE_MS = 1_500;
const SETTLED = 0.004;

/** Room noise stays a dot and normal speech reaches most of the height. */
function barLevel(level: number, index: number): number {
  const loudness = Math.max(0, Math.min(1, (level - 0.2) / 0.6));
  const lens = 0.55 + 0.45 * Math.sin((Math.PI * (index + 0.5)) / BARS);
  return loudness * lens;
}

function rippleLevel(index: number, now: number): number {
  const crest = ((now % RIPPLE_MS) / RIPPLE_MS) * (BARS + 6) - 3;
  return 0.4 * Math.exp(-((index - crest) ** 2) / 3);
}

/**
 * Level bars on a canvas. A frame is requested only while something moves, so
 * a silent microphone and a hidden capsule cost nothing.
 */
export function createLevelMeter(): LevelMeter {
  let canvas: HTMLCanvasElement | null = null;
  let context: CanvasRenderingContext2D | null = null;
  let mode: MeterMode = "still";
  let color = "";
  let frame = 0;
  let lastFrameAt = 0;
  let heardAt = 0;
  let bars: number[] = [];
  let targets: number[] = [];
  // Asked for once: a query for every frame piles up until WebKit collects.
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");

  const rest = () => {
    bars = Array(BARS).fill(0);
    targets = Array(BARS).fill(0);
  };
  const schedule = () => {
    if (frame === 0 && context && mode !== "still") {
      frame = requestAnimationFrame(tick);
    }
  };
  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };

  const paint = () => {
    if (!canvas || !context) return;
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(METER_WIDTH * ratio)) {
      sizeCanvas(canvas, context);
    }
    context.clearRect(0, 0, METER_WIDTH, METER_HEIGHT);
    context.fillStyle = color;
    context.beginPath();
    bars.forEach((bar, index) => {
      const height = BAR_WIDTH + bar * (METER_HEIGHT - BAR_WIDTH);
      context?.roundRect(
        index * (BAR_WIDTH + GAP),
        (METER_HEIGHT - height) / 2,
        BAR_WIDTH,
        height,
        BAR_WIDTH / 2,
      );
    });
    context.fill();
  };

  function tick(now: number) {
    frame = 0;
    const still = reducedMotion?.matches ?? false;
    const elapsed = Math.min(50, Math.max(0, now - lastFrameAt));
    lastFrameAt = now;
    if (mode === "busy") {
      targets = targets.map((_, index) =>
        still ? 0 : rippleLevel(index, now),
      );
    } else if (now - heardAt > STALE_MS) {
      targets.fill(0);
    }

    let moving = targets.some((target) => target > SETTLED);
    bars = bars.map((bar, index) => {
      const distance = targets[index] - bar;
      if (still || Math.abs(distance) < SETTLED) return targets[index];
      moving = true;
      const response = distance > 0 ? RISE_MS : FALL_MS;
      return bar + distance * (1 - Math.exp(-elapsed / response));
    });
    paint();
    if (moving) schedule();
  }

  const redraw = () => {
    if (canvas) color = getComputedStyle(canvas).color;
    schedule();
  };

  return {
    attach(element) {
      canvas = element;
      context = element?.getContext("2d") ?? null;
      rest();
      redraw();
      return () => {
        stop();
        canvas = null;
        context = null;
      };
    },
    push(levels) {
      if (!canvas || mode !== "live" || levels.length === 0) return;
      heardAt = performance.now();
      canvas.dataset.hearing = "";
      targets = targets.map((_, index) => barLevel(levels[index] ?? 0, index));
      schedule();
    },
    show(next) {
      // A recording that follows another one waits for its own first sound.
      if (next === "live" && mode !== "live") {
        rest();
        delete canvas?.dataset.hearing;
      }
      mode = next;
      if (mode === "still") stop();
      redraw();
    },
  };
}
