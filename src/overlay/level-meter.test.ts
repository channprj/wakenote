// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLevelMeter } from "./level-meter";

const roundRect = vi.fn();
const loud = { levels: Array<number>(11).fill(0.9) };
let canvas: HTMLCanvasElement;
let reducedMotion: boolean;

/** Heights of the bars in the newest frame. */
function heights(): number[] {
  return roundRect.mock.calls.slice(-11).map((call) => call[3] as number);
}

beforeEach(() => {
  vi.useFakeTimers();
  reducedMotion = false;
  vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion }));
  roundRect.mockClear();
  canvas = document.createElement("canvas");
  canvas.getContext = vi.fn(() => ({
    beginPath: vi.fn(),
    clearRect: vi.fn(),
    fill: vi.fn(),
    roundRect,
    setTransform: vi.fn(),
  })) as unknown as HTMLCanvasElement["getContext"];
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("level meter", () => {
  it("raises the bars with the voice and lowers them when audio stops", () => {
    const meter = createLevelMeter();
    meter.attach(canvas);
    meter.show("live");
    vi.advanceTimersByTime(100);
    expect(Math.max(...heights())).toBe(3);
    expect(canvas.dataset.hearing).toBeUndefined();

    meter.push(loud.levels);
    vi.advanceTimersByTime(200);
    expect(Math.min(...heights())).toBeGreaterThan(8);
    expect(canvas.dataset.hearing).toBe("");

    vi.advanceTimersByTime(2_000);
    expect(Math.max(...heights())).toBe(3);
  });

  it("requests no frame for silence, and none once it is still or gone", () => {
    const meter = createLevelMeter();
    const detach = meter.attach(canvas);
    meter.show("live");
    vi.advanceTimersByTime(100);
    expect(vi.getTimerCount()).toBe(0);

    meter.show("busy");
    vi.advanceTimersByTime(5_000);
    expect(vi.getTimerCount()).toBe(1);
    meter.show("still");
    expect(vi.getTimerCount()).toBe(0);

    meter.show("busy");
    expect(vi.getTimerCount()).toBe(1);
    detach?.();
    expect(vi.getTimerCount()).toBe(0);
    meter.push(loud.levels);
    meter.show("busy");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("draws itself on a new canvas while it listens", () => {
    const meter = createLevelMeter();
    meter.attach(document.createElement("canvas"))?.();
    meter.show("live");
    meter.attach(canvas);
    vi.advanceTimersByTime(100);
    expect(heights()).toEqual(Array(11).fill(3));
  });

  it("starts the next recording from rest", () => {
    const meter = createLevelMeter();
    meter.attach(canvas);
    meter.show("live");
    meter.push(loud.levels);
    vi.advanceTimersByTime(100);
    meter.show("busy");
    meter.show("live");
    vi.advanceTimersByTime(16);
    expect(Math.max(...heights())).toBe(3);
    expect(canvas.dataset.hearing).toBeUndefined();
  });

  it("creates no motion query per frame", () => {
    const matchMedia = vi.fn(() => ({ matches: false }));
    vi.stubGlobal("matchMedia", matchMedia);
    const meter = createLevelMeter();
    meter.attach(canvas);
    meter.show("busy");
    vi.advanceTimersByTime(1_000);
    expect(roundRect.mock.calls.length).toBeGreaterThan(11 * 10);
    expect(matchMedia).toHaveBeenCalledTimes(1);
  });

  it("does not ripple when reduced motion is requested", () => {
    reducedMotion = true;
    const meter = createLevelMeter();
    meter.attach(canvas);
    meter.show("busy");
    vi.advanceTimersByTime(100);
    expect(Math.max(...heights())).toBe(3);
    expect(vi.getTimerCount()).toBe(0);
  });
});
