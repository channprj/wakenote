import { type RefObject, useEffect, useRef } from "react";
import { isComposingKey } from "@/lib/composition";
import { isPrimaryModifier } from "@/lib/primary-modifier";

const OPEN_DIALOG =
  ':is([role="dialog"], [role="alertdialog"]):not([data-state="closed"])';

/**
 * ⌘F: goes to a search field and selects its text, or runs a callback. A field
 * that is not on screen, or null, leaves the key alone. So does Control, which
 * moves the cursor in a text field and with ⌘ makes the window full screen.
 */
export function useFindShortcut(
  target: RefObject<HTMLInputElement | null> | (() => void) | null,
) {
  const latest = useRef(target);
  latest.current = target;
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      // Physical keys: with a Korean layout `event.key` is a Hangul letter.
      if (event.code !== "KeyF" || !isPrimaryModifier(event)) return;
      if (event.altKey || event.shiftKey || event.defaultPrevented) return;
      if (isComposingKey(event) || document.querySelector(OPEN_DIALOG)) return;
      const target = latest.current;
      if (typeof target === "function") target();
      else if (target?.current) {
        target.current.focus();
        target.current.select();
      } else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
}
