// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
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
  expect(screen.getByText("⌘F")).toBeTruthy();
  fireEvent.keyDown(document.body, { code: "KeyF", metaKey: true });
  const field = screen.getByPlaceholderText("Search settings");
  expect(document.activeElement).toBe(field);
  await userEvent.keyboard("launch");
  expect(screen.queryByText("⌘F")).toBeNull();
  expect(screen.getByRole("option", { name: /Launch at login/ })).toBeTruthy();
});
