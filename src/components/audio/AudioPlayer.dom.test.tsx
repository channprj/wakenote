// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const loadAudioWaveform = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tauri-client", async (original) => ({
  ...(await original<typeof import("@/lib/tauri-client")>()),
  loadAudioWaveform,
}));
vi.mock("@/lib/audio-playback", () => ({
  initialAudioPlaybackSource: () => null,
  audioPlaybackUrlFromPath: async (path: string) => `asset://${path}`,
}));

import { AudioPlayer } from "./AudioPlayer";

const playing = new WeakSet<HTMLMediaElement>();

beforeEach(() => {
  loadAudioWaveform.mockReset().mockResolvedValue({ peaks: [0.5] });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(
    async function (this: HTMLMediaElement) {
      playing.add(this);
    },
  );
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    if (!playing.delete(this)) return;
    queueMicrotask(() => fireEvent.pause(this));
  });
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(
    function (this: HTMLMediaElement) {
      return !playing.has(this);
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Harness({ path, onEnded }: { path: string; onEnded?: () => void }) {
  const [paused, setPaused] = useState(false);
  return (
    <AudioPlayer
      path={path}
      label="Recording player"
      title="09:00"
      paused={paused}
      onPausedChange={setPaused}
      onEnded={onEnded}
    />
  );
}

const element = () => document.querySelector("audio")!;

describe("AudioPlayer", () => {
  it("names the page's key for play and pause in its tooltip", () => {
    const player = (props: { paused: boolean; playKey?: string }) => (
      <AudioPlayer
        path="/a.m4a"
        label="Recording player"
        title="09:00"
        onPausedChange={vi.fn()}
        {...props}
      />
    );
    const view = render(player({ paused: true, playKey: "K" }));
    expect(screen.getByRole("button", { name: "Play recording" }).title).toBe(
      "Play (K)",
    );
    view.rerender(player({ paused: false }));
    expect(screen.getByRole("button", { name: "Pause recording" }).title).toBe(
      "Pause",
    );
  });

  it("keeps playing when the recording is replaced", async () => {
    const view = render(<Harness path="/a.wav" />, { wrapper: StrictMode });
    await act(async () => {});
    expect(element().getAttribute("src")).toBe("asset:///a.wav");
    expect(element().paused).toBe(false);

    view.rerender(<Harness path="/b.wav" />);
    await act(async () => {});

    expect(element().getAttribute("src")).toBe("asset:///b.wav");
    expect(element().paused).toBe(false);
    expect(
      screen.getByRole("button", { name: "Pause recording" }),
    ).toBeTruthy();
  });

  it("releases the recording when it closes", async () => {
    const view = render(<Harness path="/a.wav" />);
    await act(async () => {});
    const audio = element();
    view.unmount();

    expect(audio.paused).toBe(true);
    expect(audio.hasAttribute("src")).toBe(false);
    expect(HTMLMediaElement.prototype.load).toHaveBeenCalled();
  });

  it("stops at the end unless the page continues with another recording", async () => {
    render(<Harness path="/a.wav" />);
    await act(async () => {});
    fireEvent.ended(element());
    expect(screen.getByRole("button", { name: "Play recording" })).toBeTruthy();
    cleanup();

    const onEnded = vi.fn();
    render(<Harness path="/a.wav" onEnded={onEnded} />);
    await act(async () => {});
    fireEvent.ended(element());
    expect(onEnded).toHaveBeenCalledOnce();
    expect(
      screen.getByRole("button", { name: "Pause recording" }),
    ).toBeTruthy();
  });

  it("does not decode a waveform for hours of audio", async () => {
    render(<Harness path="/meeting.wav" />);
    await act(async () => {});
    vi.spyOn(element(), "duration", "get").mockReturnValue(3 * 60 * 60);
    fireEvent.loadedMetadata(element());

    expect(loadAudioWaveform).not.toHaveBeenCalled();
  });

  it("stays muted for the next recording until the sound is turned on", async () => {
    const mute = () => screen.getByRole("button", { name: "Mute" });
    const first = render(<Harness path="/a.wav" />);
    await act(async () => {});
    fireEvent.click(mute());
    expect(element().muted).toBe(true);
    first.unmount();

    render(<Harness path="/b.wav" />);
    await act(async () => {});
    expect(element().muted).toBe(true);
    expect(mute().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(mute());
    expect(element().muted).toBe(false);
  });

  it("says when the recording cannot be played", async () => {
    render(<Harness path="/missing.wav" />);
    await act(async () => {});
    fireEvent.error(element());

    expect(screen.getByRole("alert").textContent).toBe(
      "This recording could not be played.",
    );
    expect(screen.getByRole("button", { name: "Play recording" })).toBeTruthy();
  });
});
