import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TRANSCRIPTION_LANGUAGE_OPTIONS } from "@/lib/transcription-languages";
import type { TranscriptionLanguage } from "@/lib/types";
import { SettingRow } from "./settings-controls";

/** Languages to expect while detecting. Several can be chosen at once. */
export function LanguageHintsRow({
  value,
  onChange,
  label = "Transcription language hints",
  description = "Choose the languages you speak. They guide detection, and other languages are still recognized.",
  disabled = false,
}: {
  value: readonly TranscriptionLanguage[];
  onChange: (languages: TranscriptionLanguage[]) => void | Promise<void>;
  label?: string;
  description?: string;
  disabled?: boolean;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected = TRANSCRIPTION_LANGUAGE_OPTIONS.filter((option) =>
    value.includes(option.value),
  );
  // One save at a time, so the next choice adds to the saved hints.
  const change = async (languages: TranscriptionLanguage[]) => {
    setSaving(true);
    setError(null);
    try {
      await onChange(languages);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };
  return (
    <SettingRow
      label={label}
      disabled={disabled}
      description={
        error ? (
          <span role="alert" className="text-destructive">
            {error}
          </span>
        ) : (
          description
        )
      }
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            aria-label={label}
            disabled={disabled || saving}
            className="max-w-56 min-w-[min(12rem,100%)] justify-between"
          >
            <span className="truncate">
              {selected.map((option) => option.label).join(", ") ||
                "Auto-detect"}
            </span>
            <ChevronDownIcon className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" aria-label={label}>
          {TRANSCRIPTION_LANGUAGE_OPTIONS.map((option) => (
            <DropdownMenuCheckboxItem
              key={option.value}
              checked={value.includes(option.value)}
              disabled={disabled || saving}
              onSelect={(event) => event.preventDefault()}
              onCheckedChange={(checked) =>
                void change(
                  checked
                    ? [...value, option.value]
                    : value.filter((language) => language !== option.value),
                )
              }
            >
              {option.label}
            </DropdownMenuCheckboxItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={disabled || saving || selected.length === 0}
            onSelect={() => void change([])}
          >
            Auto-detect (no hints)
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SettingRow>
  );
}
