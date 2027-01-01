// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import { primaryModifierEventInit, shortcutHint } from "@/lib/primary-modifier";
import {
  installSettingsDom,
  makeActions,
  SettingsHarness,
} from "@/test-fixtures/settings-harness";

installSettingsDom();

it.each(["background", "배경"])(
  "leads with the best match for %j, however it was entered",
  (text) => {
    render(
      <SettingsHarness
        section="general"
        snapshot={mockSnapshot()}
        actions={makeActions()}
      />,
    );
    const field = screen.getByPlaceholderText("Search settings");
    for (const value of ["tray", text]) {
      fireEvent.change(field, { target: { value } });
    }
    const [first, second] = screen.getAllByRole("option");
    expect(first.textContent).toBe("Bubble backgroundDictation");
    expect(first.getAttribute("aria-selected")).toBe("true");
    expect(second.getAttribute("aria-selected")).toBe("false");
  },
);

it("finds a setting from the keyboard", async () => {
  render(
    <SettingsHarness
      section="general"
      snapshot={mockSnapshot()}
      actions={makeActions()}
    />,
  );
  expect(screen.getByText(shortcutHint("F"))).toBeTruthy();
  fireEvent.keyDown(document.body, { code: "KeyF", ...primaryModifierEventInit() });
  const field = screen.getByPlaceholderText("Search settings");
  expect(document.activeElement).toBe(field);
  await userEvent.keyboard("launch");
  expect(screen.queryByText(shortcutHint("F"))).toBeNull();
  expect(screen.getByRole("option", { name: /Launch at login/ })).toBeTruthy();
});

it("opens a section that has the typed name", async () => {
  const onSectionChange = vi.fn();
  render(
    <SettingsHarness
      section="general"
      snapshot={mockSnapshot()}
      actions={makeActions()}
      onSectionChange={onSectionChange}
    />,
  );
  await userEvent.type(
    screen.getByPlaceholderText("Search settings"),
    "integrations",
  );
  expect(screen.getAllByRole("option")[0].textContent).toBe(
    "IntegrationsSection",
  );
  await userEvent.keyboard("{Enter}");
  expect(onSectionChange).toHaveBeenCalledExactlyOnceWith("integrations");
});

it("scrolls the page with Page Down and End instead of opening a section", async () => {
  const onSectionChange = vi.fn();
  render(
    <SettingsHarness
      section="audio"
      snapshot={mockSnapshot()}
      actions={makeActions()}
      onSectionChange={onSectionChange}
    />,
  );
  const page = document.querySelector('[data-slot="page-body"]')!;
  Object.defineProperties(page, {
    clientHeight: { value: 500 },
    scrollHeight: { value: 2_000 },
    scrollBy: { value: vi.fn() },
  });
  await userEvent.click(screen.getByRole("tab", { name: "Audio" }));
  await userEvent.keyboard("{PageDown}{End}");
  expect(page.scrollBy).toHaveBeenNthCalledWith(1, { top: 450 });
  expect(page.scrollBy).toHaveBeenNthCalledWith(2, { top: 2_000 });
  expect(onSectionChange).not.toHaveBeenCalled();

  await userEvent.keyboard("{ArrowDown}");
  expect(onSectionChange).toHaveBeenCalledExactlyOnceWith("models");
});
