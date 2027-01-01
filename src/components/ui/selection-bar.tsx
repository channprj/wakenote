import { XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { t } from "@/i18n";
import { titleIconsOnly } from "@/lib/icon-title";
import { IconButton } from "./icon-button";

/** Actions for the selected rows. Pass it to `Page`'s `floating` slot. */
export function SelectionBar({
  count,
  onClear,
  children,
}: {
  count: number;
  onClear: () => void;
  children: ReactNode;
}) {
  return (
    <div
      role="toolbar"
      aria-label={t("Selection actions")}
      className="mx-auto flex w-fit max-w-full animate-rise-in items-center gap-1 rounded-xl bg-popover p-1.5 pl-3.5 text-popover-foreground shadow-pop narrow:icons-only"
      onPointerOver={titleIconsOnly}
    >
      <span role="status" className="mr-2 text-sm font-medium tabular-nums">
        {t("{count} selected", { count })}
      </span>
      {children}
      <IconButton
        label={t("Clear selection")}
        shortcut="Esc"
        side="top"
        onEscape={onClear}
        onClick={onClear}
      >
        <XIcon />
      </IconButton>
    </div>
  );
}
