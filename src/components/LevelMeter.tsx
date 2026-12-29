import { cn } from "@/lib/utils";

/** The range of the threshold setting, so a level and the threshold line up. */
export const LEVEL_MIN_DBFS = -90;
export const LEVEL_MAX_DBFS = -10;

export function levelPercent(dbfs: number): number {
  const share = (dbfs - LEVEL_MIN_DBFS) / (LEVEL_MAX_DBFS - LEVEL_MIN_DBFS);
  return Math.max(0, Math.min(1, Number.isFinite(share) ? share : 0)) * 100;
}

/** With a real minus sign, which lines up with the digits. */
export function formatDbfs(dbfs: number): string {
  return `${String(Math.round(dbfs)).replace("-", "−")} dBFS`;
}

/**
 * Tick marks lit up to `dbfs`. Ticks past the threshold take the accent color,
 * because sound that loud is recorded.
 */
export function LevelMeter({
  dbfs,
  thresholdDbfs,
  className,
}: {
  dbfs: number;
  thresholdDbfs: number;
  className?: string;
}) {
  const level = levelPercent(dbfs);
  const threshold = levelPercent(thresholdDbfs);
  const split = (quiet: string, loud: string) =>
    `linear-gradient(90deg, ${quiet} ${threshold}%, ${loud} ${threshold}%)`;
  // The clip slides in while its content slides back by the same amount, so
  // only transforms animate and the ticks stay in place.
  const slide =
    "absolute inset-0 transition-transform duration-120 ease-linear";
  return (
    <div
      aria-hidden="true"
      data-slot="level-meter"
      className={cn(
        "relative h-3.5 overflow-hidden [mask-image:repeating-linear-gradient(90deg,#000_0_3px,transparent_3px_5px)]",
        className,
      )}
    >
      <div
        className="absolute inset-0 opacity-22"
        style={{
          backgroundImage: split("var(--foreground)", "var(--primary)"),
        }}
      />
      <div
        className={cn(slide, "[clip-path:inset(0)]")}
        style={{ transform: `translateX(${level - 100}%)` }}
      >
        <div
          className={slide}
          style={{
            transform: `translateX(${100 - level}%)`,
            backgroundImage: split("var(--muted-foreground)", "var(--primary)"),
          }}
        />
      </div>
    </div>
  );
}
