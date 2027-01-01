import { Slider } from "radix-ui";
import { useSliderDraft } from "@/hooks/use-slider-draft";
import { t } from "@/i18n";
import { useLiveStatus } from "@/lib/live-levels";
import type { AppStatus } from "@/lib/types";
import {
  formatDbfs,
  LEVEL_MAX_DBFS,
  LEVEL_MIN_DBFS,
  LevelMeter,
  levelPercent,
} from "./LevelMeter";

/** The live level and the threshold on one scale; dragging moves the line. */
export function ThresholdSlider({
  value,
  status,
  onValueChange,
}: {
  value: number;
  status: AppStatus;
  onValueChange: (value: number) => void;
}) {
  const { draft, sliderProps } = useSliderDraft(value, onValueChange);
  return (
    <div>
      <Slider.Root
        min={LEVEL_MIN_DBFS}
        max={LEVEL_MAX_DBFS}
        {...sliderProps}
        className="relative flex h-10 w-full touch-none items-center select-none"
      >
        <Slider.Track className="relative h-7 grow">
          <LiveLevel status={status} thresholdDbfs={draft} />
        </Slider.Track>
        <Slider.Thumb
          aria-label={t("Threshold")}
          aria-valuetext={`${draft} dBFS`}
          className="relative block h-10 w-1 rounded-full bg-foreground ring-2 ring-card transition-shadow outline-none after:absolute after:-inset-x-3 after:inset-y-0 hover:shadow-[0_0_0_5px_var(--accent)] focus-visible:ring-3 focus-visible:ring-focus"
        />
      </Slider.Root>
      <div className="relative mt-1.5 flex justify-between text-xs text-muted-foreground">
        <span>{t("Ignored")}</span>
        <output
          className="absolute -translate-x-1/2 font-medium whitespace-nowrap text-foreground tabular-nums"
          style={{
            left: `clamp(5.5rem, ${levelPercent(draft)}%, calc(100% - 6rem))`,
          }}
        >
          {formatDbfs(draft)}
        </output>
        <span>{t("Recorded|sound")}</span>
      </div>
    </div>
  );
}

/** Subscribes to the live level itself, so a new level renders only this. */
function LiveLevel({
  status,
  thresholdDbfs,
}: {
  status: AppStatus;
  thresholdDbfs: number;
}) {
  const { live_input_active, level } = useLiveStatus(status);
  return (
    <LevelMeter
      dbfs={live_input_active ? level.current_dbfs : LEVEL_MIN_DBFS}
      thresholdDbfs={thresholdDbfs}
      className="h-full"
    />
  );
}
