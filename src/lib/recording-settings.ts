import type { AppSettings, SettingsPatch } from "./types";

export type RecordingProfile = Pick<
  AppSettings,
  | "threshold_dbfs"
  | "attack_ms"
  | "release_ms"
  | "pre_roll_ms"
  | "lead_in_padding_ms"
  | "post_roll_ms"
  | "min_chunk_ms"
  | "max_chunk_ms"
>;

export const RECORDING_DEFAULTS: RecordingProfile = {
  threshold_dbfs: -40,
  attack_ms: 200,
  release_ms: 1_000,
  pre_roll_ms: 400,
  lead_in_padding_ms: 200,
  post_roll_ms: 400,
  min_chunk_ms: 800,
  max_chunk_ms: 180_000,
};

export function resetRecordingSettingsPatch(): SettingsPatch {
  return {
    ...RECORDING_DEFAULTS,
    calibration_completed: false,
  };
}
