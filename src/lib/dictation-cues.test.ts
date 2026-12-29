import { afterEach, describe, expect, it, vi } from "vitest";
import { createCuePlayer } from "./dictation-cues";

class FakeAudio extends EventTarget {
  static all: FakeAudio[] = [];
  play = vi.fn().mockResolvedValue(undefined);
  pause = vi.fn();
  removeAttribute = vi.fn();
  constructor(readonly src: string) {
    super();
    FakeAudio.all.push(this);
  }
}

class FakeContext {
  static all: FakeContext[] = [];
  close = vi.fn().mockResolvedValue(undefined);
  createMediaElementSource = () => ({ connect: vi.fn() });
  constructor() {
    FakeContext.all.push(this);
  }
}

function setup() {
  FakeAudio.all = [];
  FakeContext.all = [];
  const gains: number[] = [];
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal(
    "GainNode",
    class {
      connect = vi.fn();
      constructor(_: unknown, { gain }: { gain: number }) {
        gains.push(gain);
      }
    },
  );
  return { player: createCuePlayer(), gains };
}

afterEach(() => vi.unstubAllGlobals());

describe("cue player", () => {
  it("plays the file and loudness dictation uses, one at a time", async () => {
    const { player, gains } = setup();
    await player.play("start", "original", "large");
    expect(FakeAudio.all[0].src).toContain("dictation-start.wav");
    expect(gains).toEqual([1.45]);
    await player.play("end", "alternative", "small");
    expect(FakeAudio.all[0].pause).toHaveBeenCalledOnce();
    expect(FakeContext.all[0].close).toHaveBeenCalledOnce();
    expect(FakeAudio.all[1].src).toContain("dict-end-0.mp3");
  });

  it("releases the audio output when the cue ends or the page closes", async () => {
    const { player } = setup();
    await player.play("stop", "alternative", "medium");
    FakeAudio.all[0].dispatchEvent(new Event("ended"));
    player.stop();
    expect(FakeContext.all[0].close).toHaveBeenCalledOnce();
    await player.play("stop", "alternative", "muted");
    expect(FakeAudio.all).toHaveLength(1);
  });

  it("reports a cue that cannot play, but not one that was replaced", async () => {
    const { player } = setup();
    vi.stubGlobal(
      "Audio",
      class extends FakeAudio {
        play = vi.fn().mockRejectedValue(new Error("No output device"));
      },
    );
    await expect(player.play("start", "original", "small")).rejects.toThrow(
      "No output device",
    );
    const replaced = player.play("start", "original", "small");
    player.stop();
    await expect(replaced).resolves.toBeUndefined();
  });
});
