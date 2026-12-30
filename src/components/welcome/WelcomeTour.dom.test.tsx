// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultPermissions, defaultSettings } from "@/lib/app-state";
import type { AppPermissions, AppSettings } from "@/lib/types";
import WelcomeTour from "./WelcomeTour";

const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
const title = () => screen.getByRole("heading", { level: 2 }).textContent;

function open(
  settings: Partial<AppSettings> = {},
  permissions: AppPermissions = defaultPermissions(),
  inputRunning = false,
) {
  const actions = {
    onPatch: vi.fn(),
    onAllow: vi.fn(),
    onStartInput: vi.fn(),
    onClose: vi.fn(),
  };
  render(
    <WelcomeTour
      open
      settings={{ ...defaultSettings(), ...settings }}
      permissions={permissions}
      inputRunning={inputRunning}
      {...actions}
    />,
  );
  return actions;
}

beforeEach(() => {
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("WelcomeTour", () => {
  it("asks for the language first and keeps the choice", () => {
    open();
    expect(title()).toBe("Choose your language");

    fireEvent.click(screen.getByRole("radio", { name: /한국어/ }));
    expect(title()).toBe("언어를 골라 주세요");
    press("계속");
    expect(title()).toBe("말하면 깨어나요");
    cleanup();

    open();
    expect(title()).toBe("언어를 골라 주세요");
  });

  it("walks through every feature with the arrow keys", () => {
    open();
    const seen = [title()];
    for (let step = 1; step < 9; step += 1) {
      fireEvent.keyDown(document.body, { code: "ArrowRight" });
      seen.push(title());
    }
    expect(new Set(seen).size).toBe(7);
    expect(title()).toBe("Allow what you want to use");
    fireEvent.keyDown(document.body, { code: "ArrowLeft" });
    expect(title()).toBe("Make it easy on your eyes");
  });

  it("turns a held button into a line of text", () => {
    vi.useFakeTimers();
    open();
    press("Continue");
    const line = "Let's ship the new version on Thursday.";

    fireEvent.pointerDown(screen.getByRole("button", { name: "Hold to speak" }));
    expect(screen.getByText("Recording")).toBeTruthy();
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.queryByText(line)).toBeNull();

    fireEvent.pointerUp(window);
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText(line)).toBeTruthy();
    expect(screen.getByText("Listening")).toBeTruthy();
  });

  it("answers the real keys until the real shortcut is on", () => {
    vi.useFakeTimers();
    const { onPatch } = open({ dictation_enabled: false });
    press(/^Step 3/);
    const field = screen.getByRole("textbox", { name: "Message" });

    fireEvent.keyDown(field, { key: "Shift", ctrlKey: true, shiftKey: true });
    fireEvent.keyUp(field, { key: "Shift", ctrlKey: true });
    act(() => vi.advanceTimersByTime(1000));
    expect((field as HTMLTextAreaElement).value).toBe(
      "Sure, you will have them by four.",
    );

    fireEvent.click(screen.getByRole("switch", { name: "Turn on this shortcut" }));
    expect(onPatch).toHaveBeenCalledWith({ dictation_enabled: true });
    cleanup();

    open({ dictation_enabled: true });
    press(/^Step 3/);
    fireEvent.keyDown(document.body, { ctrlKey: true, shiftKey: true });
    expect(screen.queryByText("Listening")).toBeNull();
  });

  it("finds words in the sample from ⌘K", () => {
    open();
    press(/^Step 5/);
    fireEvent.keyDown(document.body, { code: "KeyK", metaKey: true });
    const field = screen.getByRole("textbox", { name: "Search the sample" });
    expect(document.activeElement).toBe(field);

    fireEvent.change(field, { target: { value: "contract" } });
    expect(
      screen
        .getAllByText("contract", { selector: "mark" })
        .map((match) => match.closest("li")?.textContent),
    ).toEqual([
      "I will send the contract again this afternoon.Yesterday 16:20",
      "The contract runs until the end of March.December 11",
    ]);
    fireEvent.change(field, { target: { value: "zebra" } });
    expect(screen.getByRole("status").textContent).toContain("no such words");
  });

  it("offers only the permissions that are missing", () => {
    const permissions = defaultPermissions();
    permissions.microphone.status = "denied";
    const { onAllow, onClose, onStartInput } = open({}, permissions);
    press(/^Step 7/);

    expect(screen.getAllByText("Allowed")).toHaveLength(2);
    press("Allow: Microphone");
    expect(onAllow).toHaveBeenCalledWith("microphone");
    press("Look around first");
    expect(onClose).toHaveBeenCalledOnce();
    expect(onStartInput).not.toHaveBeenCalled();
  });

  it("ends with Done while input is already running", () => {
    const { onClose, onStartInput } = open({}, undefined, true);
    press(/^Step 7/);
    expect(screen.queryByRole("button", { name: "Start input" })).toBeNull();
    press("Done");
    expect(onClose).toHaveBeenCalledOnce();
    expect(onStartInput).not.toHaveBeenCalled();
  });
});
