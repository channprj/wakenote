import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { calibrationProgress, suggestedThresholdValue } from "@/lib/calibration";
import { liveLevels } from "@/lib/live-levels";
import type { AppStatus } from "@/lib/types";

const CALIBRATION_MS = 10_000;
/** The backend reports this level until it has heard the microphone. */
const SILENCE_DBFS = -120;

export type Calibration =
  | { step: "idle" | "stopped" | "silent" }
  | { step: "running"; percent: number }
  | { step: "applied"; threshold: number };

/**
 * Measures room noise for ten seconds, then applies the suggested threshold.
 * Without a sound to measure, the threshold stays as it is.
 */
export function useCalibration(
  status: Pick<AppStatus, "live_input_active" | "level">,
  onApply: (thresholdDbfs: number) => void,
) {
  const [calibration, setCalibration] = useState<Calibration>({ step: "idle" });
  const active = status.live_input_active;
  const running = calibration.step === "running";
  const finish = useRef<() => void>(() => {});
  useEffect(() => {
    finish.current = () => {
      const { level } = liveLevels() ?? status;
      if (level.noise_floor_dbfs <= SILENCE_DBFS) {
        setCalibration({ step: "silent" });
        return;
      }
      const threshold = suggestedThresholdValue(level.suggested_threshold_dbfs);
      onApply(threshold);
      setCalibration({ step: "applied", threshold });
    };
  });

  useEffect(() => {
    if (!running) return;
    // Without input the level falls to silence, which is not the room's noise.
    if (!active) {
      setCalibration({ step: "stopped" });
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const percent = calibrationProgress(
        startedAt,
        Date.now(),
        CALIBRATION_MS,
      );
      if (percent < 100) {
        setCalibration({ step: "running", percent });
        return;
      }
      window.clearInterval(timer);
      finish.current();
    }, 250);
    return () => window.clearInterval(timer);
  }, [active, running]);

  return {
    calibration,
    start: () => setCalibration({ step: "running", percent: 0 }),
    cancel: () => setCalibration({ step: "idle" }),
  };
}

/** What the run is doing or how it ended; null when there is nothing to say. */
export function calibrationMessage(
  calibration: Calibration,
  thresholdDbfs: number,
): string | null {
  switch (calibration.step) {
    case "running":
      return t("Stay quiet while WakeNote measures the room.");
    case "stopped":
      return t("Input stopped, so the threshold did not change.");
    case "silent":
      return t(
        "No sound came from the microphone, so the threshold did not change.",
      );
    case "applied":
      return calibration.threshold === thresholdDbfs
        ? t("Done. The threshold fits this room.")
        : null;
    case "idle":
      return null;
  }
}
