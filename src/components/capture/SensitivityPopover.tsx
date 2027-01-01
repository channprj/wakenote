import { ChevronDownIcon, SlidersHorizontalIcon } from "lucide-react";
import { formatDbfs } from "@/components/LevelMeter";
import { ThresholdSlider } from "@/components/ThresholdSlider";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { calibrationMessage, useCalibration } from "@/hooks/use-calibration";
import { t } from "@/i18n";
import { calibrationSettingsPatch } from "@/lib/calibration";
import type { AppSettings, AppStatus } from "@/lib/types";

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
  const { calibration, start, cancel } = useCalibration(status, (threshold) =>
    onPatch(calibrationSettingsPatch(threshold)),
  );
  const measuring = calibration.step === "running";
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={t("Sensitivity: {value}", {
            value: formatDbfs(thresholdDbfs),
          })}
        >
          <SlidersHorizontalIcon data-icon="inline-start" />
          {measuring ? t("Measuring…") : t("Sensitivity")}
          <ChevronDownIcon className="size-3! opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={t("Sensitivity")}
        className="w-88"
      >
        <h2 className="font-medium">{t("Sensitivity")}</h2>
        <p className="mt-0.5 mb-3 text-xs text-muted-foreground">
          {t(
            "Place the line above the noise of the room and below your voice.",
          )}
        </p>
        <ThresholdSlider
          value={thresholdDbfs}
          status={status}
          onValueChange={(threshold_dbfs) => onPatch({ threshold_dbfs })}
        />
        <p role="status" className="mt-4 text-xs text-muted-foreground">
          {calibrationMessage(calibration, thresholdDbfs) ??
            (status.live_input_active
              ? t("Calibrate measures the room for 10 quiet seconds.")
              : t("Start input to calibrate or see your level."))}
        </p>
        <div className="mt-2.5 flex items-center gap-3">
          {measuring ? (
            <>
              <Progress
                aria-label={t("Calibration progress")}
                className="w-28"
                value={calibration.percent}
              />
              <Button type="button" size="sm" variant="ghost" onClick={cancel}>
                {t("Cancel")}
              </Button>
            </>
          ) : status.live_input_active ? (
            <Button type="button" size="sm" onClick={start}>
              {t("Calibrate")}
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="-mr-2.5 ml-auto"
            onClick={onManage}
          >
            {t("More settings")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
