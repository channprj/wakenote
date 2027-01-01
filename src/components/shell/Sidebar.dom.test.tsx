// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { AppSidebar } from "./AppSidebar";

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as typeof ResizeObserver;
});
afterEach(cleanup);

const sidebar = (activeRoute: "reports" | "meetings") => (
  <AppSidebar
    activeRoute={activeRoute}
    queueAttentionCount={2}
    queueAttentionTone="danger"
    onNavigate={() => {}}
    onOpenCommands={() => {}}
  />
);

it("puts a new highlight in place and slides it only between two items", () => {
  const transitions: string[] = [];
  Object.defineProperty(HTMLElement.prototype, "offsetTop", {
    configurable: true,
    get(this: HTMLElement) {
      if (this.tagName === "SPAN") transitions.push(this.style.transition);
      return 0;
    },
  });
  const { rerender } = render(sidebar("reports"));
  const highlight = document.querySelector<HTMLElement>("nav > span");
  expect(transitions).toEqual(["none"]);
  expect(highlight?.style.transition).toBe("");
  rerender(sidebar("meetings"));
  expect(transitions).toEqual(["none"]);
});

it("shows a hint for the keyboard but not for focus that the app moved", async () => {
  const user = userEvent.setup();
  render(sidebar("reports"));
  const settings = screen.getByRole("button", { name: "Settings" });
  settings.focus();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.queryByRole("tooltip")).toBeNull();

  await user.tab({ shift: true });
  expect((await screen.findByRole("tooltip")).textContent).toContain(
    "Webhooks",
  );
});

it("keeps the highlight on its item when the density changes", () => {
  const resized: Array<() => void> = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resized.push(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  let top = 102;
  Object.defineProperty(HTMLElement.prototype, "offsetTop", {
    configurable: true,
    get: () => top,
  });
  render(sidebar("reports"));
  const highlight = document.querySelector<HTMLElement>("nav > span");
  expect(highlight?.style.transform).toBe("translateY(102px)");

  top = 90;
  act(() => resized.forEach((changed) => changed()));
  vi.unstubAllGlobals();

  expect(highlight?.style.transform).toBe("translateY(90px)");
});
