import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Checkbox } from "./checkbox";

/**
 * Selects or clears every row of a list. It stays in sight above the list, so
 * nobody has to find out first that rows can be selected. A single row needs
 * none.
 */
export function SelectAll({
  total,
  selected,
  disabled = false,
  onSelectAll,
  onClear,
  className,
}: {
  /** How many rows can be selected. */
  total: number;
  selected: number;
  disabled?: boolean;
  onSelectAll: () => void;
  onClear: () => void;
  className?: string;
}) {
  if (total < 2) return null;
  return (
    <label
      className={cn(
        "-mr-2 flex h-7 shrink-0 items-center gap-2 rounded-md px-2 text-sm whitespace-nowrap text-muted-foreground transition-colors not-has-disabled:hover:bg-accent not-has-disabled:hover:text-foreground has-disabled:opacity-50",
        className,
      )}
    >
      <Checkbox
        checked={
          selected >= total ? true : selected > 0 ? "indeterminate" : false
        }
        disabled={disabled}
        onCheckedChange={(checked) =>
          checked === true ? onSelectAll() : onClear()
        }
      />
      <span className="narrow:sr-only">{t("Select all")}</span>
    </label>
  );
}
