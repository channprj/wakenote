import { MonitorUpIcon } from "lucide-react";
import { ToggleGroup } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { t, translate } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { defaultSettings } from "@/lib/app-state";
import type { AppSettings, AppSnapshot } from "@/lib/types";
import { BOX_STYLES, OPACITY_NOTE } from "./overlay-box-options";
import { ResetRow } from "./ResetRow";
import {
  type Label,
  SettingNumberInput,
  SettingRow,
  SettingSegmented,
  SettingSwitch,
  SettingsDisclosure,
  SettingsGroup,
  SettingsStack,
} from "./settings-controls";
import {
  POSITION_LABEL,
  SubtitlePreviewStage,
} from "./SubtitlesSettingsPreview";
import { TranslationControls } from "./TranslationControls";
import type { SettingsActions } from "./types";

type Patch = Partial<AppSettings>;

const POSITIONS = [
  "top_left",
  "top",
  "top_right",
  "bottom_left",
  "bottom",
  "bottom_right",
] as const satisfies ReadonlyArray<AppSettings["floating_overlay_position"]>;

const LAYOUT = [
  ["subtitle_padding_horizontal_px", "Subtitle horizontal padding", 64],
  ["subtitle_padding_vertical_px", "Subtitle vertical padding", 64],
  ["subtitle_border_width_px", "Subtitle border width", 8],
  ["subtitle_border_radius_px", "Subtitle corner radius", 48],
  ["subtitle_max_width_px", "Subtitle maximum width", 1_600],
  ["subtitle_min_height_px", "Subtitle minimum height", 1_200],
  ["subtitle_max_height_px", "Subtitle maximum height", 1_200],
] as const;

/** Everything under Style. */
const STYLE_KEYS = [
  "floating_overlay_font_size_px",
  "subtitle_background_style",
  "floating_overlay_background_color",
  "floating_overlay_background_opacity",
  "floating_overlay_text_color",
  "subtitle_text_outline_width_px",
  "subtitle_text_outline_color",
  "subtitle_animation",
  ...LAYOUT.map(([key]) => key),
  "subtitle_border_color",
] as const satisfies ReadonlyArray<keyof AppSettings>;

