import { CheckIcon, CopyIcon } from "lucide-react";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { IconButton } from "./icon-button";

const COPIED_MS = 1_600;

/** Copies text; `copied` stays true briefly. Failures show a toast. */
export function useCopy() {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async (text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      toast.error(t("Could not copy to the clipboard"));
      return false;
    }
    window.clearTimeout(timer.current);
    setCopied(true);
    timer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
    return true;
  };
  return { copied, copy };
}

function CopyGlyph({ copied }: { copied: boolean }) {
  const icon =
    "col-start-1 row-start-1 transition-[opacity,scale] duration-180 ease-out-soft";
  return (
    <span className="grid" data-icon="inline-start" aria-hidden="true">
      <CopyIcon className={cn(icon, copied && "scale-50 opacity-0")} />
      <CheckIcon
        className={cn(icon, "text-primary", !copied && "scale-50 opacity-0")}
      />
    </span>
  );
}

/** Copy control whose icon turns into a check. `text` may be built on demand. */
export function CopyButton({
  text,
  label = t("Copy"),
  iconOnly = false,
  ...props
}: Omit<ComponentProps<typeof Button>, "onClick" | "children"> & {
  text: string | (() => string);
  label?: string;
  iconOnly?: boolean;
}) {
  const { copied, copy } = useCopy();
  const onClick = () => void copy(typeof text === "string" ? text : text());
  const announcement = (
    <span role="status" className="sr-only">
      {copied ? t("Copied") : ""}
    </span>
  );
  return iconOnly ? (
    <>
      <IconButton label={label} onClick={onClick} {...props}>
        <CopyGlyph copied={copied} />
      </IconButton>
      {announcement}
    </>
  ) : (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={onClick}
        {...props}
      >
        <CopyGlyph copied={copied} />
        {label}
      </Button>
      {announcement}
    </>
  );
}
