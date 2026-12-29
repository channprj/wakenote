import type { ReactNode } from "react";
import type { PrimaryRoute } from "@/lib/navigation";

/** Builds only the open page; the others hold no state, media, or listeners. */
export function AppPageRouter({
  route,
  pages,
}: {
  route: PrimaryRoute;
  pages: Record<PrimaryRoute, () => ReactNode>;
}) {
  return pages[route]();
}
