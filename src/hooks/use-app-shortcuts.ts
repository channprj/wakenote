import { useEffect, useRef } from "react";
import { PRIMARY_NAV, type PrimaryRoute } from "@/lib/navigation";
import { isPrimaryModifier } from "@/lib/primary-modifier";

export interface AppShortcutHandlers {
  onNavigate: (route: PrimaryRoute) => void;
  onToggleCommands: () => void;
  onZoomIn: () => void;
}

/** ⌘K commands, ⌘, settings, ⌘1–⌘6 pages, ⌘= beside the menu's ⌘+. */
export function useAppShortcuts(handlers: AppShortcutHandlers) {
  const current = useRef(handlers);
  current.current = handlers;
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (!isPrimaryModifier(event) || event.altKey || event.shiftKey) return;
      // Physical keys: with a Korean layout `event.key` is a Hangul letter.
      const digit = event.code.match(/^Digit([1-9])$/);
      if (event.code === "KeyK") {
        current.current.onToggleCommands();
      } else if (event.code === "Comma") {
        current.current.onNavigate("settings");
      } else if (event.code === "Equal") {
        current.current.onZoomIn();
      } else if (digit && PRIMARY_NAV[Number(digit[1]) - 1]) {
        current.current.onNavigate(PRIMARY_NAV[Number(digit[1]) - 1].id);
      } else {
        return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
}
