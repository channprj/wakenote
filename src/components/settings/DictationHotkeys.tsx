import {
  ArrowBigUpIcon,
  ChevronUpIcon,
  CommandIcon,
  type LucideIcon,
  OptionIcon,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import type { HotkeyField, HotkeyRecorder } from "@/hooks/use-hotkey-recorder";
import { formatDictationShortcut } from "@/lib/dictation-shortcut";
import { cn } from "@/lib/utils";
import { SettingRow } from "./settings-controls";

const MODIFIER_SYMBOLS: Readonly<Record<string, LucideIcon>> = {
  Control: ChevronUpIcon,
  Option: OptionIcon,
  Shift: ArrowBigUpIcon,
  Command: CommandIcon,
};

/** A hotkey drawn as the keys to press. */
export function KeyCaps({
  shortcut,
  pressed = false,
  small = false,
}: {
  shortcut: string;
  pressed?: boolean;
  /** Fits a line of text, as in a list. */
  small?: boolean;
}) {
  const name = formatDictationShortcut(shortcut);
  return (
    <span
      role="img"
      aria-label={name}
      className="flex min-w-0 flex-wrap justify-end gap-1"
    >
      {name.split(" + ").map((key) => {
        const Symbol = MODIFIER_SYMBOLS[key.replace(/^(?:Left|Right) /, "")];
        return (
          <kbd
            key={key}
            className={cn(
              "inline-flex items-center justify-center border border-b-2 bg-muted font-sans font-medium whitespace-nowrap transition-colors",
              small
                ? "h-5 min-w-5 gap-1 rounded-[5px] px-1.5 text-2xs"
                : "h-9 min-w-9 gap-1.5 rounded-md px-2.5 text-base",
              pressed && "border-primary bg-primary/10 text-primary",
            )}
          >
            {Symbol ? (
              <Symbol
                className={cn(
                  small ? "size-3" : "size-3.5",
                  !pressed && "text-muted-foreground",
                )}
              />
            ) : null}
            {key}
          </kbd>
        );
      })}
    </span>
  );
}

/** One global hotkey: its keys, and a button that records new ones in place. */
export function HotkeyRow({
  field,
  label,
  description,
  recordingHint = "Press the new keys, or only modifiers and let go. Esc cancels.",
  value,
  recorder,
  disabled,
  resetTo,
  stacked = false,
}: {
  field: HotkeyField;
  label: string;
  description: string;
  recordingHint?: string;
  value: string;
  recorder: HotkeyRecorder;
  disabled: boolean;
  /** Value of the second button: empty clears, anything else is the default. */
  resetTo: string;
  /** Puts the keys under the text, where the row is narrow. */
  stacked?: boolean;
}) {
  const recording = recorder.recording === field;
  const problem =
    !disabled && recorder.problem?.field === field
      ? recorder.problem.message
      : null;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const unavailable = disabled || (recorder.recording !== null && !recording);
  // The button receives the keys. WebKit does not focus it on a click.
  useEffect(() => {
    if (recording) buttonRef.current?.focus();
  }, [recording]);

  return (
    <SettingRow
      label={label}
      disabled={disabled}
      className="min-h-16"
      stacked={stacked || "narrow"}
      description={
        problem ? (
          <span role="alert" className="text-destructive">
            {problem}
          </span>
        ) : recording ? (
          <span role="status">{recordingHint}</span>
        ) : (
          description
        )
      }
    >
      <div className={stacked ? "flex items-center gap-2" : "contents"}>
        <span className={cn("contents", disabled && "*:opacity-45")}>
          {recording ? (
            recorder.held ? (
              <KeyCaps shortcut={recorder.held} pressed />
            ) : (
              <span className="inline-flex h-9 items-center gap-2 rounded-md border border-dashed border-primary px-3 text-base font-medium whitespace-nowrap text-primary">
                <span className="size-1.5 animate-pulse-dot rounded-full bg-primary" />
                Press keys
              </span>
            )
          ) : value ? (
            <KeyCaps shortcut={value} />
          ) : (
            <span className="text-sm whitespace-nowrap text-muted-foreground">
              Not set
            </span>
          )}
        </span>
        <Button
          ref={buttonRef}
          type="button"
          size="sm"
          variant="outline"
          aria-label={`${recording ? "Cancel recording" : value ? "Change" : "Set"} ${label}`}
          aria-invalid={problem ? true : undefined}
          aria-disabled={recorder.busy || undefined}
          disabled={unavailable}
          onClick={() =>
            void (recording ? recorder.cancel() : recorder.start(field))
          }
          onKeyDown={recorder.onKeyDown}
          onKeyUp={recorder.onKeyUp}
          onBlur={() => {
            if (recording) void recorder.cancel();
          }}
        >
          {recording ? "Cancel" : value ? "Change" : "Set"}
        </Button>
        {!recording && value !== resetTo ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={
              resetTo ? `Reset ${label} to default` : `Clear ${label}`
            }
            aria-disabled={recorder.busy || undefined}
            disabled={unavailable}
            onClick={() => {
              // This button goes away once the value is reset.
              buttonRef.current?.focus();
              void recorder.set(field, resetTo);
            }}
          >
            {resetTo ? "Reset" : "Clear"}
          </Button>
        ) : null}
      </div>
    </SettingRow>
  );
}
