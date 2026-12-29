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

export function RecordingOverlay() {
  const [state, dispatch] = useReducer(
    reduceOverlay,
    undefined,
    initialOverlayState,
  );
  const [meter] = useState(createLevelMeter);
  const { caption, captionExiting, dictation } = state;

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
  if (layer === "caption") {
    return (
      <Caption
        key={`${caption.source}-${caption.generation}`}
        caption={caption}
        exiting={captionExiting}
      />
    );
  }
  return layer === "dictation" && dictation ? (
    <DictationCapsule dictation={dictation} meter={meter} />
  ) : null;
}
