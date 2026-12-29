import { Slider } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import {
  formatDbfs,
  LEVEL_MAX_DBFS,
  LEVEL_MIN_DBFS,
  LevelMeter,
  levelPercent,
} from "@/components/LevelMeter";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  calibrationProgress,
  calibrationSettingsPatch,
  suggestedThresholdValue,
} from "@/lib/calibration";
import { liveLevels, useLiveStatus } from "@/lib/live-levels";
import type { AppSettings, AppStatus, LevelSnapshot } from "@/lib/types";
import { SettingRow } from "./settings-controls";
import type { SettingsActions } from "./types";

const CALIBRATION_MS = 10_000;
/** The backend reports this level until it has heard the microphone. */
const SILENCE_DBFS = -120;

export function SensitivityRows({
  settings,
  status,
  onPatch,
}: {
  settings: AppSettings;
  status: AppStatus;
  onPatch: SettingsActions["onPatch"];
}) {
  return (
    <>
      <ThresholdRow
        value={settings.threshold_dbfs}
        status={status}
        onValueChange={(threshold_dbfs) => void onPatch({ threshold_dbfs })}
      />
      <CalibrationRow
        threshold={settings.threshold_dbfs}
        status={status}
        onApply={(threshold) =>
          void onPatch(calibrationSettingsPatch(threshold))
        }
      />
    </>
  );
}

/** The live level and the threshold on one scale; dragging moves the line. */
function ThresholdRow({
  value,
  status,
  onValueChange,
}: {
  value: number;
  status: AppStatus;
  onValueChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(value);
  const dragging = useRef(false);
  useEffect(() => {
    if (!dragging.current) setDraft(value);
  }, [value]);

  return (
    <SettingRow
      stacked
      label="Threshold"
      description="Place the line above the noise of the room and below your voice."
      className="pb-3.5"
    >
      <Slider.Root
        value={[draft]}
        min={LEVEL_MIN_DBFS}
        max={LEVEL_MAX_DBFS}
        onPointerDown={() => {
          dragging.current = true;
        }}
        onPointerCancel={() => {
          dragging.current = false;
          setDraft(value);
        }}
        onValueChange={([next]) => setDraft(next)}
        onValueCommit={([next]) => {
          dragging.current = false;
          if (next !== value) onValueChange(next);
        }}
        className="relative flex h-10 w-full touch-none items-center select-none"
      >
        <Slider.Track className="relative h-7 grow">
          <LiveLevel status={status} thresholdDbfs={draft} />
        </Slider.Track>
        <Slider.Thumb
          aria-label="Threshold"
          aria-valuetext={`${draft} dBFS`}
          className="relative block h-10 w-1 rounded-full bg-foreground ring-2 ring-card transition-shadow outline-none after:absolute after:-inset-x-3 after:inset-y-0 hover:shadow-[0_0_0_5px_var(--accent)] focus-visible:ring-3 focus-visible:ring-ring/50"
        />
      </Slider.Root>
      <div className="relative mt-1.5 flex justify-between text-xs text-muted-foreground">
        <span>Ignored</span>
        <output
          className="absolute -translate-x-1/2 font-medium whitespace-nowrap text-foreground tabular-nums"
          style={{
            left: `clamp(5.5rem, ${levelPercent(draft)}%, calc(100% - 6rem))`,
          }}
        >
          {formatDbfs(draft)}
        </output>
        <span>Recorded</span>
      </div>
      <LevelReadout status={status} />
    </SettingRow>
  );
}

function LiveLevel({
  status,
  thresholdDbfs,
}: {
  status: AppStatus;
  thresholdDbfs: number;
}) {
  const { level } = useLiveStatus(status);
  return (
    <LevelMeter
      dbfs={status.live_input_active ? level.current_dbfs : SILENCE_DBFS}
      thresholdDbfs={thresholdDbfs}
      className="h-full"
    />
  );
}

function LevelReadout({ status }: { status: AppStatus }) {
  const { level } = useLiveStatus(status);
  if (!status.live_input_active) {
    return (
      <p className="mt-2 text-xs text-muted-foreground">
        Start input on the Capture page to see your level here.
      </p>
    );
  }
  const values: Array<[string, number]> = [
    ["Now", level.current_dbfs],
    ["Peak", level.peak_dbfs],
    ["Room noise", level.noise_floor_dbfs],
    ["Suggested", suggestedThresholdValue(level.suggested_threshold_dbfs)],
  ];
  return (
    <dl
      aria-label="Live level"
      className="mt-2 flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums"
    >
      {values.map(([label, dbfs]) => (
        <div key={label} className="flex gap-1">
          <dt>{label}</dt>
          <dd className="min-w-14 text-foreground">{formatDbfs(dbfs)}</dd>
        </div>
      ))}
    </dl>
  );
}

type Calibration =
  | { step: "idle" }
  | { step: "running"; startedAt: number; now: number }
  | { step: "applied"; threshold: number }
  | { step: "stopped" }
  | { step: "silent" };

function CalibrationRow({
  threshold,
  status,
  onApply,
}: {
  threshold: number;
  status: AppStatus;
  onApply: (threshold: number) => void;
}) {
  const [state, setState] = useState<Calibration>({ step: "idle" });
  const active = status.live_input_active;
  const running = state.step === "running";
  const finish = useRef<() => void>(() => {});
  finish.current = () => {
    const level: LevelSnapshot = liveLevels()?.level ?? status.level;
    if (level.noise_floor_dbfs <= SILENCE_DBFS) {
      setState({ step: "silent" });
      return;
    }
    const next = suggestedThresholdValue(level.suggested_threshold_dbfs);
    onApply(next);
    setState({ step: "applied", threshold: next });
  };

  useEffect(() => {
    if (!running) return;
    // Without input the level falls to silence, which is not the room's noise.
    if (!active) {
      setState({ step: "stopped" });
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (now - startedAt < CALIBRATION_MS) {
        setState({ step: "running", startedAt, now });
        return;
      }
      window.clearInterval(timer);
      finish.current();
    }, 250);
    return () => window.clearInterval(timer);
  }, [active, running]);

  const result =
    state.step === "stopped"
      ? "Input stopped, so the threshold did not change."
      : state.step === "silent"
        ? "No sound came from the microphone, so the threshold did not change."
        : state.step === "applied" && state.threshold === threshold
          ? `Done. The threshold is now ${formatDbfs(threshold)}.`
          : null;

  return (
    <SettingRow
      label="Auto calibration"
      description={
        <>
          <span role="status">
            {state.step === "running"
              ? "Stay quiet while WakeNote measures the room."
              : (result ??
                "Measures the room for 10 seconds and sets the threshold just above its noise.")}
          </span>
          {!active && !running ? " Start input first." : null}
        </>
      }
    >
      {state.step === "running" ? (
        <>
          <Progress
            aria-label="Calibration progress"
            className="w-24"
            value={calibrationProgress(
              state.startedAt,
              state.now,
              CALIBRATION_MS,
            )}
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setState({ step: "idle" })}
          >
            Cancel
          </Button>
        </>
      ) : (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!active}
          onClick={() => {
            const now = Date.now();
            setState({ step: "running", startedAt: now, now });
          }}
        >
          Calibrate
        </Button>
      )}
    </SettingRow>
  );
}
