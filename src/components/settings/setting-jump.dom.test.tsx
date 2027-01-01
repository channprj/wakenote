// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-ignore Vitest runs this CSS assertion in Node; app tsconfig omits Node types.
import { readFileSync } from "node:fs";
import { verbatim } from "@/i18n";
import { revealSetting } from "./setting-id";
import {
  SettingRow,
  SettingsDisclosure,
  SettingsGroup,
} from "./settings-controls";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("jumping to a setting", () => {
  it("opens the folded group, scrolls to the row, and focuses its control", () => {
    vi.useFakeTimers();
    const { container } = render(
      <SettingsGroup title={verbatim("Timing")}>
        <SettingsDisclosure title={verbatim("Advanced timing")}>
          <SettingRow label={verbatim("Silence end (ms)")}>
            <button type="button">Change</button>
          </SettingRow>
        </SettingsDisclosure>
      </SettingsGroup>,
    );
    const toggle = screen.getByRole("button", { name: /Advanced timing/ });
    const row = container.querySelector<HTMLElement>(
      '[data-setting="silence-end-ms"]',
    )!;
    row.scrollIntoView = vi.fn();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    act(() => {
      revealSetting(container, "Silence end (ms)");
      vi.runAllTimers();
    });

    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(row.scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement?.textContent).toBe("Change");
  });

  it("focuses the setting's own control, not a button in its label", () => {
    vi.useFakeTimers();
    const { container } = render(
      <SettingRow
        label="Threshold"
        help={verbatim("How loud speech has to be")}
      >
        <input aria-label="Threshold" />
      </SettingRow>,
    );
    revealSetting(container, "Threshold");
    act(() => void vi.runAllTimers());
    expect(document.activeElement?.tagName).toBe("INPUT");
  });

  it("starts at the top of a setting taller than the page and shows its current value", () => {
    vi.useFakeTimers();
    const { container } = render(
      <div data-setting="output-mode">
        <button type="button" role="radio" aria-checked="false">
          As spoken
        </button>
        <button type="button" role="radio" aria-checked="true">
          Robot
        </button>
      </div>,
    );
    const row = container.querySelector<HTMLElement>("[data-setting]")!;
    const current = screen.getByRole("radio", { name: "Robot" });
    Object.defineProperty(row, "offsetHeight", {
      value: window.innerHeight + 1,
    });
    row.scrollIntoView = vi.fn();
    current.scrollIntoView = vi.fn();
    revealSetting(container, "Output mode");
    act(() => void vi.runAllTimers());

    expect(row.scrollIntoView).toHaveBeenCalledWith({ block: "start" });
    expect(current.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    expect(document.activeElement).toBe(current);
  });

  it("focuses the row when its control is turned off", () => {
    vi.useFakeTimers();
    const { container } = render(
      <SettingRow label="Show dB unit">
        <button type="button" role="switch" aria-checked="false" disabled />
      </SettingRow>,
    );
    revealSetting(container, "Show dB unit");
    act(() => void vi.runAllTimers());
    expect(document.activeElement).toBe(
      container.querySelector('[data-setting="show-db-unit"]'),
    );
  });

  it("goes to the deciding setting when the one searched for is hidden", () => {
    vi.useFakeTimers();
    const { container } = render(
      <SettingRow label={verbatim("Provider")}>
        <button type="button">Chat server</button>
      </SettingRow>,
    );
    revealSetting(container, "OpenRouter model", "Provider");
    act(() => void vi.runAllTimers());
    expect(document.activeElement?.textContent).toBe("Chat server");
  });

  it("goes to the top for a section, which may be open and scrolled down", () => {
    const { container } = render(<SettingRow label="Threshold" />);
    container.scrollTop = 400;
    expect(() => revealSetting(container, "Audio")()).not.toThrow();
    expect(container.scrollTop).toBe(0);
  });

  it("leaves the mark on the row out of reduced motion", () => {
    vi.useFakeTimers();
    const css: string = readFileSync("src/styles/base.css", "utf8");
    const stopped = css.match(
      /prefers-reduced-motion: reduce\) \{\s*(\*:not\([^)]*\))/,
    )![1];
    const { container } = render(<SettingRow label="Threshold" />);
    const row = container.querySelector<HTMLElement>("[data-setting]")!;
    expect(row.matches(stopped)).toBe(true);
    revealSetting(container, "Threshold");
    act(() => void vi.runAllTimers());
    expect(row.matches(stopped)).toBe(false);
  });
});
