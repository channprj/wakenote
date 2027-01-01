// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { TextSizeSetting } from "./TextSizeSetting";

const widest = vi.hoisted(() => ({ value: 300 }));
vi.mock("@/lib/page-zoom", () => ({ useWidestZoom: () => widest.value }));

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers();
  widest.value = 300;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
const slider = () => screen.getByRole("slider", { name: "Text size" });
const settle = () => act(() => vi.advanceTimersByTime(1000));

describe("TextSizeSetting", () => {
  it("saves the last of several presses once, when they have stopped", () => {
    const onValueChange = vi.fn();
    render(<TextSizeSetting value={100} onValueChange={onValueChange} />);

    press("Larger text");
    press("Larger text");
    press("Larger text");
    press("Smaller text");
    expect(slider().getAttribute("aria-valuetext")).toBe("120%");
    expect(onValueChange).not.toHaveBeenCalled();

    settle();
    expect(onValueChange.mock.calls).toEqual([[120]]);
  });

  it("moves with the arrow keys, from an end to the other, and no further", () => {
    const onValueChange = vi.fn();
    render(<TextSizeSetting value={100} onValueChange={onValueChange} />);

    fireEvent.keyDown(slider(), { key: "ArrowRight" });
    expect(slider().getAttribute("aria-valuenow")).toBe("110");
    fireEvent.keyDown(slider(), { key: "End" });
    press("Larger text");
    expect(slider().getAttribute("aria-valuenow")).toBe("300");
    fireEvent.keyDown(slider(), { key: "Home" });
    press("Smaller text");
    settle();
    expect(onValueChange.mock.calls).toEqual([[50]]);
  });

  it("goes to the next ten from a size between two", () => {
    const { rerender } = render(
      <TextSizeSetting value={125} onValueChange={vi.fn()} />,
    );
    press("Larger text");
    expect(slider().getAttribute("aria-valuenow")).toBe("130");
    rerender(<TextSizeSetting value={150} onValueChange={vi.fn()} />);
    rerender(<TextSizeSetting value={125} onValueChange={vi.fn()} />);
    press("Smaller text");
    expect(slider().getAttribute("aria-valuenow")).toBe("120");
  });

  it("returns to 100% from the percentage and follows a change from outside", () => {
    const onValueChange = vi.fn();
    const { rerender } = render(
      <TextSizeSetting value={150} onValueChange={onValueChange} />,
    );
    press("150%, back to 100%");
    settle();
    expect(onValueChange.mock.calls).toEqual([[100]]);

    rerender(<TextSizeSetting value={90} onValueChange={onValueChange} />);
    expect(slider().getAttribute("aria-valuenow")).toBe("90");
  });

  it("waits while the slider is held", () => {
    const onValueChange = vi.fn();
    render(<TextSizeSetting value={100} onValueChange={onValueChange} />);
    slider().setPointerCapture = vi.fn();
    slider().hasPointerCapture = vi.fn();
    press("Larger text");
    fireEvent.pointerDown(slider());
    settle();
    expect(onValueChange).not.toHaveBeenCalled();
    fireEvent.pointerUp(slider());
    settle();
    expect(onValueChange.mock.calls).toEqual([[110]]);
  });

  it("saves a choice made just before the page is left", () => {
    const onValueChange = vi.fn();
    const { unmount } = render(
      <TextSizeSetting value={100} onValueChange={onValueChange} />,
    );
    press("Smaller text");
    unmount();
    settle();
    expect(onValueChange.mock.calls).toEqual([[90]]);
  });

  it("says when the window has no room for the chosen size", () => {
    widest.value = 223;
    render(<TextSizeSetting value={220} onValueChange={vi.fn()} />);
    expect(screen.queryByText(/has room for/)).toBeNull();
    press("Larger text");
    expect(
      screen.getByText(
        "This window has room for 223%. Make it wider to see 230%.",
      ),
    ).toBeTruthy();
  });
});
