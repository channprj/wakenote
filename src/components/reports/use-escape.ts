import { useEffect, useRef } from "react";
import { isComposingKey } from "@/lib/composition";

/**
 * Runs `onEscape` for an Escape nothing else has used: an open menu or dialog
 * closes first, and a text field keeps the key.
 */
export function useEscape(active: boolean, onEscape: () => void) {
  const handler = useRef(onEscape);
  useEffect(() => {
    handler.current = onEscape;
  });
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (isComposingKey(event)) return;
      if ((event.target as Element).closest?.("input, textarea")) return;
      handler.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active]);
}
