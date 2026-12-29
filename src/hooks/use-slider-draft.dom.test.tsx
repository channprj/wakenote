// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSliderDraft } from "./use-slider-draft";

afterEach(cleanup);

describe("useSliderDraft", () => {
  it("saves once, on release, and ignores outside changes while held", () => {
    const onCommit = vi.fn();
    const { result, rerender } = renderHook(
      ({ value }) => useSliderDraft(value, onCommit),
      { initialProps: { value: 10 } },
    );
    act(() => {
      result.current.sliderProps.onPointerDown();
      result.current.sliderProps.onValueChange([20]);
      result.current.sliderProps.onValueChange([30]);
    });
    rerender({ value: 12 });
    expect(result.current.draft).toBe(30);
    act(() => result.current.sliderProps.onValueCommit([30]));
    expect(onCommit.mock.calls).toEqual([[30]]);
  });

  it("follows outside changes again after a press that moved nothing", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useSliderDraft(value, vi.fn()),
      { initialProps: { value: 10 } },
    );
    act(() => {
      result.current.sliderProps.onPointerDown();
      result.current.sliderProps.onPointerUp();
    });
    rerender({ value: 40 });
    expect(result.current.draft).toBe(40);
  });
});
