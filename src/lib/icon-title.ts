import type { PointerEvent } from "react";

/**
 * Gives a button a hover title while `icons-only` hides its words. Put it on
 * the element that carries `icons-only`.
 */
export function titleIconsOnly({ target }: PointerEvent) {
  const button = (target as Element).closest<HTMLElement>(
    '[data-slot="button"]',
  );
  const words = button?.textContent?.trim();
  if (!button || !words) return;
  if (getComputedStyle(button).fontSize === "0px") button.title = words;
  else if (button.title === words) button.removeAttribute("title");
}
