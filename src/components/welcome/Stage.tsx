import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** The frame that every demo plays in. Its glow answers what is held down. */
export function Stage({
  active = false,
  className,
  children,
}: {
  active?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className="relative">
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -inset-10 bg-[radial-gradient(closest-side,var(--primary),transparent)] transition-opacity duration-240",
          active ? "opacity-20" : "opacity-6",
        )}
      />
      <div
        className={cn(
          "relative h-84 overflow-hidden rounded-2xl border bg-card shadow-pop",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}
