import { RadioGroup } from "radix-ui";
import { type CSSProperties, useEffect, useState } from "react";
import { reportError } from "@/hooks/use-app-snapshot";
import { t, translate } from "@/i18n";
import { createCuePlayer, type DictationCue } from "@/lib/dictation-cues";
import { textOutline } from "@/lib/overlay-box";
import type {
  AppSettings,
  DictationBubblePosition,
  DictationCueSound,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  BOX_STYLES,
  ColorRow,
  DesktopBackdrop,
  exampleBox,
  OPACITY_NOTE,
} from "./overlay-box-controls";
import {
  SettingRow,
  SettingSegmented,
  SettingSlider,
  SettingsDisclosure,
  SettingsGroup,
} from "./settings-controls";

interface FeedbackProps {
  settings: AppSettings;
  onPatch: (patch: Partial<AppSettings>) => void | Promise<void>;
}

const CUES = [
  {
    cue: "start",
    field: "dictation_start_sound",
    label: "Start sound",
    description: "When recording starts.",
    alternative: "Ding",
  },
  {
    cue: "stop",
    field: "dictation_stop_sound",
    label: "Stop sound",
    description: "When recording stops.",
    alternative: "Ding",
  },
  {
    cue: "end",
    field: "dictation_end_sound",
    label: "End sound",
    description: "After the text is typed.",
    alternative: "Stapling",
  },
] as const;

export function DictationSounds({ settings, onPatch }: FeedbackProps) {
  const disabled = !settings.dictation_enabled;
  const volume = settings.dictation_cue_volume;
  const [player] = useState(createCuePlayer);
  useEffect(() => player.stop, [player]);
  const play = (
    cue: DictationCue,
    sound: DictationCueSound,
    level: typeof volume,
  ) => void player.play(cue, sound, level).catch(reportError);

  return (
    <SettingsGroup
      title="Sounds"
      description={
        volume === "muted"
          ? "Muted. Choose a volume to hear them."
          : "Click a sound to hear it."
      }
    >
      {CUES.map(({ cue, field, label, description, alternative }) => (
        <SettingRow
          key={cue}
          label={label}
          description={description}
          disabled={disabled}
        >
          <RadioGroup.Root
            aria-label={t(label)}
            orientation="horizontal"
            value={settings[field]}
            disabled={disabled}
            onValueChange={(sound) =>
              void onPatch({ [field]: sound as DictationCueSound })
            }
            className="grid h-8 grid-cols-2 rounded-lg bg-muted p-0.5"
          >
            {(["alternative", "original"] as const).map((sound) => (
              <RadioGroup.Item
                key={sound}
                value={sound}
                // Clicking the chosen sound changes nothing but plays it again.
                onClick={() => play(cue, sound, volume)}
                className="min-w-20 rounded-md px-3 text-sm font-medium text-muted-foreground transition-[color,background-color,box-shadow] duration-120 outline-none not-disabled:hover:text-foreground focus-visible:ring-3 focus-visible:ring-focus disabled:opacity-45 data-[state=checked]:bg-segment data-[state=checked]:text-foreground data-[state=checked]:shadow-raised"
              >
                {t(sound === "alternative" ? alternative : "Beep")}
              </RadioGroup.Item>
            ))}
          </RadioGroup.Root>
        </SettingRow>
      ))}
      <SettingSegmented
        label="Cue volume"
        value={volume}
        disabled={disabled}
        options={[
          { value: "muted", label: "Muted" },
          { value: "small", label: "Small" },
          { value: "medium", label: "Medium" },
          { value: "large", label: "Large" },
        ]}
        onValueChange={(dictation_cue_volume) => {
          void onPatch({ dictation_cue_volume });
          play("start", settings.dictation_start_sound, dictation_cue_volume);
        }}
      />
    </SettingsGroup>
  );
}

const BUBBLE_POSITIONS = [
  { value: "top_left", label: "Top left", place: "justify-self-start" },
  { value: "top_center", label: "Top center", place: "justify-self-center" },
  { value: "top_right", label: "Top right", place: "justify-self-end" },
  { value: "bottom_left", label: "Bottom left", place: "justify-self-start" },
  {
    value: "bottom_center",
    label: "Bottom center",
    place: "justify-self-center",
  },
  { value: "bottom_right", label: "Bottom right", place: "justify-self-end" },
] as const satisfies ReadonlyArray<{
  value: DictationBubblePosition;
  label: string;
  place: string;
}>;

const PREVIEW_BARS = ["h-1", "h-2", "h-1.5", "h-2.5", "h-1.5", "h-1"];

/** Drawn like `.overlay-dictation` in `src/overlay/overlay.css`. */
function BubbleExample({
  white,
  box,
  outline,
}: {
  white: boolean;
  box: CSSProperties;
  outline: CSSProperties | undefined;
}) {
  const color = white ? "#000000" : "#ffffff";
  const halo = white ? "#ffffff" : "#000000";
  return (
    <div
      role="img"
      aria-label={t("Bubble example at its real size")}
      className="relative flex h-24 items-center justify-center overflow-hidden bg-muted"
    >
      <DesktopBackdrop />
      <div
        data-slot="bubble-example"
        className="relative flex h-9 items-center gap-2 rounded-full px-3.5 text-[13px] leading-4 font-medium"
        style={{
          ...box,
          color,
          border: `1px solid color-mix(in srgb, ${color} 16%, transparent)`,
          textShadow: `0 0 1px ${halo}, 0 0 4px ${halo}`,
        }}
      >
        <span
          aria-hidden="true"
          className="flex items-center gap-0.5"
          style={{
            color: `oklch(${white ? 0.51 : 0.82} var(--accent-chroma) var(--accent-hue))`,
            filter: `drop-shadow(0 0 1px ${halo})`,
          }}
        >
          {[...PREVIEW_BARS, ...PREVIEW_BARS].map((height, index) => (
            <span
              key={index}
              className={cn("w-0.5 rounded-full bg-current", height)}
            />
          ))}
        </span>
        <span style={outline}>{t("Clean up")}</span>
        <span className="tabular-nums" style={outline}>
          0:12
        </span>
      </div>
    </div>
  );
}

