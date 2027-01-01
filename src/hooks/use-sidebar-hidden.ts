import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "wakenote.sidebar-hidden";

function remembered(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

/** Whether the user put the sidebar away, kept for the next start. */
export function useSidebarHidden() {
  const [hidden, setHidden] = useState(remembered);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, String(hidden));
    } catch {
      // Without storage the sidebar is back at the next start.
    }
  }, [hidden]);
  const toggle = useCallback(() => setHidden((current) => !current), []);
  return [hidden, toggle] as const;
}
