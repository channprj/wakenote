// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "@/lib/app-state";
import type { AppSettings } from "@/lib/types";
import { GeneralSettings } from "./GeneralSettings";

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as typeof ResizeObserver;
});
afterEach(cleanup);

function renderGeneral(overrides: Partial<AppSettings> = {}) {
  const onPatch = vi.fn();
  render(
    <GeneralSettings
      settings={{ ...defaultSettings(), ...overrides }}
      onPatch={onPatch}
    />,
  );
  return onPatch;
}

describe("GeneralSettings", () => {
  it("offers each language in its own words, and the one of the Mac", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    Element.prototype.hasPointerCapture = vi.fn();
    const user = userEvent.setup();
    const onPatch = renderGeneral();

    const language = screen.getByRole("combobox", { name: "App language" });
    expect(language.textContent).toBe("System · English");
    await user.click(language);
    expect(
      screen.getAllByRole("option").map(({ textContent }) => textContent),
    ).toEqual(["System · English", "English", "한국어"]);
    await user.click(screen.getByRole("option", { name: "한국어" }));
    expect(onPatch).toHaveBeenCalledExactlyOnceWith({ app_language: "ko" });
  });

  it("switches the theme, accent and density with one click each", async () => {
    const user = userEvent.setup();
    const onPatch = renderGeneral();

    await user.click(screen.getByRole("radio", { name: "System" }));
    expect(onPatch).toHaveBeenLastCalledWith({ theme_mode: "system" });
    await user.click(screen.getByRole("radio", { name: "Violet" }));
    expect(onPatch).toHaveBeenLastCalledWith({ theme_primary_color: "violet" });
    await user.click(screen.getByRole("radio", { name: "Compact" }));
    expect(onPatch).toHaveBeenLastCalledWith({ interface_density: "compact" });
  });

  it("keeps the current choice when it is pressed again", async () => {
    const onPatch = renderGeneral({ theme_mode: "dark" });

    await userEvent.setup().click(screen.getByRole("radio", { name: "Dark" }));
    expect(onPatch).not.toHaveBeenCalled();
  });

  it("offers the menu bar input level, off by default", async () => {
    const onPatch = renderGeneral();
    const toggle = screen.getByRole("switch", {
      name: "Show input level in menu bar",
    });

    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await userEvent.setup().click(toggle);

    expect(onPatch).toHaveBeenCalledWith({ show_menu_bar_level: true });
  });

  it("offers the dB unit while the menu bar level is shown, on by default", async () => {
    const unit = () => screen.getByRole("switch", { name: "Show dB unit" });
    renderGeneral();
    expect(unit().getAttribute("aria-checked")).toBe("true");
    expect((unit() as HTMLButtonElement).disabled).toBe(true);
    cleanup();

    const onPatch = renderGeneral({ show_menu_bar_level: true });
    expect((unit() as HTMLButtonElement).disabled).toBe(false);
    await userEvent.setup().click(unit());
    expect(onPatch).toHaveBeenCalledWith({ show_menu_bar_level_unit: false });
  });

  it("offers the colored level instead of the status dot, off by default", async () => {
    const colored = () =>
      screen.getByRole("switch", {
        name: "Color the level instead of the status dot",
      });
    renderGeneral();
    expect(colored().getAttribute("aria-checked")).toBe("false");
    expect((colored() as HTMLButtonElement).disabled).toBe(true);
    cleanup();

    const onPatch = renderGeneral({ show_menu_bar_level: true });
    expect((colored() as HTMLButtonElement).disabled).toBe(false);
    await userEvent.setup().click(colored());
    expect(onPatch).toHaveBeenCalledWith({ menu_bar_level_colored: true });
  });

  it("disables the menu bar input level while the menu bar icon is hidden", () => {
    renderGeneral({ show_tray_icon: false, show_menu_bar_level: true });

    const toggle = screen.getByRole("switch", {
      name: "Show input level in menu bar",
    });
    expect((toggle as HTMLButtonElement).disabled).toBe(true);
  });
});
