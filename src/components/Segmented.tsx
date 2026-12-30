import type { LucideIcon } from "lucide-react";
import { ToggleGroup } from "radix-ui";
import { cn } from "@/lib/utils";

/** Two to four views of the same thing, one shown at a time. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; icon?: LucideIcon }>;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <ToggleGroup.Root
      type="single"
      aria-label={label}
      value={value}
      // Pressing the current choice reports an empty value.
      onValueChange={(next) => next && onChange(next as T)}
      className={cn("flex h-8 shrink-0 rounded-lg bg-muted p-0.5", className)}
    >
      {options.map(({ value: option, label: name, icon: Icon }) => (
        <ToggleGroup.Item
          key={option}
          value={option}
          className="flex items-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted-foreground transition-[color,background-color,box-shadow] duration-120 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-focus data-[state=on]:bg-segment data-[state=on]:text-foreground data-[state=on]:shadow-raised contrast-more:data-[state=on]:inset-ring contrast-more:data-[state=on]:inset-ring-control"
        >
          {Icon ? <Icon className="size-3.5" aria-hidden="true" /> : null}
          {name}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
