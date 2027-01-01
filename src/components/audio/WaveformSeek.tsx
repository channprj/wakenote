import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { amplitudeToDisplay } from "@/lib/audio-player";
import { formatClock } from "@/lib/meeting-progress";
import { displayWaveformPeaks, raiseQuietPeaks } from "@/lib/waveform";
import { cn } from "@/lib/utils";
import { sizeCanvas } from "./canvas";

const BAR_WIDTH = 2;
const PITCH = 4;
const STEP_SECONDS = 5;
const PAGE_SECONDS = 30;

/**
 * Seek slider drawn as the recording's waveform. Without peaks it is an even
 * line of dots, which still seeks.
 */
export function WaveformSeek({
  audio,
  peaks,
  duration,
  seconds,
  playing,
  onSeek,
  className,
}: {
  audio: HTMLAudioElement | null;
  peaks: readonly number[] | null;
  duration: number;
  /** Whole seconds, for assistive technology; the drawing reads the element. */
  seconds: number;
  playing: boolean;
  onSeek: (seconds: number) => void;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const repaint = useRef<() => void>(() => {});
  const [hover, setHover] = useState<number | null>(null);
  const disabled = !(duration > 0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context =
      typeof CanvasRenderingContext2D === "undefined"
        ? null
        : canvas?.getContext("2d");
    if (!canvas || !context) return;

    let size = sizeCanvas(canvas, context);
    let bars: number[] = [];
    let frame = 0;
    const measure = () => {
      size = sizeCanvas(canvas, context);
      const count = Math.max(
        1,
        Math.floor((size.width + PITCH - BAR_WIDTH) / PITCH),
      );
      const visible = peaks
        ? raiseQuietPeaks(displayWaveformPeaks([...peaks], count))
        : [];
      bars = Array.from({ length: count }, (_, index) =>
        amplitudeToDisplay(
          visible[Math.floor((index * visible.length) / count)] ?? 0,
        ),
      );
    };
    const paint = () => {
      frame = 0;
      const style = getComputedStyle(canvas);
      const rest = style.getPropertyValue("--input");
      const played =
        duration > 0 ? ((audio?.currentTime ?? 0) / duration) * size.width : 0;
      context.clearRect(0, 0, size.width, size.height);
      bars.forEach((level, index) => {
        const x = index * PITCH;
        // The waveform never fills the height, so quiet speech stays visible
        // and shouting does not touch the edges.
        const height = Math.max(BAR_WIDTH, level * level * size.height * 0.92);
        const fill = Math.min(1, Math.max(0, (played - x) / BAR_WIDTH));
        context.beginPath();
        context.roundRect(
          x,
          (size.height - height) / 2,
          BAR_WIDTH,
          height,
          BAR_WIDTH / 2,
        );
        context.fillStyle = fill > 0.5 ? style.color : rest;
        context.fill();
      });
      if (playing) schedule();
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(paint);
    };
    const resize = new ResizeObserver(() => {
      measure();
      schedule();
    });
    resize.observe(canvas);
    const theme = new MutationObserver(schedule);
    theme.observe(document.documentElement, {
      attributeFilter: ["data-theme", "data-accent"],
    });
    repaint.current = schedule;
    measure();
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      theme.disconnect();
      repaint.current = () => {};
    };
  }, [audio, duration, peaks, playing]);

  useEffect(() => repaint.current(), [seconds]);

  const ratioAt = (event: React.PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return 0;
    return Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
  };
  const seek = (target: number) => {
    onSeek(Math.min(duration, Math.max(0, target)));
    repaint.current();
  };

  return (
    <div
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={t("Playback position")}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration) || 0}
      aria-valuenow={seconds}
      aria-valuetext={t("{time} of {total}", {
        time: formatClock(seconds * 1000),
        total: formatClock(duration * 1000),
      })}
      aria-disabled={disabled}
      className={cn(
        "relative h-9 min-w-0 flex-1 touch-none rounded-md select-none",
        className,
      )}
      onPointerDown={(event) => {
        if (disabled || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        seek(ratioAt(event) * duration);
      }}
      onPointerMove={(event) => {
        if (disabled) return;
        const ratio = ratioAt(event);
        setHover(ratio);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          seek(ratio * duration);
        }
      }}
      onPointerLeave={() => setHover(null)}
      onKeyDown={(event) => {
        if (disabled) return;
        const now = audio?.currentTime ?? seconds;
        const target: Record<string, number> = {
          ArrowLeft: now - STEP_SECONDS,
          ArrowDown: now - STEP_SECONDS,
          ArrowRight: now + STEP_SECONDS,
          ArrowUp: now + STEP_SECONDS,
          PageDown: now - PAGE_SECONDS,
          PageUp: now + PAGE_SECONDS,
          Home: 0,
          End: duration,
        };
        if (!(event.key in target)) return;
        event.preventDefault();
        event.stopPropagation();
        seek(target[event.key]);
      }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="size-full text-primary"
      />
      {hover !== null ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-px bg-foreground/50"
          style={{ left: `${hover * 100}%` }}
        >
          <span className="absolute bottom-full left-1/2 -translate-x-1/2 rounded-[5px] bg-foreground px-1.5 text-2xs text-background tabular-nums">
            {formatClock(hover * duration * 1000)}
          </span>
        </span>
      ) : null}
    </div>
  );
}
