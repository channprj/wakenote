import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  levelsFromPayload,
  type OverlayAction,
  type OverlayCaptionSnapshot,
} from "./overlay-state";

/** Follows the backend's overlay events. Returns the function that stops. */
export function followOverlayEvents(
  dispatch: (action: OverlayAction) => void,
  onLevels: (levels: number[]) => void,
): () => void {
  let stopped = false;
  let captionSeen = false;
  const unlisteners: Array<() => void> = [];

  const follow = async (name: string, handle: (payload: unknown) => void) => {
    const unlisten = await listen(name, ({ payload }) => {
      if (!stopped) handle(payload);
    });
    if (stopped) unlisten();
    else unlisteners.push(unlisten);
  };
  const followCaption = (name: string, hidden: boolean) =>
    follow(name, (payload) => {
      captionSeen = true;
      dispatch({ type: "caption", payload, hidden });
    });

  void (async () => {
    await Promise.all([
      followCaption("overlay-caption-updated", false),
      followCaption("overlay-caption-hidden", true),
      follow("dictation-overlay-state", (payload) =>
        dispatch({ type: "dictation", payload, now: performance.now() }),
      ),
      follow("dictation-overlay-level", (payload) =>
        onLevels(levelsFromPayload(payload)),
      ),
      follow("overlay-state", (payload) => {
        if ((payload as { state?: unknown } | null)?.state === "hidden") {
          dispatch({ type: "windowHidden" });
        }
      }),
    ]);
    if (stopped) return;
    try {
      const snapshot = await invoke<OverlayCaptionSnapshot>(
        "overlay_caption_snapshot",
      );
      // An event that arrived meanwhile is newer than this answer.
      if (!stopped && !captionSeen) {
        dispatch({ type: "caption", payload: snapshot, hidden: false });
      }
    } catch (error) {
      console.warn("[wakenote overlay] snapshot failed:", error);
    }
  })();

  return () => {
    stopped = true;
    for (const unlisten of unlisteners) unlisten();
  };
}
