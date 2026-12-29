import type { ReactNode } from "react";

export function AppFrame({
  sidebar,
  children,
}: {
  sidebar: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      data-slot="app-frame"
      className="flex h-full min-w-0 bg-background text-foreground"
    >
      {sidebar}
      <main
        data-slot="app-viewport"
        className="relative min-w-0 flex-1 overflow-hidden"
      >
        {children}
      </main>
    </div>
  );
}
