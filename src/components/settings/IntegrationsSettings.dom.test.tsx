// @vitest-environment jsdom

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import { CHAT_SERVER, SPEECH_SERVER } from "@/lib/model-choice";
import type { AppSnapshot } from "@/lib/types";
import {
  installSettingsDom,
  makeActions,
  SettingsHarness as SettingsPage,
} from "@/test-fixtures/settings-harness";

installSettingsDom();

function renderIntegrations(
  saved: Partial<AppSnapshot> = {},
  actions = makeActions(),
) {
  const page = (changes: Partial<AppSnapshot>) => (
    <SettingsPage
      section="integrations"
      snapshot={{ ...mockSnapshot(), ...changes }}
      actions={actions}
    />
  );
  const view = render(page(saved));
  return {
    actions,
    user: userEvent.setup(),
    poll: (changes: Partial<AppSnapshot>) => view.rerender(page(changes)),
    leave: () => view.unmount(),
  };
}

const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const button = (name: string) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;

describe("Integrations settings", () => {
  it("retains a failed key draft and closes after a successful retry", async () => {
    const actions = makeActions();
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error("Secret store unavailable"))
      .mockResolvedValueOnce(undefined);
    actions.onSaveOpenRouterApiKey = save;
    const { user, poll } = renderIntegrations(
      { openrouter_key_configured: false },
      actions,
    );
    await user.click(button("Add key for OpenRouter"));
    const input = field("OpenRouter API key");
    expect(document.activeElement).toBe(input);
    expect(input.type).toBe("password");
    expect(button("Save key").disabled).toBe(true);
    await user.type(input, "test-secret");
    poll({ openrouter_key_configured: false });
    expect(input.value).toBe("test-secret");
    await user.click(button("Save key"));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Secret store unavailable",
    );
    expect(input.value).toBe("test-secret");
    await user.click(button("Save key"));
    await waitFor(() =>
      expect(screen.queryByLabelText("OpenRouter API key")).toBeNull(),
    );
    expect(save).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();

    await user.click(button("Add key for OpenRouter"));
    expect(field("OpenRouter API key").value).toBe("");
  });

  it.each([
    ["OpenRouter", "onSaveOpenRouterApiKey", "onDeleteOpenRouterApiKey"],
    ["OpenAI", "onSaveOpenAiApiKey", "onDeleteOpenAiApiKey"],
    ["Soniox", "onSaveSonioxApiKey", "onDeleteSonioxApiKey"],
  ] as const)(
    "replaces the %s key, and removes it only after confirmation",
    async (name, save, remove) => {
      const { actions, user } = renderIntegrations({
        openrouter_key_configured: true,
        openai_key_configured: true,
        soniox_key_configured: true,
      });
      await user.click(button(`Replace key for ${name}`));
      expect(field(`${name} API key`).value).toBe("");
      await user.type(field(`${name} API key`), "new-secret{Enter}");
      expect(actions[save]).toHaveBeenCalledExactlyOnceWith("new-secret");

      await user.click(button(`Replace key for ${name}`));
      await user.click(button("Remove key…"));
      const dialog = within(
        screen.getByRole("alertdialog", { name: `Remove the ${name} key?` }),
      );
      expect(actions[remove]).not.toHaveBeenCalled();
      await user.click(dialog.getByRole("button", { name: "Remove key" }));
      expect(actions[remove]).toHaveBeenCalledOnce();
    },
  );

  it("says what is saved without claiming that it works", () => {
    renderIntegrations({
      openai_key_configured: true,
      soniox_key_configured: false,
      custom_endpoint: {
        base_url: "https://speech.example/v1",
        model: "whisper-1",
        api_key_configured: false,
      },
    });
    const row = (name: string) =>
      screen.getByRole("heading", { name }).closest("[data-setting]")!;
    expect(row("OpenAI").textContent).toContain("Key saved");
    expect(row(SPEECH_SERVER).textContent).toContain(
      "whisper-1 at speech.example · No API key",
    );
    expect(row("Soniox").textContent).toContain("Not set up");
    expect(screen.queryByText(/connected/i)).toBeNull();
  });

  it("opens the prompts when one was left unsaved", () => {
    const { leave } = renderIntegrations();
    const prompts = () => screen.getByRole("button", { name: /^Prompts/ });
    expect(prompts().ariaExpanded).toBe("false");
    fireEvent.change(screen.getByRole("textbox", { name: "Summary prompt" }), {
      target: { value: "half a thought" },
    });
    leave();

    renderIntegrations();
    expect(prompts().ariaExpanded).toBe("true");
    fireEvent.click(
      screen.getByRole("button", { name: "Cancel Summary prompt changes" }),
    );
  });

  it("discards a draft on Escape", async () => {
    const { actions, user } = renderIntegrations({
      soniox_key_configured: false,
    });
    await user.click(button("Add key for Soniox"));
    await user.type(field("Soniox API key"), "half a key{Escape}");
    expect(screen.queryByLabelText("Soniox API key")).toBeNull();
    expect(document.activeElement).toBe(button("Add key for Soniox"));
    await user.click(button("Add key for Soniox"));
    expect(field("Soniox API key").value).toBe("");
    expect(actions.onSaveSonioxApiKey).not.toHaveBeenCalled();
  });

  it("names what stops working when a provider is removed", async () => {
    const snapshot = mockSnapshot();
    const { user } = renderIntegrations({
      openai_key_configured: true,
      settings: {
        ...snapshot.settings,
        selected_model: "openai-gpt-transcribe",
        dictation_model: "openai-gpt-live-transcribe",
      },
    });
    await user.click(button("Replace key for OpenAI"));
    await user.click(button("Remove key…"));
    expect(screen.getByRole("alertdialog").textContent).toContain(
      "Transcription and Dictation use it and will stop working.",
    );
  });

  it("saves the chat server separately and selects providers independently", async () => {
    const snapshot = mockSnapshot();
    const { actions, user } = renderIntegrations({
      openrouter_key_configured: true,
      settings: { ...snapshot.settings, detailed_report_provider: "custom" },
    });

    // A selected server that is not saved warns instead of falling back.
    expect(screen.getByRole("alert").textContent).toContain(
      "Detailed report provider is set to a chat server, but none is set up.",
    );
    await user.click(button(`Set up for ${CHAT_SERVER}`));
    await user.type(
      field(`${CHAT_SERVER} Base URL`),
      "https://chat.example.com/v1",
    );
    await user.type(field(`${CHAT_SERVER} Model`), "chat-model{Enter}");
    expect(actions.onSaveChatEndpoint).toHaveBeenCalledWith({
      baseUrl: "https://chat.example.com/v1",
      model: "chat-model",
      apiKey: "",
    });
    expect(actions.onSaveCustomEndpoint).not.toHaveBeenCalled();

    for (const [label, key] of [
      ["Text processing provider", "text_transform_provider"],
      ["Summary provider", "summary_provider"],
    ]) {
      await user.click(screen.getByRole("combobox", { name: label }));
      await user.click(screen.getByRole("option", { name: "Chat server" }));
      expect(actions.onPatch).toHaveBeenLastCalledWith({ [key]: "custom" });
    }
  });

  const savedEndpoint = {
    base_url: "https://api.example.com/v1",
    model: "whisper-1",
    api_key_configured: true,
  };

  it.each([
    [SPEECH_SERVER, "custom_endpoint", "onSaveCustomEndpoint", ""],
    [SPEECH_SERVER, "custom_endpoint", "onSaveCustomEndpoint", "secret"],
    [CHAT_SERVER, "chat_endpoint", "onSaveChatEndpoint", ""],
    [CHAT_SERVER, "chat_endpoint", "onSaveChatEndpoint", "secret"],
  ] as const)(
    "saves the %s (%s, %s) with API key %j",
    async (name, saved, save, key) => {
      const { actions, user, poll } = renderIntegrations({ [saved]: null });
      await user.click(button(`Set up for ${name}`));
      await user.type(field(`${name} Base URL`), "https://api.example.com/v1");
      expect(button("Save server").disabled).toBe(true);
      await user.type(field(`${name} Model`), "whisper-1");
      if (key) await user.type(field(`${name} API key`), key);
      await user.click(button("Save server"));
      expect(actions[save]).toHaveBeenCalledExactlyOnceWith({
        baseUrl: "https://api.example.com/v1",
        model: "whisper-1",
        apiKey: key,
      });
      poll({ [saved]: { ...savedEndpoint, api_key_configured: Boolean(key) } });
      expect(
        screen.getByText(
          `whisper-1 at api.example.com · ${key ? "API key saved" : "No API key"}`,
        ),
      ).toBeTruthy();
      await user.click(button(`Edit for ${name}`));
      expect(field(`${name} Base URL`).value).toBe(
        "https://api.example.com/v1",
      );
      expect(field(`${name} Model`).value).toBe("whisper-1");
      expect(field(`${name} API key`).value).toBe("");
    },
  );

  it("offers a saved speech server for transcription until it is used", async () => {
    const { actions, user, poll } = renderIntegrations({
      custom_endpoint: savedEndpoint,
      chat_endpoint: savedEndpoint,
    });
    expect(screen.getAllByText("Server saved")).toHaveLength(1);
    await user.click(
      screen.getByRole("button", { name: "Use for transcription" }),
    );
    expect(actions.onPatch).toHaveBeenCalledExactlyOnceWith({
      selected_model: "custom-endpoint",
    });
    poll({
      custom_endpoint: savedEndpoint,
      settings: {
        ...mockSnapshot().settings,
        selected_model: "custom-endpoint",
      },
    });
    expect(
      screen.queryByRole("button", { name: "Use for transcription" }),
    ).toBeNull();
    expect(screen.getByText("Used for transcription")).toBeTruthy();
    // The pressed button is gone, so the one beside it has the focus.
    expect(document.activeElement).toBe(button(`Edit for ${SPEECH_SERVER}`));
  });

  it("does not offer a server that is not saved", () => {
    renderIntegrations({ custom_endpoint: null });
    expect(
      screen.queryByRole("button", { name: "Use for transcription" }),
    ).toBeNull();
  });

  it("keeps server edits across polling and a failed save", async () => {
    const actions = makeActions();
    actions.onSaveCustomEndpoint = vi
      .fn()
      .mockRejectedValue("Base URL is not reachable");
    const { user, poll } = renderIntegrations(
      { custom_endpoint: savedEndpoint },
      actions,
    );
    await user.click(button(`Edit for ${SPEECH_SERVER}`));
    const model = field(`${SPEECH_SERVER} Model`);
    await user.clear(model);
    await user.type(model, "other-model");
    await user.type(field(`${SPEECH_SERVER} API key`), "endpoint-secret");
    poll({ custom_endpoint: { ...savedEndpoint } });
    expect(model.value).toBe("other-model");
    await user.click(button("Save server"));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Base URL is not reachable",
    );
    expect(field(`${SPEECH_SERVER} Base URL`).value).toBe(
      "https://api.example.com/v1",
    );
    expect(model.value).toBe("other-model");
    expect(field(`${SPEECH_SERVER} API key`).value).toBe("endpoint-secret");
  });

  it("removes a server and forgets its values", async () => {
    const { actions, user, poll } = renderIntegrations({
      custom_endpoint: savedEndpoint,
    });
    await user.click(button(`Edit for ${SPEECH_SERVER}`));
    await user.type(field(`${SPEECH_SERVER} API key`), "endpoint-secret");
    await user.click(button("Remove server…"));
    await user.click(button("Remove server"));
    expect(actions.onDeleteCustomEndpoint).toHaveBeenCalledOnce();
    poll({ custom_endpoint: null });
    await user.click(button(`Set up for ${SPEECH_SERVER}`));
    for (const name of ["Base URL", "Model", "API key"]) {
      expect(field(`${SPEECH_SERVER} ${name}`).value).toBe("");
    }
    expect(screen.queryByRole("button", { name: "Remove server…" })).toBeNull();
  });
});
