import {
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  RotateCwIcon,
  Volume2Icon,
  VolumeOffIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import {
  audioPlaybackUrlFromPath,
  initialAudioPlaybackSource,
} from "@/lib/audio-playback";
import { formatClock } from "@/lib/meeting-progress";
import { loadAudioWaveform } from "@/lib/tauri-client";
import { cn } from "@/lib/utils";
import { WaveformSeek } from "./WaveformSeek";

const SKIP_SECONDS = 5;
const RATES = [1, 1.25, 1.5, 2, 0.75];
/** Analysis decodes the whole file into memory, so long meetings skip it. */
const MAX_WAVEFORM_SECONDS = 45 * 60;
const WAVEFORM_BUCKETS = 480;

let rememberedRate = 1;
let rememberedMute = false;

export interface AudioPlayerProps {
  path: string;
  /** Names the player region for assistive technology. */
  label: string;
  title: ReactNode;
  detail?: ReactNode;
  paused: boolean;
  onPausedChange: (paused: boolean) => void;
  onEnded?: () => void;
  onClose?: () => void;
  /** Called at least once per second while the position changes. */
  onTimeChange?: (seconds: number) => void;
  /** Jumps there whenever `key` changes. */
  seek?: { seconds: number; key: number } | null;
  actions?: ReactNode;
  /** The key with which the page plays and pauses, such as "K". */
  playKey?: string;
  className?: string;
}

/** The one audio player: transport, waveform seek, sound, speed, and release on close. */
export function AudioPlayer({
  path,
  label,
  title,
  detail,
  paused,
  onPausedChange,
  onEnded,
  onClose,
  onTimeChange,
  seek,
  actions,
  playKey,
  className,
}: AudioPlayerProps) {
  const [audio, setAudio] = useState<HTMLAudioElement | null>(null);
  const [source, setSource] = useState(() => initialAudioPlaybackSource(path));
  const [error, setError] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [peaks, setPeaks] = useState<number[] | null>(null);
  const [rate, setRate] = useState(rememberedRate);
  const [muted, setMuted] = useState(rememberedMute);
  const handlers = useRef({ onPausedChange, onEnded, onTimeChange });
  handlers.current = { onPausedChange, onEnded, onTimeChange };
  const pendingSeek = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSource(initialAudioPlaybackSource(path));
    setError(null);
    setDuration(0);
    setSeconds(0);
    setPeaks(null);
    audioPlaybackUrlFromPath(path)
      .then((url) => {
        if (!cancelled) setSource(url);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(
            caught instanceof Error
              ? caught.message
              : "Could not open the recording",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [path]);

  // WebKit keeps a decoded stream alive until the element drops its source, so
  // the source is set and released here instead of through the `src` prop.
  useEffect(() => {
    if (!audio || !source) return;
    audio.src = source;
    return () => {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    };
  }, [audio, source]);

  useEffect(() => {
    if (!audio || !source) return;
    if (paused) audio.pause();
    else void audio.play()?.catch(() => undefined);
  }, [audio, paused, source]);

  useEffect(() => {
    if (audio) audio.playbackRate = rate;
  }, [audio, rate, source]);

  useEffect(() => {
    if (audio) audio.muted = muted;
  }, [audio, muted]);

  useEffect(() => {
    if (!(duration > 0) || duration > MAX_WAVEFORM_SECONDS) return;
    let cancelled = false;
    loadAudioWaveform(path, WAVEFORM_BUCKETS)
      .then((waveform) => {
        if (!cancelled) setPeaks(waveform.peaks);
      })
      .catch(() => {
        // The dotted track still seeks, so a failed analysis is not an error.
      });
    return () => {
      cancelled = true;
    };
  }, [duration, path]);

  const seekTo = (target: number) => {
    if (!audio) return;
    if (audio.readyState === 0) {
      pendingSeek.current = target;
      return;
    }
    audio.currentTime = Math.min(audio.duration || target, Math.max(0, target));
    setSeconds(Math.floor(audio.currentTime));
    handlers.current.onTimeChange?.(audio.currentTime);
  };

  useEffect(() => {
    if (seek) seekTo(seek.seconds);
  }, [audio, seek?.key]);

  return (
    <section
      data-slot="audio-player"
      aria-label={label}
      className={cn(
        "flex min-w-0 animate-rise-in items-center gap-3 rounded-2xl bg-popover px-3 py-2.5 narrow:flex-wrap narrow:gap-y-1 text-popover-foreground shadow-pop",
        className,
      )}
    >
      <audio
        ref={setAudio}
        preload="metadata"
        onLoadedMetadata={(event) => {
          const element = event.currentTarget;
          setDuration(Number.isFinite(element.duration) ? element.duration : 0);
          if (pendingSeek.current !== null) {
            seekTo(pendingSeek.current);
            pendingSeek.current = null;
          }
        }}
        onTimeUpdate={(event) => {
          const now = event.currentTarget.currentTime;
          setSeconds(Math.floor(now));
          handlers.current.onTimeChange?.(now);
        }}
        onPlay={() => handlers.current.onPausedChange(false)}
        onPause={(event) => {
          // The browser also pauses at the end, where `ended` decides what
          // happens, and when the recording is replaced, where playing goes on.
          const { paused: stopped, ended } = event.currentTarget;
          if (stopped && !ended && event.currentTarget.hasAttribute("src")) {
            handlers.current.onPausedChange(true);
          }
        }}
        onEnded={() => {
          if (handlers.current.onEnded) handlers.current.onEnded();
          else handlers.current.onPausedChange(true);
        }}
        onError={() => {
          if (!source) return;
          setError("This recording could not be played.");
          handlers.current.onPausedChange(true);
        }}
      />
      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={t("Back {count} seconds", { count: SKIP_SECONDS })}
          onClick={() => seekTo((audio?.currentTime ?? 0) - SKIP_SECONDS)}
        >
          <RotateCcwIcon />
        </Button>
        <Button
          type="button"
          size="icon"
          className="rounded-full"
          aria-label={t(paused ? "Play recording" : "Pause recording")}
          aria-keyshortcuts={playKey}
          title={`${t(paused ? "Play" : "Pause")}${playKey ? ` (${playKey})` : ""}`}
          onClick={() => onPausedChange(!paused)}
        >
          {paused ? (
            <PlayIcon className="translate-x-px fill-current" />
          ) : (
            <PauseIcon className="fill-current" />
          )}
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={t("Forward {count} seconds", { count: SKIP_SECONDS })}
          onClick={() => seekTo((audio?.currentTime ?? 0) + SKIP_SECONDS)}
        >
          <RotateCwIcon />
        </Button>
      </div>
      <div className="w-44 min-w-0 shrink max-[900px]:w-32 narrow:flex-1">
        <div className="truncate text-sm font-medium">{title}</div>
        {detail ? (
          <div className="truncate text-xs text-muted-foreground">{detail}</div>
        ) : null}
      </div>
      {error ? (
        <p
          role="alert"
          className="min-w-0 flex-1 text-sm text-destructive narrow:order-1 narrow:basis-full"
        >
          {backendText(error)}
        </p>
      ) : (
        // A line of its own in a narrow page, part of the bar otherwise.
        <div className="contents narrow:order-1 narrow:flex narrow:w-full narrow:items-center narrow:gap-2">
          <WaveformSeek
            audio={audio}
            peaks={peaks}
            duration={duration}
            seconds={seconds}
            playing={!paused}
            onSeek={seekTo}
          />
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {formatClock(seconds * 1000)} /{" "}
            {duration > 0 ? formatClock(duration * 1000) : "–:––"}
          </span>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="-mr-2 shrink-0"
            aria-label={t("Mute")}
            aria-pressed={muted}
            title={t(muted ? "Turn sound on" : "Mute")}
            onClick={() => {
              rememberedMute = !muted;
              setMuted(rememberedMute);
            }}
          >
            {muted ? <VolumeOffIcon /> : <Volume2Icon />}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="w-11 shrink-0 tabular-nums"
            aria-label={t("Playback speed {rate}×", { rate })}
            title={t("Change playback speed")}
            onClick={() => {
              rememberedRate = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
              setRate(rememberedRate);
            }}
          >
            {rate}×
          </Button>
        </div>
      )}
      {actions}
      {onClose ? (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="shrink-0"
          aria-label={t("Close player")}
          onClick={onClose}
        >
          <XIcon />
        </Button>
      ) : null}
    </section>
  );
}
