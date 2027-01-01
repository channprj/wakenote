import { getCurrentWindow } from "@tauri-apps/api/window";
import { useSyncExternalStore } from "react";
import { INTERFACE_ZOOM } from "./appearance";

/** `MAIN_WINDOW_NARROWEST_PAGE` of main.rs. */
const NARROWEST_PAGE = 340;

let widest: number = INTERFACE_ZOOM.max;
const listeners = new Set<() => void>();

/**
 * Follows the size at which the window shows the page. It is measured, because
 * a narrow window shows less than the chosen "Text size".
 */
export async function followPageZoom() {
  const window = getCurrentWindow();
  let scale = await window.scaleFactor();
  const showPoint = () =>
    document.documentElement.style.setProperty(
      "--pt",
      `${scale / devicePixelRatio}px`,
    );
  const measure = async () => {
    const [nextScale, { width }] = await Promise.all([
      window.scaleFactor(),
      window.innerSize(),
    ]);
    scale = nextScale;
    showPoint();
    const fits = Math.floor((width / scale / NARROWEST_PAGE) * 100);
    widest = Math.min(Math.max(fits, 100), INTERFACE_ZOOM.max);
    listeners.forEach((listener) => listener());
  };
  addEventListener("resize", () => {
    // At once, so the new size is never drawn with the old point.
    showPoint();
    void measure();
  });
  await measure();
}

/** The largest "Text size" the window has room for. */
export function useWidestZoom(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => widest,
    () => widest,
  );
}
