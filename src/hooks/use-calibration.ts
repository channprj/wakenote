import { useEffect, useRef, useState } from "react";
import {
  calibrationProgress,
  suggestedThresholdValue,
} from "@/lib/calibration";
import { liveLevels } from "@/lib/live-levels";
import type { AppStatus } from "@/lib/types";

export const CALIBRATION_MS = 10_000;

export type CalibrationPhase = "idle" | "measuring" | "applied" | "interrupted";

/**
 * Measures room noise for ten seconds, then applies the suggested threshold.
 * If input stops first there is nothing to measure, so nothing is applied.
 */
export function useCalibration(
  status: Pick<AppStatus, "live_input_active" | "level">,
  onApplyThreshold: (thresholdDbfs: number) => void,
) {
  const [phase, setPhase] = useState<CalibrationPhase>("idle");
  const [percent, setPercent] = useState(0);
  const latest = useRef({ status, onApplyThreshold });
  useEffect(() => {
    latest.current = { status, onApplyThreshold };
  });

  const active = status.live_input_active;
  const measuring = phase === "measuring";
  useEffect(() => {
    if (!measuring) return;
    if (!active) {
      setPhase("interrupted");
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const next = calibrationProgress(startedAt, Date.now(), CALIBRATION_MS);
      setPercent(next);
      if (next < 100) return;
      window.clearInterval(timer);
      const { level } = liveLevels() ?? latest.current.status;
      latest.current.onApplyThreshold(
        suggestedThresholdValue(level.suggested_threshold_dbfs),
      );
      setPhase("applied");
    }, 250);
    return () => window.clearInterval(timer);
  }, [active, measuring]);

  const start = () => {
    setPercent(0);
    setPhase("measuring");
  };
  return { phase, percent, start };
}
