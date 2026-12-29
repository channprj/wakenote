import { ChevronDownIcon, SlidersHorizontalIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Slider } from "@/components/ui/slider";
import { CALIBRATION_MS, useCalibration } from "@/hooks/use-calibration";
import { useSliderDraft } from "@/hooks/use-slider-draft";
import { calibrationSettingsPatch } from "@/lib/calibration";
import { useLiveStatus } from "@/lib/live-levels";
import { RECORDING_DEFAULTS } from "@/lib/recording-settings";
import type { AppSettings, AppStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const MIN_DBFS = -90;
const MAX_DBFS = -10;

/** How loud speech must be before WakeNote records it. */
export function SensitivityPopover({
  thresholdDbfs,
  status,
  onPatch,
  onManage,
}: {
  thresholdDbfs: number;
  status: AppStatus;
  onPatch: (patch: Partial<AppSettings>) => void;
  onManage: () => void;
}) {
  // Lives here, not in the content, so closing the popover does not cancel a
  // running measurement.
  const calibration = useCalibration(status, (threshold) =>
    onPatch(calibrationSettingsPatch(threshold)),
  );
  const active = status.live_input_active;
  const measuring = calibration.phase === "measuring";
  const secondsLeft = Math.ceil(
    ((100 - calibration.percent) / 100) * (CALIBRATION_MS / 1_000),
  );
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={`Sensitivity: ${thresholdDbfs} dBFS`}
        >
          <SlidersHorizontalIcon data-icon="inline-start" />
          {measuring ? "Measuring…" : "Sensitivity"}
          <ChevronDownIcon className="size-3! opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label="Sensitivity" className="w-80">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-medium">Sensitivity</h2>
          <span className="text-xs text-muted-foreground tabular-nums">
            {thresholdDbfs} dBFS
          </span>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Sound past the marker starts a recording.
        </p>
        <div className="mt-4 grid gap-2">
          <div className="relative">
            <LevelTrack status={status} thresholdDbfs={thresholdDbfs} />
            <ThresholdSlider
              value={thresholdDbfs}
              onChange={(threshold_dbfs) => onPatch({ threshold_dbfs })}
            />
          </div>
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Picks up quiet voices</span>
            <span>Ignores more noise</span>
          </div>
        </div>
        <div className="mt-4 border-t pt-3">
          {measuring ? (
            <Progress
              value={calibration.percent}
              aria-label="Calibration progress"
              className="mb-2"
            />
          ) : null}
          <p role="status" className="text-xs text-muted-foreground">
            {measuring
              ? `Stay quiet. ${secondsLeft} seconds left.`
              : calibration.phase === "applied"
                ? `Set to ${thresholdDbfs} dBFS for this room.`
                : calibration.phase === "interrupted"
                  ? "Input stopped before the measurement finished. Nothing changed."
                  : active
                    ? "Calibrate measures room noise for 10 quiet seconds."
                    : "Start input to calibrate or see the live level."}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {active && !measuring ? (
              <Button type="button" size="sm" onClick={calibration.start}>
                Calibrate
              </Button>
            ) : null}
            {thresholdDbfs === RECORDING_DEFAULTS.threshold_dbfs ? null : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={measuring}
                onClick={() =>
                  onPatch({
                    threshold_dbfs: RECORDING_DEFAULTS.threshold_dbfs,
                    calibration_completed: false,
                  })
                }
              >
                Reset to {RECORDING_DEFAULTS.threshold_dbfs} dBFS
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={onManage}
            >
              More settings
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Live level behind the slider; it turns to the accent past the marker. */
function LevelTrack({
  status,
  thresholdDbfs,
}: {
  status: AppStatus;
  thresholdDbfs: number;
}) {
  const live = useLiveStatus(status);
  const level = live.live_input_active ? live.level.current_dbfs : MIN_DBFS;
  const share = Math.min(
    1,
    Math.max(0, (level - MIN_DBFS) / (MAX_DBFS - MIN_DBFS)),
  );
  return (
    // The inset is half a slider thumb, which keeps both scales aligned.
    <div
      aria-hidden="true"
      className="absolute inset-x-0 top-1/2 -translate-y-1/2 px-2"
    >
      <div className="h-1.5 overflow-hidden rounded-full bg-foreground/8">
        <div
          data-slot="level-fill"
          className={cn(
            "h-full origin-left rounded-full transition-[scale,background-color] duration-100 ease-linear",
            level >= thresholdDbfs ? "bg-primary" : "bg-foreground/35",
          )}
          style={{ scale: `${share} 1` }}
        />
      </div>
    </div>
  );
}

function ThresholdSlider({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  const { sliderProps } = useSliderDraft(value, onChange);
  return (
    <Slider
      aria-label="Sensitivity threshold in dBFS"
      min={MIN_DBFS}
      max={MAX_DBFS}
      className="**:data-[slot=slider-range]:bg-transparent **:data-[slot=slider-track]:bg-transparent"
      {...sliderProps}
    />
  );
}
