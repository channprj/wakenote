import { RadioGroup } from "radix-ui";
import { useId, useRef } from "react";
import { textRoute } from "@/lib/text-route";
import type { AppSnapshot, DictationStyle } from "@/lib/types";
import { SETTING_REVEAL_EVENT, settingId } from "./setting-id";
import { ProviderNotice } from "./SettingNotice";
import {
  SettingsDisclosure,
  SettingsGroup,
  SettingSwitch,
} from "./settings-controls";
import { SettingsTextEditor } from "./SettingsTextEditor";
import type { SettingsActions } from "./types";
import { WritingStylePreview } from "./WritingStylePreview";

const SPOKEN =
  "Um, so can you, uh, send me the Q3 report by Friday? No wait, Thursday. I want to check the numbers before the client call.";

/** Each example is what the style's instructions make of the spoken sentence. */
const STYLES = [
  {
    value: "clean",
    label: "Clean up",
    description: "Removes filler words and repetition, and keeps your wording.",
    example:
      "So can you send me the Q3 report by Thursday? I want to check the numbers before the client call.",
  },
  {
    value: "writing",
    label: "Writing",
    description: "Turns speech into connected prose.",
    example:
      "Can you send me the Q3 report by Thursday, so that I can check the numbers before the client call?",
  },
  {
    value: "formal",
    label: "Business",
    description: "Formal writing for work email and reports.",
    example:
      "Please send me the Q3 report by Thursday. I would like to review the figures before the client call.",
  },
  {
    value: "casual",
    label: "Casual",
    description: "A relaxed message to a colleague.",
    example:
      "Can you get me the Q3 report by Thursday? Just want to check the numbers before the client call.",
  },
  {
    value: "concise",
    label: "Concise",
    description: "The main points in as few words as possible.",
    example: "Need Q3 report by Thursday to check numbers before client call.",
  },
  {
    value: "prompt",
    label: "AI prompt",
    description: "A request for an AI assistant.",
    example:
      "Draft a message asking for the Q3 report by Thursday. Mention that I want to check the numbers before the client call.",
  },
  {
    value: "custom",
    label: "Custom",
    description: "Follows your own instructions.",
    example: null,
  },
] as const satisfies ReadonlyArray<{
  value: Exclude<DictationStyle, "off">;
  label: string;
  description: string;
  example: string | null;
}>;

export function AutomaticEditing({
  snapshot,
  actions,
}: {
  snapshot: AppSnapshot;
  actions: SettingsActions;
}) {
  const { settings } = snapshot;
  const id = useId();
  const stylesRef = useRef<HTMLDivElement>(null);
  const route = textRoute(snapshot, "text_transform");
  // Without a chosen style, editing uses the instructions of Clean up.
  const style =
    STYLES.find(({ value }) => value === settings.dictation_style) ?? STYLES[0];

  return (
    <SettingsGroup
      title="Automatic editing"
      description="AI tidies your words before they are typed. Transcripts keep the original."
    >
      <SettingSwitch
        label="Auto-process dictation"
        description={`Sends what you say to ${route.provider === "custom" ? "your chat server" : "OpenRouter"} for editing. Provider charges may apply.`}
        help="If editing fails, WakeNote types the original text, unless translation is on."
        checked={settings.dictation_post_processing_enabled}
        disabled={!settings.dictation_enabled}
        onCheckedChange={(dictation_post_processing_enabled) => {
          if (dictation_post_processing_enabled) {
            stylesRef.current?.dispatchEvent(
              new CustomEvent(SETTING_REVEAL_EVENT, { bubbles: true }),
            );
          }
          void actions.onPatch({ dictation_post_processing_enabled });
        }}
      />
      {settings.dictation_post_processing_enabled && route.blockedReason ? (
        <ProviderNotice
          feature="Automatic editing"
          reason={route.blockedReason}
        />
      ) : null}
      <SettingsDisclosure
        title="Writing style"
        description={`${style.label}. ${style.description}${settings.transcription_post_processing_enabled ? " Also edits your transcripts." : ""}`}
        defaultOpen={settings.dictation_post_processing_enabled}
      >
        <div
          ref={stylesRef}
          data-setting={settingId("Dictation writing style")}
          className="py-2 data-[flash=true]:animate-flash"
        >
          <div className="grid grid-cols-[1rem_5rem_1fr] gap-x-3 px-4 py-2 text-sm">
            <span className="col-start-2 text-muted-foreground">You say</span>
            <p className="text-muted-foreground prose-text">{SPOKEN}</p>
          </div>
          <RadioGroup.Root
            aria-label="Dictation writing style"
            value={style.value}
          >
            {STYLES.map(({ value, label, description, example }) => (
              <RadioGroup.Item
                key={value}
                value={value}
                aria-labelledby={`${id}-${value}`}
                aria-describedby={`${id}-${value}-result`}
                // Arrow keys click too. A click can also save Clean up while it
                // is only the fallback.
                onClick={() => {
                  if (value !== settings.dictation_style) {
                    void actions.onPatch({ dictation_style: value });
                  }
                }}
                className="group grid w-full grid-cols-[1rem_5rem_1fr] items-start gap-x-3 px-4 py-2 text-left text-sm transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <span
                  aria-hidden="true"
                  className="mt-0.5 grid size-4 place-items-center rounded-full border border-input transition-colors group-focus-visible:ring-3 group-focus-visible:ring-ring/50 group-data-[state=checked]:border-primary group-data-[state=checked]:bg-primary"
                >
                  <RadioGroup.Indicator className="size-1.5 rounded-full bg-primary-foreground" />
                </span>
                <span id={`${id}-${value}`} className="font-medium">
                  {label}
                </span>
                <span
                  id={`${id}-${value}-result`}
                  className="text-muted-foreground transition-colors prose-text group-data-[state=checked]:text-foreground"
                >
                  {example ?? description}
                </span>
              </RadioGroup.Item>
            ))}
          </RadioGroup.Root>
        </div>
        {style.value === "prompt" ? (
          <p className="px-4 py-3 text-xs text-muted-foreground">
            Uses the prompt instructions under Enhanced Prompt.
          </p>
        ) : null}
        {style.value === "custom" ? (
          <SettingsTextEditor
            label="Custom instructions"
            description="Describe the tone, structure, or language you want. Leave blank to only remove filler words."
            value={settings.dictation_custom_instructions}
            rows={4}
            allowEmpty
            onSave={(dictation_custom_instructions) =>
              (actions.onSavePatch ?? actions.onPatch)({
                dictation_custom_instructions,
              })
            }
          />
        ) : null}
      </SettingsDisclosure>
      <SettingSwitch
        label="Natural wording"
        description="Simplifies stiff or repetitive phrasing. Works with every style and Enhanced Prompt."
        checked={settings.dictation_natural_wording}
        onCheckedChange={(dictation_natural_wording) =>
          void actions.onPatch({ dictation_natural_wording })
        }
      />
      <WritingStylePreview snapshot={snapshot} />
    </SettingsGroup>
  );
}
