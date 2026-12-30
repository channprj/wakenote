import { useEffect, useRef } from "react";
import { sizeCanvas } from "@/components/audio/canvas";
import { cn } from "@/lib/utils";

const PITCH = 6;
const BAR = 4;
const COLUMN_MS = 60;
const REDUCED_MOTION_COLUMN_MS = 250;
/** Height of the line that speech has to cross. */
export const THRESHOLD = 0.32;

/** Loudness over time, made up: a quiet room, and speech while `speaking`. */
export function DemoWaveform({
  speaking,
  className,
}: {
  speaking: boolean;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const speakingRef = useRef(speaking);
  speakingRef.current = speaking;

  useEffect(() => {
    const canvas = canvasRef.current;
    const context =
      typeof CanvasRenderingContext2D === "undefined"
        ? null
        : canvas?.getContext("2d");
    if (!canvas || !context) return;
    const columnMs = window.matchMedia("(prefers-reduced-motion: reduce)")
      .matches
      ? REDUCED_MOTION_COLUMN_MS
      : COLUMN_MS;
    let size = sizeCanvas(canvas, context);
    let columns: { level: number; speech: boolean }[] = [];
    let smoothed = 0;
    let last = performance.now();
    let frame = 0;

    const push = (now: number) => {
      const speech = speakingRef.current;
      const syllables = 0.68 + 0.2 * Math.sin(now / 95) * Math.sin(now / 260);
      const target = speech
        ? syllables + 0.14 * (Math.random() - 0.5)
        : 0.06 + 0.1 * Math.random();
      smoothed += (target - smoothed) * (speech ? 0.6 : 0.5);
      columns.push({ level: smoothed, speech: smoothed > THRESHOLD });
      columns = columns.slice(-Math.ceil(size.width / PITCH) - 2);
    };
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      // A window that was hidden goes on from now.
      if (now - last > columnMs * 6) last = now - columnMs;
      while (now - last >= columnMs) {
        push(now);
        last += columnMs;
      }
      const style = getComputedStyle(canvas);
      const muted = style.getPropertyValue("--faint-foreground");
      const { width, height } = size;
      const shift =
        columnMs === COLUMN_MS ? ((now - last) / columnMs) * PITCH : 0;
      context.clearRect(0, 0, width, height);
      columns.forEach(({ level, speech }, index) => {
        const x = width - (columns.length - 1 - index) * PITCH - shift;
        const bar = Math.max(BAR, level * height);
        context.globalAlpha =
          (speech ? 1 : 0.45) * Math.min(1, Math.max(0, x / (width * 0.25)));
        context.fillStyle = speech ? style.color : muted;
        context.beginPath();
        context.roundRect(x, height - bar, BAR, bar, BAR / 2);
        context.fill();
      });
      context.globalAlpha = 1;
    };

    // The strip starts full of quiet, as if it had been running for a while.
    for (let index = 0; index < size.width / PITCH; index += 1) push(index);
    const resize = new ResizeObserver(() => {
      size = sizeCanvas(canvas, context);
    });
    resize.observe(canvas);
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={cn("block w-full text-primary", className)}
    />
  );
}
