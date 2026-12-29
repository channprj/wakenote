import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { TRANSCRIPTION_LANGUAGE_OPTIONS } from "@/lib/transcription-languages";
import type { TranscriptionLanguage } from "@/lib/types";
import { cn } from "@/lib/utils";

export function LanguageHintsControl({
  value,
  onChange,
  label = "Transcription language hints",
  description = "Soniox can use several expected languages. Hints guide recognition without restricting it. Clear all hints for automatic detection.",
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
    // Looks like the setting rows around it inside a settings group, and like a
    // plain form field elsewhere.
    <div className="flex min-w-0 flex-col items-start gap-x-6 gap-y-2 in-data-[slot=settings-group]:min-h-12 in-data-[slot=settings-group]:flex-row in-data-[slot=settings-group]:items-center in-data-[slot=settings-group]:px-4 in-data-[slot=settings-group]:py-2.5">
      <div className={cn("min-w-0 flex-1", disabled && "opacity-55")}>
        <div className="text-sm font-medium">{label}</div>
        <p className="mt-0.5 text-xs text-muted-foreground prose-text">
          {description}
        </p>
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            aria-label={label}
            disabled={disabled || saving}
            className="max-w-full min-w-40 justify-between in-data-[slot=settings-group]:max-w-[60%]"
          >
            <span className="truncate">
              {selected.map((option) => option.label).join(", ") ||
                "Auto-detect"}
            </span>
            <ChevronDown className="text-muted-foreground" />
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
    </div>
  );
}
