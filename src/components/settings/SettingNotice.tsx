import { CircleAlertIcon, TriangleAlertIcon } from "lucide-react";
import type { ReactNode } from "react";

/** A problem with the rows above it, and the one thing that fixes it. */
export function SettingNotice({
  tone = "warning",
  action,
  children,
}: {
  tone?: "warning" | "danger";
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-12 items-center gap-2.5 px-4 py-2.5">
      {tone === "danger" ? (
        <CircleAlertIcon
          aria-hidden="true"
          className="size-4 shrink-0 text-destructive"
        />
      ) : (
        <TriangleAlertIcon
          aria-hidden="true"
          className="size-4 shrink-0 text-warning"
        />
      )}
      <p role="alert" className="min-w-0 flex-1 text-sm prose-text">
        {children}
      </p>
      {action}
    </div>
  );
}
