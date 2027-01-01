// @vitest-environment jsdom

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import type { SettingsTarget } from "@/components/settings/SettingsPage";
import type { SettingsSection } from "@/lib/navigation";
import {
  installSettingsDom,
  makeActions,
  SettingsHarness as SettingsPage,
} from "@/test-fixtures/settings-harness";

installSettingsDom();

describe("Transcription settings", () => {
  it("uses shared multiple language hints for Soniox transcription and dictation", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.selected_model = "soniox-async-v5";
    snapshot.settings.dictation_model = "soniox-realtime-v5";
    snapshot.settings.dictation_enabled = true;
    const { rerender } = render(
      <SettingsPage
        section="models"
        snapshot={snapshot}
        actions={actions}
        onSectionChange={() => {}}
      />,
    );
    expect(
      screen.queryByRole("combobox", { name: "Transcription language" }),
    ).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Transcription language hints" }),
    );
    await user.click(
      screen.getByRole("menuitemcheckbox", { name: "Japanese" }),
    );
    expect(actions.onPatch).toHaveBeenCalledWith({
      transcription_language_hints: ["en", "ko", "ja"],
    });
    await user.keyboard("{Escape}");
    rerender(
      <SettingsPage
        section="dictation"
        snapshot={snapshot}
        actions={actions}
        onSectionChange={() => {}}
      />,
    );
    expect(
      screen.queryByRole("combobox", { name: "Dictation language" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Dictation language hints" })
        .textContent,
    ).toBe("English, Korean");
  });

  it("defaults transcript translation to Not set and disables it when the target is cleared", async () => {
    const user = userEvent.setup();
    const snapshot = mockSnapshot();
    const actions = makeActions();
    const { rerender } = render(
      <SettingsPage
        section="models"
        snapshot={snapshot}
        actions={actions}
        onSectionChange={() => {}}
      />,
    );
    const target = () =>
      screen.getByRole("combobox", {
        name: "Transcripts translation language",
      });
    const toggle = () =>
      screen.getByRole("switch", { name: "Translate transcripts" });
    expect(target().textContent).toBe("Not set");
    expect(toggle().hasAttribute("disabled")).toBe(true);
    await user.click(target());
    await user.click(screen.getByRole("option", { name: "Japanese" }));
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      transcription_translation_language: "ja",
    });
    snapshot.settings.transcription_translation_language = "ja";
    rerender(
      <SettingsPage
        section="models"
        snapshot={snapshot}
        actions={actions}
        onSectionChange={() => {}}
      />,
    );
    expect(toggle().hasAttribute("disabled")).toBe(false);
    await user.click(toggle());
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      transcription_translation_enabled: true,
    });
    snapshot.settings.transcription_translation_enabled = true;
    rerender(
      <SettingsPage
        section="models"
        snapshot={snapshot}
        actions={actions}
        onSectionChange={() => {}}
      />,
    );
    await user.click(target());
    await user.click(screen.getByRole("option", { name: "Not set" }));
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      transcription_translation_language: null,
      transcription_translation_enabled: false,
    });
  });

  it("chooses the transcript mode without touching dictation", async () => {
    const snapshot = mockSnapshot();
    snapshot.openrouter_key_configured = false;
    snapshot.settings.custom_modes = [
      { id: "haiku", name: "Haiku", prompt: "Write it as a haiku." },
    ];
    const actions = makeActions();
    const page = () => (
      <SettingsPage
        section="models"
        snapshot={{ ...snapshot, settings: { ...snapshot.settings } }}
        actions={actions}
      />
    );
    const { rerender } = render(page());
    const toggle = screen.getByRole("button", {
      name: /^Transcript output mode/,
    });
    const modes = within(
      screen.getByRole("radiogroup", { name: "Transcript output mode" }),
    );
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.textContent).toContain("Keep as transcribed");
    expect(screen.queryByText(/mode is on but cannot run/)).toBeNull();

    await userEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(modes.queryByRole("radio", { name: "As spoken" })).toBeNull();
    modes.getByText("Courteous writing for work.");
    modes.getByText(/^Could you please send me the Q3 report/);
    await userEvent.click(modes.getByRole("radio", { name: "Haiku" }));
    expect(actions.onPatch).toHaveBeenCalledExactlyOnceWith({
      transcription_mode: "haiku",
    });

    snapshot.settings.transcription_mode = "haiku";
    rerender(page());
    expect(toggle.textContent).toContain("Haiku");
    expect(screen.getByText(/Haiku mode is on/)).toBeTruthy();

    await userEvent.click(
      modes.getByRole("radio", { name: "Keep as transcribed" }),
    );
    expect(actions.onPatch).toHaveBeenLastCalledWith({
      transcription_mode: "standard",
    });
    await userEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("goes to the provider in Integrations when a model needs a key", async () => {
    const user = userEvent.setup();
    const snapshot = mockSnapshot();
    snapshot.soniox_key_configured = false;
    const Page = () => {
      const [section, setSection] = useState<SettingsSection>("models");
      const [target, setTarget] = useState<SettingsTarget | null>(null);
      const actions = makeActions();
      actions.onOpenSetting = (next, label) => {
        setSection(next);
        setTarget(label ? { label, key: 1 } : null);
      };
      return (
        <SettingsPage
          section={section}
          target={target}
          snapshot={snapshot}
          actions={actions}
        />
      );
    };
    render(<Page />);
    await user.click(screen.getByRole("radio", { name: "Cloud" }));
    await user.click(
      screen.getByRole("button", { name: "Set up key Soniox · Async V6" }),
    );
    const row = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(
        '[data-setting][data-flash="true"]',
      );
      expect(found).not.toBeNull();
      return found!;
    });
    expect(within(row).getByRole("heading", { name: "Soniox" })).toBeTruthy();
  });

  it("saves the model folder once and keeps the draft of a failed save", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    actions.onSavePatch = vi
      .fn()
      .mockRejectedValueOnce(new Error("Folder cannot be used"))
      .mockResolvedValue(undefined);
    const snapshot = mockSnapshot();
    render(
      <SettingsPage section="models" snapshot={snapshot} actions={actions} />,
    );
    const folder = screen.getByRole("textbox", {
      name: "Model folder",
    }) as HTMLInputElement;
    await user.clear(folder);
    await user.type(folder, "/Volumes/Models");
    expect(actions.onSavePatch).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect((await screen.findByText("Folder cannot be used")).role).toBe(
      "alert",
    );
    expect(folder.value).toBe("/Volumes/Models");
    await user.keyboard("{Enter}");
    await user.tab();
    expect(actions.onSavePatch).toHaveBeenCalledTimes(2);
    expect(actions.onSavePatch).toHaveBeenLastCalledWith({
      model_directory: "/Volumes/Models",
    });
  });

  const group = (title: string) =>
    within(screen.getByRole("region", { name: title }));

  it("keeps the language and the meeting model with the model in use", async () => {
    const actions = makeActions();
    const snapshot = mockSnapshot();
    render(
      <SettingsPage section="models" snapshot={snapshot} actions={actions} />,
    );
    const inUse = group("Model in use");
    inUse.getByRole("combobox", { name: "Transcription language" });
    inUse.getByRole("button", { name: /Expected languages/ });
    group("Translation").getByRole("switch", {
      name: "Translate transcripts",
    });
    expect(screen.queryByText("Language and translation")).toBeNull();

    const meeting = inUse.getByRole("combobox", { name: "Meeting model" });
    expect(meeting.textContent).toBe("Same as transcription");
    await userEvent.click(meeting);
    expect(screen.queryByRole("option", { name: /Soniox/ })).toBeNull();
    const [, first] = screen.getAllByRole("option");
    const name = first.textContent!;
    await userEvent.click(first);
    const [patch] = vi.mocked(actions.onPatch).mock.calls[0];
    expect(Object.keys(patch)).toEqual(["meeting_model"]);
    expect(
      snapshot.models.find((model) => model.id === patch.meeting_model)
        ?.display_name,
    ).toBe(name);
  });

  it("goes back to following the transcription model", async () => {
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.settings.meeting_model = "tiny-asr";
    render(
      <SettingsPage section="models" snapshot={snapshot} actions={actions} />,
    );
    await userEvent.click(
      screen.getByRole("combobox", { name: "Meeting model" }),
    );
    await userEvent.click(
      screen.getByRole("option", { name: "Same as transcription" }),
    );
    expect(actions.onPatch).toHaveBeenCalledExactlyOnceWith({
      meeting_model: "",
    });
  });

  it("says when no model can transcribe meetings", () => {
    const snapshot = mockSnapshot();
    snapshot.models = snapshot.models.map((model) => ({
      ...model,
      status: "missing",
    }));
    render(
      <SettingsPage
        section="models"
        snapshot={snapshot}
        actions={makeActions()}
      />,
    );
    screen.getByText("No model can transcribe meetings yet.");
  });

  it("leads to the modes in Dictation to edit them", async () => {
    const actions = makeActions();
    render(
      <SettingsPage
        section="models"
        snapshot={mockSnapshot()}
        actions={actions}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Edit modes" }));
    expect(actions.onOpenSetting).toHaveBeenCalledExactlyOnceWith(
      "dictation",
      "Output mode",
    );
  });
});
