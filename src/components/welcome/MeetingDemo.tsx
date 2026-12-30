import {
  CircleCheckIcon,
  MicIcon,
  MonitorSpeakerIcon,
  SquareCheckIcon,
} from "lucide-react";
import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { Stage } from "./Stage";
import type { TourCopy } from "./tour-copy";

const LENGTH_S = 1450;
/** When each line was said, in seconds. */
const TIMES = [12, 221, 665, 1112];
const BARS = Array.from({ length: 120 }, (_, index) => {
  const wave = Math.sin(index * 0.9) * Math.sin(index * 0.23 + 1);
  return 0.18 + 0.82 * Math.abs(wave);
});

const clock = (seconds: number) =>
  [Math.floor(seconds / 60), seconds % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");

/** One recording of two sides. A line moves the playhead to where it was said. */
export function MeetingDemo({ copy }: { copy: TourCopy["meetings"] }) {
  const [playing, setPlaying] = useState(0);
  const heard = (TIMES[playing] / LENGTH_S) * 100;
  return (
    <Stage className="flex flex-col">
      <div className="flex items-center gap-4 px-6 pt-4 text-sm">
        <p className="mr-auto font-medium">{copy.meeting}</p>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <MicIcon aria-hidden="true" className="size-3.5" />
          {copy.microphone}
        </span>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <MonitorSpeakerIcon aria-hidden="true" className="size-3.5" />
          {copy.call}
        </span>
      </div>
      <div className="mt-3 flex items-center gap-3 px-6 text-xs text-muted-foreground tabular-nums">
        <span className="w-9">{clock(TIMES[playing])}</span>
        <div aria-hidden="true" className="relative h-9 min-w-0 flex-1">
          <Bars className="text-foreground/20" />
          <Bars
            className="text-primary transition-[clip-path] duration-240 ease-out-soft"
            style={{ clipPath: `inset(0 ${100 - heard}% 0 0)` }}
          />
        </div>
        <span>{clock(LENGTH_S)}</span>
      </div>
      <Tabs
        defaultValue="transcript"
        className="mt-3 min-h-0 flex-1 gap-0 border-t px-6 pt-3 pb-3"
      >
        <TabsList aria-label={copy.meeting}>
          <TabsTrigger value="transcript">{copy.transcript}</TabsTrigger>
          <TabsTrigger value="summary">{copy.summary}</TabsTrigger>
        </TabsList>
        <TabsContent value="transcript" className="pt-2">
          <ul className="-mx-3">
            {copy.lines.map((line, index) => (
              <li key={line}>
                <button
                  type="button"
                  aria-pressed={playing === index}
                  onClick={() => setPlaying(index)}
                  className="flex w-full gap-4 rounded-lg px-3 py-1 text-left text-base transition-colors outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-focus aria-pressed:bg-primary/10"
                >
                  <span
                    className={cn(
                      "pt-px text-sm tabular-nums",
                      playing === index
                        ? "text-primary"
                        : "text-muted-foreground",
                    )}
                  >
                    {clock(TIMES[index])}
                  </span>
                  <span className="min-w-0 truncate">{line}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">{copy.automatic}</p>
        </TabsContent>
        <TabsContent value="summary" className="grid gap-1 pt-3 text-base">
          <h3 className="text-xs font-medium text-muted-foreground">
            {copy.decisions}
          </h3>
          <p className="flex items-center gap-2">
            <CircleCheckIcon aria-hidden="true" className="size-4 text-primary" />
            {copy.decision}
          </p>
          <h3 className="mt-1.5 text-xs font-medium text-muted-foreground">
            {copy.tasks}
          </h3>
          <p className="flex items-center gap-2">
            <SquareCheckIcon aria-hidden="true" className="size-4 text-primary" />
            {copy.task}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">{copy.provider}</p>
        </TabsContent>
      </Tabs>
    </Stage>
  );
}

function Bars(props: { className: string; style?: React.CSSProperties }) {
  return (
    <svg
      viewBox={`0 0 ${BARS.length * 4} 36`}
      preserveAspectRatio="none"
      {...props}
      className={cn("absolute inset-0 size-full", props.className)}
    >
      {BARS.map((level, index) => (
        <rect
          key={index}
          x={index * 4}
          y={18 - level * 17}
          width={2.4}
          height={level * 34}
          rx={1.2}
          fill="currentColor"
        />
      ))}
    </svg>
  );
}
