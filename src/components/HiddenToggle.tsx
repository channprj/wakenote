import { EyeOffIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ListVisibilityMode } from "./ListVisibilityToolbar";

/**
 * Switches a list between its normal items and the ones hidden from it. It
 * stays out of the way until something is hidden.
 */
export function HiddenToggle({
  mode,
  hiddenCount,
  onModeChange,
}: {
  mode: ListVisibilityMode;
  hiddenCount: number;
  onModeChange: (mode: ListVisibilityMode) => void;
}) {
  const showingHidden = mode === "hidden";
  if (!showingHidden && hiddenCount === 0) return null;
  return (
    <Button
      type="button"
      size="sm"
      variant={showingHidden ? "secondary" : "ghost"}
      aria-pressed={showingHidden}
      title={showingHidden ? "Back to the list" : "Show hidden items"}
      onClick={() => onModeChange(showingHidden ? "visible" : "hidden")}
    >
      <EyeOffIcon data-icon="inline-start" />
      Hidden
      <span className="text-muted-foreground tabular-nums">{hiddenCount}</span>
    </Button>
  );
}
