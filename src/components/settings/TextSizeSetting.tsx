import { useEffect, useRef, useState } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { Slider } from "@/components/ui/slider";
import { t } from "@/i18n";
import { INTERFACE_ZOOM } from "@/lib/appearance";
import { useWidestZoom } from "@/lib/page-zoom";
import { shortcutHint, textSizeShortcutHint } from "@/lib/primary-modifier";
import { SettingRow } from "./settings-controls";

const { min, max, step } = INTERFACE_ZOOM;

/** The page changes size under the pointer, so it waits for the last press. */
const SETTLE_MS = 400;

/** Keeps `row` where it is in the window while the page around it is scaled. */
function holdInPlace(row: HTMLElement) {
  const body = row.closest('[data-slot="page-body"]');
  const top = row.getBoundingClientRect().top * devicePixelRatio;
  addEventListener(
    "resize",
    () =>
      requestAnimationFrame(() => {
        // `scrollBy` of WebKit misses its mark in a scaled page.
        if (body)
          body.scrollTop +=
            row.getBoundingClientRect().top - top / devicePixelRatio;
      }),
    // A window without room for the new size may not resize its page at all.
    { once: true, signal: AbortSignal.timeout(1000) },
  );
}

/** "Text size": smaller, any size, larger, and the percentage that resets it. */
export function TextSizeSetting({
  value,
  onValueChange,
}: {
  value: number;
  onValueChange: (value: number) => void;
}) {
  const controls = useRef<HTMLDivElement>(null);
  const widest = useWidestZoom();
  const [draft, setDraft] = useState(value);
  const [held, setHeld] = useState(false);
  const choose = (next: number) => setDraft(Math.min(Math.max(next, min), max));

  const save = useRef(() => {});
  useEffect(() => {
    save.current = () => {
      if (draft === value) return;
      if (controls.current) holdInPlace(controls.current);
      onValueChange(draft);
    };
  });
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    if (held || draft === value) return;
    const timer = setTimeout(() => save.current(), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [draft, held, value]);
  // Leaving the page before that still saves the choice.
  useEffect(() => () => save.current(), []);

  return (
    <SettingRow
      label="Text size"
      description={
        draft > widest
          ? t(
              "This window has room for {widest}%. Make it wider to see {chosen}%.",
              { widest, chosen: draft },
            )
          : textSizeShortcutHint()
      }
    >
      <div
        ref={controls}
        role="group"
        aria-label={t("Text size")}
        className="flex w-68 max-w-full items-center gap-1"
      >
        <IconButton
          label={t("Smaller text")}
          shortcut={shortcutHint("−")}
          aria-disabled={draft <= min}
          onClick={() => choose((Math.ceil(draft / step) - 1) * step)}
        >
          <span aria-hidden="true" className="text-xs">
            {t("A|text size")}
          </span>
        </IconButton>
        <div className="relative mx-1 min-w-0 flex-1">
          {/* Marks 100%, where the middle of the thumb stands for it. */}
          <span
            aria-hidden="true"
            className="absolute top-1/2 left-[calc(20%+--spacing(4)*0.3)] h-2.5 w-px -translate-1/2 rounded-full bg-foreground/25"
          />
          <Slider
            aria-label={t("Text size")}
            aria-valuetext={`${draft}%`}
            min={min}
            max={max}
            step={step}
            value={[draft]}
            onValueChange={([next]) => choose(next)}
            onPointerDown={() => setHeld(true)}
            onPointerUp={() => setHeld(false)}
            onPointerCancel={() => setHeld(false)}
          />
        </div>
        <IconButton
          label={t("Larger text")}
          shortcut={shortcutHint("+")}
          aria-disabled={draft >= max}
          onClick={() => choose((Math.floor(draft / step) + 1) * step)}
        >
          <span aria-hidden="true" className="text-lg">
            {t("A|text size")}
          </span>
        </IconButton>
        <IconButton
          label={t("{size}%, back to 100%", { size: draft })}
          tooltip={t("Actual size")}
          shortcut={shortcutHint("0")}
          size="sm"
          className="-mr-2 w-14 justify-end px-2 tabular-nums aria-disabled:pointer-events-none aria-disabled:opacity-100"
          aria-disabled={draft === 100}
          onClick={() => choose(100)}
        >
          {draft}%
        </IconButton>
      </div>
    </SettingRow>
  );
}
