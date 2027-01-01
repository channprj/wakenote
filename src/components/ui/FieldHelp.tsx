import { InfoIcon } from "lucide-react";
import { t } from "@/i18n";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

export function FieldHelp({
  label,
  description,
}: {
  label: string;
  description: string;
}) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label={t("About {label}", { label })}
        className="-mx-0.5 -my-0.5 grid size-target shrink-0 place-items-center rounded-full text-faint transition-colors hover:text-foreground aria-expanded:text-foreground"
      >
        <InfoIcon className="size-3.5" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-80 p-3.5 text-muted-foreground prose-text"
      >
        {description}
      </PopoverContent>
    </Popover>
  );
}
