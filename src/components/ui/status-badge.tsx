import type { ComponentProps } from "react";
import type { StatusTone } from "@/lib/status-summary";
import { cn } from "@/lib/utils";
import { Badge } from "./badge";

const toneVariant: Record<StatusTone, ComponentProps<typeof Badge>["variant"]> =
  {
    neutral: "outline",
    primary: "default",
    success: "outline",
    warning: "outline",
    danger: "destructive",
  };

const toneClass: Record<StatusTone, string> = {
  neutral: "border-transparent bg-foreground/7 text-muted-foreground",
  primary: "bg-primary/14 text-primary",
  success: "border-transparent bg-success/14 text-success",
  warning: "border-transparent bg-warning/14 text-warning",
  danger: "bg-destructive/14 text-destructive",
};

export function StatusBadge({
  tone,
  className,
  ...props
}: ComponentProps<typeof Badge> & { tone: StatusTone }) {
  return (
    <Badge
      data-tone={tone}
      variant={toneVariant[tone]}
      className={cn("max-w-full", toneClass[tone], className)}
      {...props}
    />
  );
}
