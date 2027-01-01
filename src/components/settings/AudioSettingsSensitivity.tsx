import { formatDbfs } from "@/components/LevelMeter";
import { ThresholdSlider } from "@/components/ThresholdSlider";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { calibrationMessage, useCalibration } from "@/hooks/use-calibration";
import { t, type Text, translate } from "@/i18n";
import {
  calibrationSettingsPatch,
  suggestedThresholdValue,
} from "@/lib/calibration";
import { useLiveStatus } from "@/lib/live-levels";
import type { AppSettings, AppStatus } from "@/lib/types";
import { SettingRow } from "./settings-controls";
import type { SettingsActions } from "./types";

export function SensitivityRows({
  settings,
  status,
  onPatch,
}: {
  settings: AppSettings;
  status: AppStatus;
  onPatch: SettingsActions["onPatch"];
}) {
  const threshold = settings.threshold_dbfs;
  const active = status.live_input_active;
  const { calibration, start, cancel } = useCalibration(status, (next) =>
    onPatch(calibrationSettingsPatch(next)),
  );
  return (
    <>
      <SettingRow
        stacked
        label="Threshold"
        description="Place the line above the noise of the room and below your voice."
        className="pb-3.5"
      >
        <ThresholdSlider
          value={threshold}
          status={status}
          onValueChange={(threshold_dbfs) => void onPatch({ threshold_dbfs })}
        />
        <LevelReadout status={status} />
      </SettingRow>
      <SettingRow
        label="Auto calibration"
        description={
          <>
            <span role="status">
              {calibrationMessage(calibration, threshold) ??
                t(
                  "Measures the room for 10 seconds and sets the threshold just above its noise.",
                )}
            </span>
            {active || calibration.step === "running"
              ? null
              : ` ${t("Start input first.")}`}
          </>
        }
      >
        {calibration.step === "running" ? (
          <>
            <Progress
              aria-label={t("Calibration progress")}
              className="w-24"
              value={calibration.percent}
            />
            <Button type="button" size="sm" variant="ghost" onClick={cancel}>
              {t("Cancel")}
            </Button>
          </>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!active}
            onClick={start}
          >
            {t("Calibrate")}
          </Button>
        )}
      </SettingRow>
    </>
  );
}

function LevelReadout({ status }: { status: AppStatus }) {
  const { level } = useLiveStatus(status);
  if (!status.live_input_active) {
    return (
      <p className="mt-2 text-xs text-muted-foreground">
        {t("Start input in the sidebar to see your level here.")}
      </p>
    );
  }
  const values: Array<[Text, number]> = [
    ["Now", level.current_dbfs],
    ["Peak", level.peak_dbfs],
    ["Room noise", level.noise_floor_dbfs],
    ["Suggested", suggestedThresholdValue(level.suggested_threshold_dbfs)],
  ];
  return (
    <dl
      aria-label={t("Live level")}
      className="mt-2 flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums"
    >
      {values.map(([label, dbfs]) => (
        <div key={label} className="flex gap-1">
          <dt>{translate(label)}</dt>
          <dd className="min-w-14 text-foreground">{formatDbfs(dbfs)}</dd>
        </div>
      ))}
    </dl>
  );
}
