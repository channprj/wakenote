// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CopyButton } from "./copy-button";

const writeText = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("CopyButton", () => {
  it("copies text built on demand and confirms for a moment", async () => {
    render(<CopyButton label="Copy transcript" text={() => "hello"} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy transcript" }));
    });

    expect(writeText).toHaveBeenCalledWith("hello");
    expect(screen.getByRole("status").textContent).toBe("Copied");
    act(() => vi.runAllTimers());
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("does not claim success when the clipboard refuses", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    render(<CopyButton iconOnly label="Copy" text="hello" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    });

    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("leaves no timer behind when it unmounts", async () => {
    const { unmount } = render(<CopyButton text="hello" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    });
    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });
});
