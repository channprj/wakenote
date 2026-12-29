import { useEffect, useState } from "react";
import { audioPlaybackUrlFromPath } from "@/lib/audio-playback";

/** Length of a recording in seconds, read from its header without playing it. */
export function useAudioLength(path: string | null): number | null {
  const [seconds, setSeconds] = useState<number | null>(null);
  useEffect(() => {
    if (path === null) return;
    const audio = new Audio();
    let cancelled = false;
    const read = () => {
      if (Number.isFinite(audio.duration)) setSeconds(audio.duration);
    };
    audio.preload = "metadata";
    audio.addEventListener("loadedmetadata", read);
    audioPlaybackUrlFromPath(path).then(
      (url) => {
        if (!cancelled) audio.src = url;
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
      audio.removeEventListener("loadedmetadata", read);
      if (!audio.hasAttribute("src")) return;
      // WebKit keeps the stream open until the source is dropped.
      audio.removeAttribute("src");
      audio.load();
    };
  }, [path]);
  return seconds;
}