export function SubtitlesSettings({
  snapshot,
  actions,
}: {
  snapshot: AppSnapshot;
  actions: SettingsActions;
}) {
  // Values being dragged or saved, so the example follows the control at once.
  const [draft, setDraft] = useState<Patch>({});
  const [error, setError] = useState<string | null>(null);
  const settings = { ...snapshot.settings, ...draft };
  const position = settings.floating_overlay_position;
  // The saved position "off" hides subtitles too; the switch covers both.
  const shown = settings.show_floating_overlay && position !== "off";

  const change = (patch: Patch) =>
    setDraft((current) => ({ ...current, ...patch }));
  const settle = (patch: Patch) =>
    setDraft((current) =>
      Object.fromEntries(
        Object.entries(current).filter(
          ([key, value]) => patch[key as keyof Patch] !== value,
        ),
      ),
    );

  const save = async (patch: Patch, preview = true) => {
    setError(null);
    change(patch);
    try {
      await (actions.onSavePatch ?? actions.onPatch)(patch);
      if (preview) await actions.onPreviewSubtitle(patch);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      settle(patch);
    }
  };

  return (
    <SettingsStack>
      <div className="sticky top-0 z-10 -mx-1 -mb-5 bg-background px-1 pb-2 after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-2 after:bg-linear-to-b after:from-background after:to-transparent">
        <SubtitlePreviewStage settings={settings} />
        <div className="mt-2 flex min-h-7 items-center justify-between gap-4">
          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {backendText(error)}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground prose-text">
              {t(
                shown
                  ? "Real size. Changes also appear on your screen for a moment."
                  : "Subtitles are off. This is how they will look.",
              )}
            </p>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setError(null);
              Promise.resolve(actions.onPreviewSubtitle({})).catch(
                (caught: unknown) =>
                  setError(
                    caught instanceof Error ? caught.message : String(caught),
                  ),
              );
            }}
          >
            <MonitorUpIcon data-icon="inline-start" />
            {t("Show on screen")}
          </Button>
        </div>
      </div>

      {/* Focus that moves up must not stop under the pinned example. */}
      <div className="flex flex-col gap-7 [&_:is(button,input,[role=slider])]:scroll-mt-64">
        <SettingsGroup title="Subtitles">
          <SettingSwitch
            label="Show subtitles"
            description="Shows speech as text on top of your other windows."
            checked={shown}
            onCheckedChange={(show_floating_overlay) =>
              void save(
                show_floating_overlay && position === "off"
                  ? { show_floating_overlay, floating_overlay_position: "top" }
                  : { show_floating_overlay },
                false,
              )
            }
          />
          <SettingSegmented
            label="Subtitle source"
            value={settings.subtitle_source_mode}
            options={[
              { value: "live_transcription", label: "Live transcription" },
              { value: "dictation", label: "Dictation" },
              { value: "both", label: "Both" },
            ]}
            onValueChange={(subtitle_source_mode) =>
              void save({ subtitle_source_mode }, false)
            }
          />
          <PositionRow
            value={position === "off" ? "top" : position}
            onValueChange={(floating_overlay_position) =>
              void save({ floating_overlay_position })
            }
          />
          <DraftSlider
            label="Minimum subtitle duration"
            description="Longer text stays until it can be read, up to 30 seconds."
            setting="subtitle_duration_seconds"
            settings={settings}
            saved={snapshot.settings}
            min={1}
            max={10}
            suffix={t(" sec")}
            onDraft={change}
            onCancel={settle}
            onSave={save}
          />
        </SettingsGroup>

        <SettingsGroup title="Style">
          <DraftSlider
            label="Subtitle font size"
            setting="floating_overlay_font_size_px"
            settings={settings}
            saved={snapshot.settings}
            min={10}
            max={48}
            suffix=" px"
            onDraft={change}
            onCancel={settle}
            onSave={save}
          />
          <SettingSegmented
            label="Subtitle box style"
            value={settings.subtitle_background_style}
            options={BOX_STYLES}
            onValueChange={(subtitle_background_style) =>
              void save({ subtitle_background_style })
            }
          />
          <SettingSegmented
            label="Subtitle background"
            description="Changing it also sets matching text and outline colors."
            value={settings.floating_overlay_background_color}
            options={[
              { value: "#000000", label: "Black" },
              { value: "#ffffff", label: "White" },
            ]}
            onValueChange={(floating_overlay_background_color) =>
              void save({
                floating_overlay_background_color,
                floating_overlay_text_color:
                  floating_overlay_background_color === "#ffffff"
                    ? "#000000"
                    : "#ffffff",
                subtitle_text_outline_color: floating_overlay_background_color,
              })
            }
          />
          <DraftSlider
            label="Subtitle background opacity"
            description={OPACITY_NOTE}
            disabled={settings.subtitle_background_style !== "translucent"}
            setting="floating_overlay_background_opacity"
            settings={settings}
            saved={snapshot.settings}
            min={0}
            max={100}
            suffix="%"
            onDraft={change}
            onCancel={settle}
            onSave={save}
          />
          <ColorRow
            label="Subtitle text color"
            value={settings.floating_overlay_text_color}
            onDraft={(floating_overlay_text_color) =>
              change({ floating_overlay_text_color })
            }
            onSave={(floating_overlay_text_color) =>
              void save({ floating_overlay_text_color })
            }
          />
          <DraftSlider
            label="Subtitle text outline"
            setting="subtitle_text_outline_width_px"
            settings={settings}
            saved={snapshot.settings}
            min={0}
            max={6}
            suffix=" px"
            onDraft={change}
            onCancel={settle}
            onSave={save}
          />
          <ColorRow
            label="Subtitle outline color"
            disabled={settings.subtitle_text_outline_width_px === 0}
            value={settings.subtitle_text_outline_color}
            onDraft={(subtitle_text_outline_color) =>
              change({ subtitle_text_outline_color })
            }
            onSave={(subtitle_text_outline_color) =>
              void save({ subtitle_text_outline_color })
            }
          />
          <SettingSegmented
            label="Subtitle animation"
            value={settings.subtitle_animation}
            options={[
              { value: "instant", label: "Instant" },
              { value: "fade", label: "Fade" },
              { value: "dissolve", label: "Dissolve" },
            ]}
            onValueChange={(subtitle_animation) =>
              void save({ subtitle_animation })
            }
          />
          <SettingsDisclosure
            title="Layout and border"
            description="Exact padding, border, corners, and size limits."
          >
            {LAYOUT.map(([key, label, max]) => (
              <SettingNumberInput
                key={key}
                label={label}
                value={settings[key]}
                min={0}
                max={max}
                suffix="px"
                onValueChange={(value) => void save({ [key]: value })}
              />
            ))}
            <ColorRow
              label="Subtitle border color"
              value={settings.subtitle_border_color}
              onDraft={(subtitle_border_color) =>
                change({ subtitle_border_color })
              }
              onSave={(subtitle_border_color) =>
                void save({ subtitle_border_color })
              }
            />
          </SettingsDisclosure>
          <ResetStyleRow
            settings={settings}
            onReset={(patch) => void save(patch)}
          />
        </SettingsGroup>

        <SettingsGroup title="Translation">
          <TranslationControls
            scope="subtitle"
            snapshot={snapshot}
            onPatch={actions.onPatch}
          />
        </SettingsGroup>
      </div>
    </SettingsStack>
  );
}

