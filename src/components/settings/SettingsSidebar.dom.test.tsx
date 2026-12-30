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
