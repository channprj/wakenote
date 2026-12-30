import { MicIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatLocalClock } from "@/lib/transcript-reading";
import { cn } from "@/lib/utils";
import { DemoWaveform, THRESHOLD } from "./DemoWaveform";
import { Stage } from "./Stage";
import type { TourCopy } from "./tour-copy";
import { useHold } from "./use-hold";

/** Holding the button is speech. Letting go is the pause that ends a recording. */
export function CaptureDemo({ copy }: { copy: TourCopy["capture"] }) {
  const [spoken, setSpoken] = useState<{ id: number; clock: string }[]>([]);
  const { held, handlers } = useHold(() =>
    setSpoken((current) => [
      {
        id: current.length,
        clock: formatLocalClock(new Date().toISOString()),
      },
      ...current,
    ]),
  );
  return (
    <Stage active={held} className="flex flex-col">
      <div className="relative px-6 pt-5">
        <p className="absolute top-5 left-6 flex items-center gap-2 text-sm font-medium">
          <span
            aria-hidden="true"
            className={cn(
              "size-2 rounded-full transition-colors",
              held ? "animate-pulse-dot bg-primary" : "bg-faint",
            )}
          />
          <span role="status">{held ? copy.recording : copy.listening}</span>
        </p>
        <DemoWaveform speaking={held} className="h-28" />
        <div
          aria-hidden="true"
          className="absolute inset-x-6 bottom-0 flex translate-y-1/2 items-center gap-2 text-2xs text-muted-foreground after:flex-1 after:border-t after:border-dashed after:border-foreground/30"
          style={{ marginBottom: `${THRESHOLD * 7}rem` }}
        >
          {copy.threshold}
        </div>
      </div>
      <div className="mt-4 min-h-0 flex-1 overflow-hidden border-t px-6 py-3">
        {spoken.length === 0 ? (
          <p className="py-1 text-muted-foreground">{copy.empty}</p>
        ) : (
          <ul aria-live="polite">
            {spoken.slice(0, 3).map(({ id, clock }) => (
              <li
                key={id}
                className="flex animate-row-in gap-4 py-1 text-base first:text-foreground not-first:text-muted-foreground"
              >
                <time className="pt-px text-sm text-muted-foreground tabular-nums">
                  {clock}
                </time>
                {copy.lines[id % copy.lines.length]}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex items-center gap-4 px-6 pb-5">
        <Button
          type="button"
          size="lg"
          variant={held ? "default" : "secondary"}
          data-tour-try
          className="min-w-44 touch-none"
          {...handlers}
        >
          <MicIcon data-icon="inline-start" />
          {held ? copy.release : copy.hold}
        </Button>
        <p className="text-xs text-muted-foreground">{copy.demo}</p>
      </div>
    </Stage>
  );
}
