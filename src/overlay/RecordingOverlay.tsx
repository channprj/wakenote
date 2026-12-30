import { useEffect, useReducer, useState } from "react";
import { Caption } from "./Caption";
import { DictationCapsule } from "./DictationCapsule";
import { createLevelMeter } from "./level-meter";
import { followOverlayEvents } from "./overlay-events";
import {
  captionExitMs,
  initialOverlayState,
  reduceOverlay,
  visibleLayer,
} from "./overlay-state";

/** Rust hides the window 180 ms after dictation ends; the fade is shorter. */
const DICTATION_EXIT_MS = 160;

/** With 48 MB, WebKit still skipped most collections. */
const COLLECTION_HINT_BYTES = 64 * 1024 * 1024;

/**
 * Every level the backend sends runs a script, and WebKit keeps finished
 * scripts until tens of megabytes have built up. The size of this buffer makes
 * it collect at the next chance. Nothing writes to it, so it takes no memory.
 */
function requestCollection() {
  // The bundler would drop an unused `new ArrayBuffer`.
  Reflect.construct(ArrayBuffer, [COLLECTION_HINT_BYTES]);
}

export function RecordingOverlay() {
  const [state, dispatch] = useReducer(
    reduceOverlay,
    undefined,
    initialOverlayState,
  );
  const [meter] = useState(createLevelMeter);
  const { caption, captionExiting, captionGrowing, dictation } = state;

  useEffect(() => {
    if (!window.__TAURI_INTERNALS__) return;
    return followOverlayEvents(dispatch, meter.push);
  }, [meter]);

  const captionExit = captionExitMs(caption.style);
  useEffect(() => {
    if (!captionExiting) return;
    const timer = window.setTimeout(
      () => dispatch({ type: "captionLeft" }),
      captionExit,
    );
    return () => window.clearTimeout(timer);
  }, [captionExiting, captionExit, caption.generation]);

  const dictationLeaving = dictation?.leaving ?? false;
  useEffect(() => {
    if (!dictationLeaving) return;
    const timer = window.setTimeout(
      () => dispatch({ type: "dictationLeft" }),
      DICTATION_EXIT_MS,
    );
    return () => window.clearTimeout(timer);
  }, [dictationLeaving]);

  const layer = visibleLayer(state);
  const empty = layer === null;
  useEffect(() => {
    if (empty) requestCollection();
  }, [empty]);

  if (layer === "caption") {
    return (
      <Caption
        key={caption.source}
        caption={caption}
        exiting={captionExiting}
        growing={captionGrowing}
      />
    );
  }
  return layer === "dictation" && dictation ? (
    <DictationCapsule dictation={dictation} meter={meter} />
  ) : null;
}
