import stapling from "@/assets/sounds/dict-end-0.mp3";
import ding from "@/assets/sounds/dict-start-0.mp3";
import startBeep from "../../src-tauri/resources/dictation-start.wav";
import stopBeep from "../../src-tauri/resources/dictation-stop.wav";
import type { DictationCueSound, DictationCueVolume } from "./types";

export type DictationCue = "start" | "stop" | "end";

/** The files and gains the backend uses for the real cues in `main.rs`. */
const CUE_FILES: Record<DictationCue, Record<DictationCueSound, string>> = {
  start: { alternative: ding, original: startBeep },
  stop: { alternative: ding, original: stopBeep },
  end: { alternative: stapling, original: stopBeep },
};
const CUE_GAIN: Record<DictationCueVolume, number> = {
  muted: 0,
  small: 0.55,
  medium: 1,
  large: 1.45,
};

/** Plays one cue at a time in the settings, as loud as dictation plays it. */
export function createCuePlayer() {
  let stopCurrent = () => {};
  const stop = () => stopCurrent();
  const play = async (
    cue: DictationCue,
    sound: DictationCueSound,
    volume: DictationCueVolume,
  ) => {
    stop();
    if (volume === "muted") return;
    const audio = new Audio(CUE_FILES[cue][sound]);
    // An audio element alone cannot play louder than the file.
    const context = new AudioContext();
    const gain = new GainNode(context, { gain: CUE_GAIN[volume] });
    context.createMediaElementSource(audio).connect(gain);
    gain.connect(context.destination);
    let stopped = false;
    stopCurrent = () => {
      if (stopped) return;
      stopped = true;
      audio.pause();
      audio.removeAttribute("src");
      void context.close();
    };
    audio.addEventListener("ended", stopCurrent, { once: true });
    try {
      await audio.play();
    } catch (caught) {
      // Another cue replacing this one also rejects its play().
      if (stopped) return;
      stopCurrent();
      throw caught;
    }
  };
  return { play, stop };
}
