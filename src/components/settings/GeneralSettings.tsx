import { ToggleGroup } from "radix-ui";
import { Button } from "@/components/ui/button";
import { ACCENTS, INTERFACE_ZOOMS, accentFromColor } from "@/lib/appearance";
import { resolveLanguage, t, verbatim } from "@/i18n";
import { textSizeShortcutHint } from "@/lib/primary-modifier";
import type { AppSettings } from "@/lib/types";
import {
  SettingRow,
  SettingSegmented,
  SettingSelect,
  SettingSwitch,
  SettingsGroup,
  SettingsStack,
} from "./settings-controls";

/** In their own language, so people find theirs whatever the app shows. */
const LANGUAGE_NAMES = {
  en: <span lang="en">English</span>,
  ko: <span lang="ko">한국어</span>,
};

export function GeneralSettings({
  settings,
  onPatch,
  onOpenTour,
}: {
  settings: AppSettings;
  onPatch: (patch: Partial<AppSettings>) => void;
  onOpenTour?: () => void;
}) {
  const levelShown = settings.show_tray_icon && settings.show_menu_bar_level;
  return (
    <SettingsStack>
      <SettingsGroup title="Language">
        <SettingSelect
          label="App language"
          description="For menus and messages. What you speak is set in Transcription and Dictation."
          value={settings.app_language}
          options={[
            {
              value: "system",
              label: (
                <>
                  {t("System")} · {LANGUAGE_NAMES[resolveLanguage("system")]}
                </>
              ),
            },
            { value: "en", label: LANGUAGE_NAMES.en },
            { value: "ko", label: LANGUAGE_NAMES.ko },
          ]}
          onValueChange={(app_language) => onPatch({ app_language })}
        />
      </SettingsGroup>

      <SettingsGroup title="Appearance">
        <SettingSegmented
          label="Theme"
          value={settings.theme_mode}
          options={[
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
            { value: "system", label: "System" },
          ]}
          onValueChange={(theme_mode) => onPatch({ theme_mode })}
        />
        <SettingRow label="Accent color">
          <ToggleGroup.Root
            type="single"
            aria-label={t("Accent color")}
            value={accentFromColor(settings.theme_primary_color)}
            onValueChange={(id) => {
              const accent = ACCENTS.find((choice) => choice.id === id);
              if (accent) onPatch({ theme_primary_color: accent.value });
            }}
            className="flex gap-1"
          >
            {ACCENTS.map((accent) => (
              <ToggleGroup.Item
                key={accent.id}
                value={accent.id}
                aria-label={t(accent.label)}
                title={t(accent.label)}
                data-accent={accent.id}
                className="group grid size-7 place-items-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-focus"
              >
                <span className="size-4.5 rounded-full bg-swatch ring-2 ring-transparent ring-offset-2 ring-offset-card transition-[box-shadow,scale] duration-120 group-hover:scale-110 group-data-[state=on]:ring-swatch" />
              </ToggleGroup.Item>
            ))}
          </ToggleGroup.Root>
        </SettingRow>
        <SettingSelect
          label="Text size"
          description={textSizeShortcutHint()}
          help="A narrow window uses the largest size that fits and grows with it."
          value={String(settings.interface_zoom)}
          options={INTERFACE_ZOOMS.map((zoom) => ({
            value: String(zoom),
            label: verbatim(`${zoom}%`),
          }))}
          onValueChange={(zoom) => onPatch({ interface_zoom: Number(zoom) })}
        />
        <SettingSegmented
          label="Density"
          description="Compact shows more on Capture, Transcripts, and the other lists at once."
          value={settings.interface_density}
          options={[
            { value: "comfortable", label: "Comfortable" },
            { value: "compact", label: "Compact" },
          ]}
          onValueChange={(interface_density) => onPatch({ interface_density })}
        />
      </SettingsGroup>

      <SettingsGroup title="Recording">
        <SettingSwitch
          label="Pause all"
          description="Stops recording and transcription until you turn it off."
          checked={settings.pause_all}
          onCheckedChange={(pause_all) => onPatch({ pause_all })}
        />
        <SettingSwitch
          label="Recording"
          description="Saves speech as audio files."
          checked={settings.recording_enabled}
          onCheckedChange={(recording_enabled) =>
            onPatch({ recording_enabled })
          }
        />
        <SettingSwitch
          label="Transcription"
          description="Turns recordings into text."
          checked={settings.transcription_enabled}
          onCheckedChange={(transcription_enabled) =>
            onPatch({ transcription_enabled })
          }
        />
        <SettingSwitch
          label="Start input on launch"
          description="Listens as soon as WakeNote opens."
          checked={settings.start_live_input_on_launch}
          onCheckedChange={(start_live_input_on_launch) =>
            onPatch({ start_live_input_on_launch })
          }
        />
        <SettingSwitch
          label="Autoplay next transcript"
          description="When a recording ends, plays the next one in the list."
          checked={settings.autoplay_next_transcript}
          onCheckedChange={(autoplay_next_transcript) =>
            onPatch({ autoplay_next_transcript })
          }
        />
      </SettingsGroup>

      <SettingsGroup title="App">
        <SettingSwitch
          label="Launch at login"
          checked={settings.launch_at_login}
          onCheckedChange={(launch_at_login) => onPatch({ launch_at_login })}
        />
        <SettingSwitch
          label="Show Dock icon"
          checked={settings.show_dock_icon}
          onCheckedChange={(show_dock_icon) => onPatch({ show_dock_icon })}
        />
        <SettingRow
          label="Welcome tour"
          description="Shows the main features step by step."
        >
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onOpenTour}
          >
            {t("Show tour")}
          </Button>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title="Menu bar">
        <SettingSwitch
          label="Show menu bar icon"
          checked={settings.show_tray_icon}
          onCheckedChange={(show_tray_icon) => onPatch({ show_tray_icon })}
        />
        <SettingSelect
          label="Menu bar icon left click"
          description="Right click does the other one."
          value={settings.tray_left_click_action}
          disabled={!settings.show_tray_icon}
          options={[
            { value: "toggle_pause", label: "Turn WakeNote on or off" },
            { value: "open_menu", label: "Open the menu" },
          ]}
          onValueChange={(tray_left_click_action) =>
            onPatch({ tray_left_click_action })
          }
        />
        <SettingSwitch
          label="Show input level in menu bar"
          description="Shows how loud the Primary microphone is while input runs."
          checked={settings.show_menu_bar_level}
          disabled={!settings.show_tray_icon}
          onCheckedChange={(show_menu_bar_level) =>
            onPatch({ show_menu_bar_level })
          }
        />
        <SettingSwitch
          label="Show dB unit"
          checked={settings.show_menu_bar_level_unit}
          disabled={!levelShown}
          onCheckedChange={(show_menu_bar_level_unit) =>
            onPatch({ show_menu_bar_level_unit })
          }
        />
        <SettingSwitch
          label="Color the level instead of the status dot"
          help="The number turns green while recording, amber while transcribing, and red after an error. The dot comes back when input stops."
          checked={settings.menu_bar_level_colored}
          disabled={!levelShown}
          onCheckedChange={(menu_bar_level_colored) =>
            onPatch({ menu_bar_level_colored })
          }
        />
      </SettingsGroup>
    </SettingsStack>
  );
}
