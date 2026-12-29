// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import {
  installSettingsDom,
  makeActions,
  SettingsHarness as SettingsPage,
} from "@/test-fixtures/settings-harness";

installSettingsDom();

describe("SettingsPage tabs", () => {
  it("connects the selected settings tab to an existing tab panel", () => {
    render(
      <SettingsPage
        section="models"
        onSectionChange={() => {}}
        snapshot={mockSnapshot()}
        actions={makeActions()}
      />,
    );

    const tab = screen.getByRole("tab", { name: "Transcription" });
    const panelId = tab.getAttribute("aria-controls");
    expect(panelId).toBeTruthy();
    expect(document.getElementById(panelId!)).toBe(
      screen.getByRole("tabpanel"),
    );
  });

  it("reports settings tab changes through the controlled section contract", async () => {
    const onSectionChange = vi.fn();
    render(
      <SettingsPage
        section="general"
        onSectionChange={onSectionChange}
        snapshot={mockSnapshot()}
        actions={makeActions()}
      />,
    );

    await userEvent.click(screen.getByRole("tab", { name: "Audio" }));
    expect(onSectionChange).toHaveBeenCalledWith("audio");
  });

  it("preserves the exact General patch key", async () => {
    const actions = makeActions();
    render(
      <SettingsPage
        section="general"
        onSectionChange={() => {}}
        snapshot={mockSnapshot()}
        actions={actions}
      />,
    );

    await userEvent.click(
      screen.getByRole("switch", { name: "Launch at login" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({ launch_at_login: true });
  });
});