export function DictationBubble({ settings, onPatch }: FeedbackProps) {
  const disabled = !settings.dictation_enabled;
  const position = settings.dictation_bubble_position;
  const white = settings.dictation_bubble_background_color === "#ffffff";
  const style = settings.dictation_bubble_background_style;
  const opacity = settings.dictation_bubble_background_opacity;
  const box = exampleBox(
    style,
    settings.dictation_bubble_background_color,
    opacity,
  );
  const outline = settings.dictation_bubble_text_outline_width_px;
  const [pickedColor, setPickedColor] = useState<string | null>(null);
  const outlineColor =
    pickedColor ?? settings.dictation_bubble_text_outline_color;
  return (
    <SettingsGroup title="Bubble">
      <SettingRow
        label="Bubble position"
        disabled={disabled}
        description={
          <>
            {t("Shows that WakeNote is listening.")}
            <span className="mt-1.5 block text-foreground">
              {translate(
                BUBBLE_POSITIONS.find(({ value }) => value === position)
                  ?.label ?? "",
              )}
            </span>
          </>
        }
      >
        <RadioGroup.Root
          aria-label={t("Bubble position")}
          value={position}
          disabled={disabled}
          onValueChange={(value) =>
            void onPatch({
              dictation_bubble_position: value as DictationBubblePosition,
            })
          }
          className={cn(
            "relative my-1.5 grid h-32 w-52 grid-cols-3 content-between overflow-hidden rounded-lg border bg-muted px-1.5 pt-3.5 pb-1.5",
            disabled && "opacity-45",
          )}
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-2 bg-foreground/8"
          />
          {BUBBLE_POSITIONS.map(({ value, label, place }) => (
            <RadioGroup.Item
              key={value}
              value={value}
              aria-label={t(label)}
              title={t(label)}
              className={cn(
                "group grid h-9 w-14 place-items-center rounded-md outline-none focus-visible:ring-3 focus-visible:ring-focus",
                place,
              )}
            >
              {value === position ? (
                <span
                  className={cn(
                    "flex h-5 w-13 items-center justify-center gap-0.5 rounded-full ring-2 ring-primary",
                    white ? "text-black" : "text-white",
                  )}
                  style={{ background: box.background }}
                >
                  {PREVIEW_BARS.map((height, index) => (
                    <span
                      key={index}
                      className={cn("w-0.5 rounded-full bg-current", height)}
                    />
                  ))}
                </span>
              ) : (
                <span className="h-4 w-11 rounded-full border border-foreground/25 transition-colors group-hover:bg-foreground/10" />
              )}
            </RadioGroup.Item>
          ))}
        </RadioGroup.Root>
      </SettingRow>
      <SettingsDisclosure
        title="Bubble appearance"
        description={
          <>
            {translate(
              BOX_STYLES.find(({ value }) => value === style)?.label ?? "",
            )}
            {" · "}
            {t(white ? "White" : "Black")}
            {style === "translucent" ? ` ${opacity}%` : null}
          </>
        }
      >
        <BubbleExample
          white={white}
          box={box}
          outline={
            outline > 0
              ? { ...textOutline(outline, outlineColor), textShadow: "none" }
              : undefined
          }
        />
        <SettingSegmented
          label="Bubble style"
          value={style}
          disabled={disabled}
          options={BOX_STYLES}
          onValueChange={(dictation_bubble_background_style) =>
            void onPatch({ dictation_bubble_background_style })
          }
        />
        <SettingSegmented
          label="Bubble background"
          description="Changing it also sets matching text and outline colors."
          value={white ? "#ffffff" : "#000000"}
          disabled={disabled}
          options={[
            { value: "#000000", label: "Black" },
            { value: "#ffffff", label: "White" },
          ]}
          onValueChange={(dictation_bubble_background_color) =>
            void onPatch({
              dictation_bubble_background_color,
              dictation_bubble_text_outline_color:
                dictation_bubble_background_color,
            })
          }
        />
        <SettingSlider
          label="Bubble background opacity"
          description={
            style === "translucent"
              ? "The text and level stay visible even at 0%."
              : OPACITY_NOTE
          }
          value={opacity}
          min={0}
          max={100}
          suffix="%"
          disabled={disabled || style !== "translucent"}
          onValueChange={(dictation_bubble_background_opacity) =>
            void onPatch({ dictation_bubble_background_opacity })
          }
        />
        <SettingSegmented
          label="Bubble text outline"
          value={`${outline}`}
          disabled={disabled}
          options={[
            { value: "0", label: "None" },
            { value: "1", label: "Thin" },
            { value: "2", label: "Thick" },
          ]}
          onValueChange={(width) =>
            void onPatch({
              dictation_bubble_text_outline_width_px: Number(width),
            })
          }
        />
        <ColorRow
          label="Bubble outline color"
          disabled={disabled || outline === 0}
          value={outlineColor}
          onDraft={setPickedColor}
          onSave={(dictation_bubble_text_outline_color) =>
            void Promise.resolve(
              onPatch({ dictation_bubble_text_outline_color }),
            ).finally(() =>
              setPickedColor((picked) =>
                picked === dictation_bubble_text_outline_color ? null : picked,
              ),
            )
          }
        />
      </SettingsDisclosure>
    </SettingsGroup>
  );
}
