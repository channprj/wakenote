import { EllipsisIcon, PlusIcon } from "lucide-react";
import { RadioGroup } from "radix-ui";
import { type ReactNode, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import type { HotkeyRecorder } from "@/hooks/use-hotkey-recorder";
import { type Shown, t, type Text, translate } from "@/i18n";
import {
  AS_SPOKEN_MODE,
  defaultModePrompt,
  deleteMode,
  duplicateMode,
  findMode,
  isBuiltInMode,
  modeName,
  moveMode,
  outputModes,
} from "@/lib/output-modes";
import { textRoute } from "@/lib/text-route";
import type { AppSnapshot, OutputMode } from "@/lib/types";
import { ConfirmDialog } from "./ConfirmDialog";
import { HotkeyRow, KeyCaps } from "./DictationHotkeys";
import { neighborFocus } from "./focus-neighbor";
import type { ModeEditorTarget } from "./ModeEditor";
import { OutputModePreview } from "./OutputModePreview";
import { settingId } from "./setting-id";
import { OpenSettingButton, ProviderNotice } from "./SettingNotice";
import {
  SettingsDisclosure,
  SettingsGroup,
  SettingSwitch,
} from "./settings-controls";
import type { SettingsActions } from "./types";

const SPOKEN =
  "Um, so can you, uh, send me the Q3 report by Friday? No wait, Thursday. I want to check the numbers before the client call.";

/** Each example is what the mode's instructions make of the spoken sentence. */
const BUILT_INS: Record<string, { description: Text; example?: Text }> = {
  [AS_SPOKEN_MODE]: { description: "Typed as you say it, without AI." },
  clean: {
    description: "Removes fillers and repetition.",
    example:
      "So can you send me the Q3 report by Thursday? I want to check the numbers before the client call.",
  },
  business: {
    description: "Courteous writing for work.",
    example:
      "Could you please send me the Q3 report by Thursday? I would like to check the numbers before the client call.",
  },
  casual: {
    description: "A relaxed message to a colleague.",
    example:
      "Can you send me the Q3 report by Thursday? I'd like to check the numbers before the client call.",
  },
  friend: {
    description: "A warm chat message to a friend.",
    example:
      "Can you send me the Q3 report by Thursday? I wanna check the numbers before the client call",
  },
  prompt: {
    description: "An instruction for an AI assistant.",
    example:
      "Write a message asking for the Q3 report by Thursday. Mention that I want to check the numbers before the client call.",
  },
  writing: {
    description: "Connected written prose.",
    example:
      "Can you send me the Q3 report by Thursday, so that I can check the numbers before the client call?",
  },
  concise: {
    description: "The main points, kept short.",
    example:
      "Can you send the Q3 report by Thursday? Need to check numbers before client call.",
  },
  unslop: {
    description: "Removes padded, machine-like phrasing.",
    example:
      "Can you send me the Q3 report by Thursday? I want to check the numbers before the client call.",
  },
  robot: {
    description: "A clipped status report.",
    example:
      "Request: send Q3 report by Thursday. Reason: check numbers before client call.",
  },
};

export function OutputModeSettings({
  snapshot,
  actions,
  recorder,
  onEdit,
}: {
  snapshot: AppSnapshot;
  actions: SettingsActions;
  recorder: HotkeyRecorder;
  onEdit: (target: ModeEditorTarget) => void;
}) {
  const { settings } = snapshot;
  const off = !settings.dictation_enabled;
  const route = textRoute(snapshot, "text_transform");
  const modes = outputModes(settings);
  const selected = findMode(settings, settings.dictation_mode);
  const deleting = useRef<{ mode: OutputMode; opener: HTMLElement | null }>(
    null,
  );
  /** Set once the deletion is confirmed. */
  const focusNeighbor = useRef<(() => boolean) | null>(null);
  const [confirming, setConfirming] = useState(false);

  return (
    <SettingsGroup
      title="Output mode"
      description={t(
        route.provider === "custom"
          ? "How AI rewrites what you say before it is typed. Every mode except As spoken sends your words to your chat server; provider charges may apply. If that fails, the original text is typed, unless translation is on."
          : "How AI rewrites what you say before it is typed. Every mode except As spoken sends your words to OpenRouter; provider charges may apply. If that fails, the original text is typed, unless translation is on.",
      )}
    >
      <ModeList
        label="Output mode"
        value={selected.id}
        disabled={off}
        onValueChange={(dictation_mode) =>
          void actions.onPatch({ dictation_mode })
        }
      >
        {modes.map((mode, index) => (
          <ModeRow
            key={mode.id}
            mode={mode}
            shortcut={settings.mode_shortcuts[mode.id]}
            first={index === 0}
            last={index === modes.length - 1}
            onEdit={(opener) => onEdit({ id: mode.id, opener })}
            onDuplicate={() =>
              void actions.onPatch(duplicateMode(settings, mode.id))
            }
            onMove={(offset) =>
              void actions.onPatch(moveMode(settings, mode.id, offset))
            }
            onDelete={(opener) => {
              deleting.current = { mode, opener };
              focusNeighbor.current = null;
              setConfirming(true);
            }}
          />
        ))}
      </ModeList>
      {selected.id !== AS_SPOKEN_MODE && route.blockedReason ? (
        <ProviderNotice
          feature={t("{mode} mode", { mode: modeName(selected) })}
          reason={translate(route.blockedReason)}
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
        <Button
          size="sm"
          variant="outline"
          onClick={(event) => onEdit({ id: null, opener: event.currentTarget })}
        >
          <PlusIcon data-icon="inline-start" />
          {t("Add mode")}
        </Button>
        <p className="min-w-60 flex-1 text-xs text-muted-foreground prose-text">
          {t(
            "To have a mode write in another language, say so in its instructions, such as “Write in English”.",
          )}
        </p>
      </div>
      <HotkeyRow
        field="mode_cycle_shortcut"
        label="Next mode shortcut"
        description="Each press selects the next mode in the list."
        recordingHint="Press the new keys, with a main key such as M. Esc cancels."
        value={settings.mode_cycle_shortcut}
        resetTo=""
        recorder={recorder}
        disabled={off}
      />
      <SettingSwitch
        label="Natural wording"
        description="Simplifies stiff or repetitive phrasing. Applies to every mode except As spoken and Clean up, in dictation and in Transcript output mode."
        checked={settings.dictation_natural_wording}
        onCheckedChange={(dictation_natural_wording) =>
          void actions.onPatch({ dictation_natural_wording })
        }
      />
      <OutputModePreview snapshot={snapshot} />
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("Delete “{name}”?", {
          name: deleting.current?.mode.name ?? "",
        })}
        description="Its instructions and shortcut are removed. Anything set to this mode goes back to As spoken. This cannot be undone."
        action="Delete mode"
        onConfirm={() => {
          const { opener } = deleting.current!;
          focusNeighbor.current =
            opener && neighborFocus(opener, "[data-mode]", "[data-mode-menu]");
          void actions.onPatch(deleteMode(settings, deleting.current!.mode.id));
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // The row's menu button leaves with the deleted mode.
          if (focusNeighbor.current) focusNeighbor.current();
          else deleting.current?.opener?.focus();
        }}
      />
    </SettingsGroup>
  );
}

/** The mode of saved transcripts, on the Transcription page. */
export function TranscriptModeSetting({
  snapshot,
  onPatch,
}: {
  snapshot: AppSnapshot;
  onPatch: SettingsActions["onPatch"];
}) {
  const { settings } = snapshot;
  const route = textRoute(snapshot, "text_transform");
  const selected = findMode(settings, settings.transcription_mode);
  const nameOf = (mode: OutputMode) =>
    mode.id === AS_SPOKEN_MODE ? t("Keep as transcribed") : modeName(mode);

  return (
    <>
      <SettingsDisclosure
        title="Transcript output mode"
        description="AI edits final recordings and imported files in this mode. If editing fails, the original text is kept."
        value={nameOf(selected)}
      >
        <ModeList
          label="Transcript output mode"
          value={selected.id}
          onValueChange={(transcription_mode) =>
            void onPatch({ transcription_mode })
          }
        >
          {outputModes(settings).map((mode) => (
            <ModeOption
              key={mode.id}
              mode={mode}
              name={nameOf(mode)}
              description={
                mode.id === AS_SPOKEN_MODE
                  ? "Saved without AI editing."
                  : BUILT_INS[mode.id]?.description
              }
            />
          ))}
        </ModeList>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
          <OpenSettingButton section="dictation" setting="Output mode">
            {t("Edit modes")}
          </OpenSettingButton>
          <p className="min-w-60 flex-1 text-xs text-muted-foreground prose-text">
            {t("Modes are added and edited in Dictation.")}
          </p>
        </div>
      </SettingsDisclosure>
      {selected.id !== AS_SPOKEN_MODE && route.blockedReason ? (
        <ProviderNotice
          feature={t("{mode} mode", { mode: modeName(selected) })}
          reason={translate(route.blockedReason)}
        />
      ) : null}
    </>
  );
}

function ModeList({
  label,
  value,
  disabled,
  onValueChange,
  children,
}: {
  label: Text;
  value: string;
  disabled?: boolean;
  onValueChange: (id: string) => void;
  children: ReactNode;
}) {
  return (
    <div
      data-setting={settingId(label)}
      className="scroll-mt-24 py-2 data-[flash=true]:animate-flash"
    >
      <p className="grid grid-cols-[1rem_1fr] gap-x-3 px-4 pb-2 text-sm text-muted-foreground prose-text">
        <span className="col-start-2">
          {t("You say: “{sentence}”", { sentence: t(SPOKEN) })}
        </span>
      </p>
      <RadioGroup.Root
        aria-label={translate(label)}
        value={value}
        disabled={disabled}
        onValueChange={onValueChange}
      >
        {children}
      </RadioGroup.Root>
    </div>
  );
}

function ModeRow({
  mode,
  shortcut,
  first,
  last,
  onEdit,
  onDuplicate,
  onMove,
  onDelete,
}: {
  mode: OutputMode;
  shortcut: string | undefined;
  first: boolean;
  last: boolean;
  onEdit: (opener: HTMLElement) => void;
  onDuplicate: () => void;
  onMove: (offset: -1 | 1) => void;
  onDelete: (opener: HTMLElement | null) => void;
}) {
  const menuRef = useRef<HTMLButtonElement>(null);
  /** A dialog opened from the menu keeps the focus it takes. */
  const handedOff = useRef(false);
  const builtIn = isBuiltInMode(mode.id);
  const standard = mode.id === AS_SPOKEN_MODE;
  const name = modeName(mode);

  return (
    <ModeOption
      mode={mode}
      name={name}
      description={BUILT_INS[mode.id]?.description}
      shortcut={shortcut}
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton
            ref={menuRef}
            data-mode-menu
            label={t("{name} actions", { name })}
            tooltip={t("Actions")}
            className="mt-1.5 mr-3"
          >
            <EllipsisIcon />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-auto min-w-44"
          onCloseAutoFocus={(event) => {
            if (handedOff.current) event.preventDefault();
            handedOff.current = false;
          }}
        >
          <DropdownMenuItem
            onSelect={() => {
              handedOff.current = true;
              onEdit(menuRef.current!);
            }}
          >
            {t(standard ? "Set shortcut…" : "Edit…")}
          </DropdownMenuItem>
          {standard ? null : (
            <DropdownMenuItem onSelect={onDuplicate}>
              {t("Duplicate")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem disabled={first} onSelect={() => onMove(-1)}>
            {t("Move up")}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={last} onSelect={() => onMove(1)}>
            {t("Move down")}
          </DropdownMenuItem>
          {builtIn ? null : (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => {
                  handedOff.current = true;
                  onDelete(menuRef.current);
                }}
              >
                {t("Delete…")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </ModeOption>
  );
}

/** One choice of a `ModeList`, with what the mode makes of the sentence. */
function ModeOption({
  mode,
  name,
  description,
  shortcut,
  children,
}: {
  mode: OutputMode;
  name: Shown;
  description?: Text;
  shortcut?: string;
  children?: ReactNode;
}) {
  const id = useId();
  const builtIn = isBuiltInMode(mode.id);
  const example = BUILT_INS[mode.id]?.example;
  const line = !builtIn
    ? mode.prompt || t("No instructions yet.")
    : mode.prompt !== defaultModePrompt(mode.id)
      ? t("Uses your edited instructions.")
      : example && translate(example);

  return (
    <div
      data-mode={mode.id}
      className="flex items-start transition-colors hover:bg-accent"
    >
      <RadioGroup.Item
        value={mode.id}
        aria-labelledby={`${id}-name`}
        aria-describedby={`${id}-detail`}
        className="group grid min-w-0 flex-1 grid-cols-[1rem_1fr] items-start gap-x-3 py-2 pr-2 pl-4 text-left text-sm outline-none last:pr-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-55"
      >
        <span
          aria-hidden="true"
          className="mt-0.5 grid size-4 place-items-center rounded-full border border-control transition-colors group-data-[state=checked]:border-primary group-data-[state=checked]:bg-primary"
        >
          <RadioGroup.Indicator className="size-1.5 rounded-full bg-primary-foreground" />
        </span>
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
            <span
              id={`${id}-name`}
              title={name}
              className="max-w-full truncate font-medium"
            >
              {name}
            </span>
            {description ? (
              <span className="text-xs text-muted-foreground">
                {translate(description)}
              </span>
            ) : null}
          </span>
          {shortcut ? <KeyCaps shortcut={shortcut} small /> : null}
        </span>
        <span
          id={`${id}-detail`}
          className="col-start-2 line-clamp-2 text-muted-foreground transition-colors prose-text group-data-[state=checked]:text-foreground empty:hidden"
        >
          {line}
        </span>
      </RadioGroup.Item>
      {children}
    </div>
  );
}
