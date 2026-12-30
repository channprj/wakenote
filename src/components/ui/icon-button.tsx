import { type ComponentProps, type ReactNode, useState } from "react";
import { Button } from "./button";
import { Kbd } from "./kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

/** A button with only an icon. Its name is read aloud and shown as a tooltip. */
export function IconButton({
  label,
  tooltip = label,
  shortcut,
  side = "bottom",
  size = "icon-sm",
  variant = "ghost",
  children,
  onEscape,
  ...props
}: Omit<ComponentProps<typeof Button>, "aria-label" | "title" | "children"> & {
  label: string;
  /** Shorter than the name, where the row already shows what the name adds. */
  tooltip?: string;
  shortcut?: string;
  side?: ComponentProps<typeof TooltipContent>["side"];
  /** Escape closes the tooltip and goes no further, so a tooltip that offers
   * the key has to act on it. */
  onEscape?: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <Button
          type="button"
          size={size}
          variant={variant}
          aria-label={label}
          {...props}
          // A menu that opens on this press keeps the tooltip from closing.
          onPointerDownCapture={() => setOpen(false)}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side={side} onEscapeKeyDown={onEscape}>
        {tooltip}
        {shortcut ? <Kbd>{shortcut}</Kbd> : null}
      </TooltipContent>
    </Tooltip>
  );
}
