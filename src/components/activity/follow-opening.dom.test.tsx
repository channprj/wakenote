// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { followOpening } from "./follow-opening";

const VIEW = { top: 100, height: 400 };
let resized: () => void;
let row = { top: 0, height: 40 };
let bar = 0;

beforeEach(() => {
  vi.useFakeTimers();
  row = { top: 440, height: 40 };
  bar = 0;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe() {}
      disconnect() {
        resized = () => {};
      }
    },
  );
  Element.prototype.scrollBy = function (this: Element, ...[, y]: unknown[]) {
    this.scrollTop += Number(y);
  } as Element["scrollBy"];
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      if (this.matches("[data-slot=page-body]")) {
        return new DOMRect(0, VIEW.top, 800, VIEW.height);
      }
      if (this.matches("[data-slot=page-floating]")) {
        return new DOMRect(0, 0, 800, bar);
      }
      return new DOMRect(0, row.top - body().scrollTop, 800, row.height);
    },
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const body = () => document.querySelector("[data-slot=page-body]")!;
function open() {
  render(
    <div>
      <div data-slot="page-body">
        <ul>
          <li>
            <button type="button">Open</button>
          </li>
        </ul>
      </div>
      <div data-slot="page-floating" />
    </div>,
  );
  followOpening(screen.getByRole("button"));
}
const grow = (height: number) => {
  row.height = height;
  resized();
};

it("scrolls only as far as the growing row needs", () => {
  open();
  grow(45);
  expect(body().scrollTop).toBe(0);
  grow(100);
  expect(body().scrollTop).toBe(48);
  grow(200);
  expect(body().scrollTop).toBe(148);
});

it("keeps the row above a floating bar", () => {
  bar = 80;
  open();
  grow(100);
  expect(body().scrollTop).toBe(120);
});

it("shows the beginning of a row taller than the page", () => {
  open();
  grow(900);
  expect(body().scrollTop).toBe(332);
});

it("goes back up when a row that closed above pulled it out of view", () => {
  open();
  body().scrollTop = 400;
  resized();
  expect(body().scrollTop).toBe(332);
});

it("leaves the page to the reader who scrolls, and stops by itself", () => {
  open();
  grow(100);
  fireEvent.wheel(body());
  grow(200);
  expect(body().scrollTop).toBe(48);

  cleanup();
  row = { top: 440, height: 40 };
  open();
  vi.advanceTimersByTime(1000);
  grow(200);
  expect(body().scrollTop).toBe(0);
});