function ResetStyleRow({
  settings,
  onReset,
}: {
  settings: AppSettings;
  onReset: (patch: Patch) => void;
}) {
  const defaults = defaultSettings();
  const atDefaults = STYLE_KEYS.every((key) => settings[key] === defaults[key]);
  return (
    <ResetRow
      label="Reset subtitle style"
      description={
        atDefaults
          ? "Everything under Style is at its default."
          : "Restores everything under Style."
      }
      atDefaults={atDefaults}
      question="Reset the subtitle style?"
      consequence="Size, box style, colors, opacity, outline, animation, padding, border, corners, and size limits go back to their defaults."
      onReset={() =>
        onReset(
          Object.fromEntries(STYLE_KEYS.map((key) => [key, defaults[key]])),
        )
      }
    />
  );
}

/** A small screen with the six places a caption can sit. */
function PositionRow({
  value,
  onValueChange,
}: {
  value: (typeof POSITIONS)[number];
  onValueChange: (value: (typeof POSITIONS)[number]) => void;
}) {
  return (
    <SettingRow label="Subtitle position" description={POSITION_LABEL[value]}>
      <ToggleGroup.Root
        type="single"
        aria-label={t("Subtitle position")}
        value={value}
        onValueChange={(next) =>
          next && onValueChange(next as (typeof POSITIONS)[number])
        }
        className="grid grid-cols-3 rounded-lg bg-muted p-1 ring-1 ring-border"
      >
        {POSITIONS.map((position) => (
          <ToggleGroup.Item
            key={position}
            value={position}
            aria-label={t(POSITION_LABEL[position])}
            title={t(POSITION_LABEL[position])}
            className="group flex h-7 w-11 rounded-md px-1.5 py-1.5 transition-colors outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-focus data-[position^=bottom]:items-end"
            data-position={position}
          >
            <span className="h-1.5 w-full rounded-full bg-foreground/22 transition-colors group-data-[state=on]:bg-primary" />
          </ToggleGroup.Item>
        ))}
      </ToggleGroup.Root>
    </SettingRow>
  );
}

type NumberSetting =
  | "subtitle_duration_seconds"
  | "floating_overlay_font_size_px"
  | "floating_overlay_background_opacity"
  | "subtitle_text_outline_width_px";

/** Like `SettingSlider`, but the example follows while the thumb is dragged. */
function DraftSlider({
  label,
  description,
  disabled,
  setting,
  settings,
  saved,
  min,
  max,
  suffix,
  onDraft,
  onCancel,
  onSave,
}: {
  label: Label;
  description?: Label;
  disabled?: boolean;
  setting: NumberSetting;
  settings: AppSettings;
  saved: AppSettings;
  min: number;
  max: number;
  suffix: string;
  onDraft: (patch: Patch) => void;
  onCancel: (patch: Patch) => void;
  onSave: (patch: Patch) => void;
}) {
  const value = settings[setting];
  return (
    <SettingRow label={label} description={description} disabled={disabled}>
      <div className="flex w-64 max-w-full items-center gap-3">
        <Slider
          aria-label={translate(label)}
          aria-disabled={disabled}
          disabled={disabled}
          value={[value]}
          min={min}
          max={max}
          onValueChange={([next]) => onDraft({ [setting]: next })}
          onPointerCancel={() => onCancel({ [setting]: value })}
          onValueCommit={([next]) =>
            next === saved[setting]
              ? onCancel({ [setting]: next })
              : onSave({ [setting]: next })
          }
        />
        <output className="min-w-14 shrink-0 text-right text-sm text-muted-foreground tabular-nums">
          {value}
          {suffix}
        </output>
      </div>
    </SettingRow>
  );
}

const COLOR_SAVE_MS = 300;

/**
 * The color panel reports every movement of the pointer, so the color is saved
 * once it rests, or when the row goes away before that.
 */
function ColorRow({
  label,
  disabled,
  value,
  onDraft,
  onSave,
}: {
  label: Label;
  disabled?: boolean;
  value: string;
  onDraft: (value: string) => void;
  onSave: (value: string) => void;
}) {
  const timer = useRef(0);
  const pending = useRef<string | null>(null);
  const flush = useRef(() => {});
  flush.current = () => {
    window.clearTimeout(timer.current);
    if (pending.current === null) return;
    const color = pending.current;
    pending.current = null;
    onSave(color);
  };
  useEffect(() => () => flush.current(), []);

  return (
    <SettingRow label={label} disabled={disabled}>
      <span className="text-sm text-muted-foreground uppercase tabular-nums">
        {value}
      </span>
      <input
        type="color"
        aria-label={translate(label)}
        value={value}
        disabled={disabled}
        className="h-7 w-10 rounded-md border border-input bg-card p-0.5 outline-none disabled:opacity-45 focus-visible:ring-3 focus-visible:ring-focus [&::-webkit-color-swatch]:rounded-[5px] [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
        onChange={(event) => {
          const color = event.currentTarget.value;
          onDraft(color);
          pending.current = color;
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(
            () => flush.current(),
            COLOR_SAVE_MS,
          );
        }}
        onBlur={() => flush.current()}
      />
    </SettingRow>
  );
}
