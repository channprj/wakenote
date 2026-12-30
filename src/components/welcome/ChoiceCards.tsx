import { type ReactNode, useId } from "react";
import { cn } from "@/lib/utils";

/** One choice out of a few, each shown as a card with a picture. */
export function ChoiceCards<Value extends string>({
  label,
  hideLabel = false,
  value,
  options,
  onValueChange,
  className,
}: {
  label: string;
  hideLabel?: boolean;
  value: Value;
  options: { value: Value; label: string; lang?: string; picture: ReactNode }[];
  onValueChange: (value: Value) => void;
  className?: string;
}) {
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend
        className={cn(
          "mb-2 text-sm font-medium text-muted-foreground",
          hideLabel && "sr-only",
        )}
      >
        {label}
      </legend>
      <div className={cn("grid gap-3", className)}>
        {options.map((option) => (
          <label
            key={option.value}
            lang={option.lang}
            className="group/choice relative overflow-hidden rounded-xl border bg-card transition-[background-color,border-color,box-shadow] hover:border-control has-checked:border-primary has-checked:ring-1 has-checked:ring-primary has-focus-visible:ring-3 has-focus-visible:ring-focus"
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onValueChange(option.value)}
              className="absolute size-0 opacity-0"
            />
            {option.picture}
            <span className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm font-medium">
              {option.label}
              <span
                aria-hidden="true"
                className="size-4 rounded-full border border-control transition-[border-width,border-color] group-has-checked/choice:border-5 group-has-checked/choice:border-primary"
              />
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
