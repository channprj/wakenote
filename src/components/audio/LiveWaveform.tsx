import { useEffect, useRef } from "react";
import { dbfsToDisplay } from "@/lib/audio-player";
import { liveLevels, subscribeRecordingLevel } from "@/lib/live-levels";
import { cn } from "@/lib/utils";
import { sizeCanvas } from "./canvas";

export type LiveWaveformState = "idle" | "listening" | "recording";

const COLUMN_MS = 50;
const REDUCED_MOTION_COLUMN_MS = 250;
/** Room noise sits near -70 dBFS, so the listening bars start below it. */
const LISTENING_FLOOR_DBFS = -84;

interface Column {
  level: number;
  voiced: boolean;
}

/**
 * Scrolling microphone waveform. Quiet input draws muted bars; speech that is
 * being recorded draws accent bars. It paints on a canvas and stops its frame
 * loop once idle bars have settled, so a stopped microphone costs nothing.
 */
export function LiveWaveform({
  state,
  barWidth = 3,
  gap = 2,
  className,
}: {
  state: LiveWaveformState;
  barWidth?: number;
  gap?: number;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state);
  const wake = useRef<() => void>(() => {});

  useEffect(() => {
    stateRef.current = state;
    wake.current();
  }, [state]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context =
      typeof CanvasRenderingContext2D === "undefined"
        ? null
        : canvas?.getContext("2d");
    if (!canvas || !context) return;

    const pitch = barWidth + gap;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let size = sizeCanvas(canvas, context);
    let columns: Column[] = [];
    let heard = 0;
    let smoothed = 0;
    let lastColumnAt = 0;
    let frame = 0;

    const capacity = () => Math.ceil(size.width / pitch) + 2;
    const pushColumn = () => {
      const recording = stateRef.current === "recording";
      const target = recording
        ? heard
        : dbfsToDisplay(
            liveLevels()?.level.current_dbfs ?? -120,
            LISTENING_FLOOR_DBFS,
          ) * 0.55;
      heard *= 0.7;
      smoothed += (target - smoothed) * (target > smoothed ? 0.75 : 0.4);
      columns.push({ level: smoothed, voiced: recording });
      columns = columns.slice(-capacity());
    };

    const paint = (progress: number) => {
      const { width, height } = size;
      const style = getComputedStyle(canvas);
      const accent = style.color;
      const muted = style.getPropertyValue("--faint-foreground");
      const minimum = Math.min(barWidth, height);
      context.clearRect(0, 0, width, height);
      const count = capacity();
      for (let index = 0; index < count; index += 1) {
        const column = columns[columns.length - 1 - index];
        const x = width - barWidth - (index - 1 + progress) * pitch;
        if (x < -barWidth || x > width) continue;
        // Bars grow in at the right edge and fade out over the left third.
        const enter = index === 0 ? progress : 1;
        const fade = Math.min(1, Math.max(0, x / (width * 0.35)));
        const barHeight = Math.max(
          minimum,
          (column?.level ?? 0) * height * enter,
        );
        context.globalAlpha =
          (column?.voiced ? 1 : 0.5) * (0.12 + 0.88 * fade) * enter;
        context.fillStyle = column?.voiced ? accent : muted;
        context.beginPath();
        context.roundRect(
          x,
          (height - barHeight) / 2,
          barWidth,
          barHeight,
          barWidth / 2,
        );
        context.fill();
      }
      context.globalAlpha = 1;
    };

    const tick = (now: number) => {
      frame = 0;
      const active = stateRef.current !== "idle";
      const columnMs = reducedMotion.matches
        ? REDUCED_MOTION_COLUMN_MS
        : COLUMN_MS;
      if (active) {
        // After a hidden window or a late frame, continue from now instead of
        // replaying the missed columns.
        if (now - lastColumnAt > columnMs * 6) lastColumnAt = now - columnMs;
        while (now - lastColumnAt >= columnMs) {
          pushColumn();
          lastColumnAt += columnMs;
        }
      } else {
        smoothed = 0;
        for (const column of columns) column.level *= 0.86;
        if (columns.every((column) => column.level < 0.01)) columns = [];
      }
      paint(
        active && !reducedMotion.matches ? (now - lastColumnAt) / columnMs : 1,
      );
      if (active || columns.length > 0) schedule();
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(tick);
    };

    const unsubscribe = subscribeRecordingLevel((level) => {
      heard = Math.max(heard, level);
    });
    const resize = new ResizeObserver(() => {
      size = sizeCanvas(canvas, context);
      schedule();
    });
    resize.observe(canvas);
    const theme = new MutationObserver(schedule);
    theme.observe(document.documentElement, {
      attributeFilter: ["data-theme", "data-accent"],
    });
    wake.current = schedule;
    schedule();

    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
      resize.disconnect();
      theme.disconnect();
      wake.current = () => {};
    };
  }, [barWidth, gap]);

  return (
    <canvas
      ref={canvasRef}
      data-slot="live-waveform"
      data-state={state}
      aria-hidden="true"
      className={cn("block h-24 w-full text-primary", className)}
    />
  );
}
