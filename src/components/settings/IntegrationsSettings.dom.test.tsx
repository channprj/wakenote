// @vitest-environment jsdom

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import type { AppSnapshot } from "@/lib/types";
import {
  installSettingsDom,
  makeActions,
  SettingsHarness as SettingsPage,
} from "@/test-fixtures/settings-harness";

installSettingsDom();

describe("Integrations settings", () => {
  it("retains a failed credential draft and clears it only after a successful retry", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error("Secret store unavailable"))
      .mockResolvedValueOnce(undefined);
    actions.onSaveOpenRouterApiKey = save;
    render(
      <SettingsPage
        section="integrations"
        onSectionChange={() => {}}
        snapshot={mockSnapshot()}
        actions={actions}
      />,
    );
    const input = screen.getByLabelText(
      "OpenRouter API Key",
    ) as HTMLInputElement;
    const row = input.closest(".settings-row") as HTMLElement;
    await user.type(input, "test-secret");
    await user.click(within(row).getByRole("button", { name: /Save/ }));
    expect(await screen.findByText("Secret store unavailable")).toBeTruthy();
    expect(input.value).toBe("test-secret");
    await user.click(within(row).getByRole("button", { name: /Save/ }));
    await waitFor(() => expect(input.value).toBe(""));
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("consolidates and manages all external AI credentials independently", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.openrouter_key_configured = true;
    snapshot.openai_key_configured = true;
    snapshot.soniox_key_configured = true;

    render(
      <SettingsPage
        section="integrations"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    const credentialCard = screen
      .getByText("External AI API keys")
      .closest('[data-slot="settings-group"]');
    if (!(credentialCard instanceof HTMLElement)) {
      throw new Error("External AI API keys card not found");
    }

    const credentialRow = (label: string) => {
      const row = within(credentialCard)
        .getByLabelText(label)
        .closest(".settings-row");
      if (!(row instanceof HTMLElement))
        throw new Error(`${label} row not found`);
      return row;
    };
    const openRouterRow = credentialRow("OpenRouter API Key");
    const openAiRow = credentialRow("OpenAI API Key");
    const sonioxRow = credentialRow("Soniox API Key");

    await user.type(
      within(openRouterRow).getByLabelText("OpenRouter API Key"),
      "sk-or-test",
    );
    await user.click(
      within(openRouterRow).getByRole("button", { name: /Save/ }),
    );
    expect(actions.onSaveOpenRouterApiKey).toHaveBeenCalledWith("sk-or-test");
    await user.click(
      within(openRouterRow).getByRole("button", { name: /Delete/ }),
    );
    expect(actions.onDeleteOpenRouterApiKey).toHaveBeenCalledOnce();

    await user.type(
      within(openAiRow).getByLabelText("OpenAI API Key"),
      "sk-openai-test",
    );
    await user.click(within(openAiRow).getByRole("button", { name: /Save/ }));
    expect(actions.onSaveOpenAiApiKey).toHaveBeenCalledWith("sk-openai-test");
    await user.click(within(openAiRow).getByRole("button", { name: /Delete/ }));
    expect(actions.onDeleteOpenAiApiKey).toHaveBeenCalledOnce();

    await user.type(
      within(sonioxRow).getByLabelText("Soniox API Key"),
      "soniox-test",
    );
    await user.click(within(sonioxRow).getByRole("button", { name: /Save/ }));
    expect(actions.onSaveSonioxApiKey).toHaveBeenCalledWith("soniox-test");
    await user.click(within(sonioxRow).getByRole("button", { name: /Delete/ }));
    expect(actions.onDeleteSonioxApiKey).toHaveBeenCalledOnce();

    expect(screen.getByText("Reports")).toBeTruthy();
  });

  it("saves the chat server separately and selects providers independently", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const snapshot = mockSnapshot();
    snapshot.openrouter_key_configured = true;
    snapshot.settings.detailed_report_provider = "custom";
    render(
      <SettingsPage
        section="integrations"
        onSectionChange={() => {}}
        snapshot={snapshot}
        actions={actions}
      />,
    );

    // A selected server that is not saved warns instead of falling back.
    expect(screen.getByRole("alert").textContent).toContain(
      "Detailed report provider: Add an OpenAI-compatible chat server",
    );
    const baseUrl = screen.getByLabelText(
      "OpenAI-compatible chat server Base URL",
    );
    await user.type(baseUrl, "https://chat.example.com/v1");
    await user.type(
      screen.getByLabelText("OpenAI-compatible chat server Model"),
      "chat-model",
    );
    await user.click(
      within(baseUrl.closest(".settings-row") as HTMLElement).getByRole(
        "button",
        { name: /Save/ },
      ),
    );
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

  function renderEndpoint(
    saved: AppSnapshot["custom_endpoint"] = null,
    actions = makeActions(),
  ) {
    const page = (custom_endpoint: AppSnapshot["custom_endpoint"]) => (
      <SettingsPage
        section="integrations"
        onSectionChange={() => {}}
        snapshot={{ ...mockSnapshot(), custom_endpoint }}
        actions={actions}
      />
    );
    const view = render(page(saved));
    const field = (name: string) =>
      screen.getByLabelText(
        `OpenAI-compatible endpoint ${name}`,
      ) as HTMLInputElement;
    const baseUrl = field("Base URL");
    const row = within(baseUrl.closest(".settings-row") as HTMLElement);
    return {
      actions,
      baseUrl,
      model: field("Model"),
      apiKey: field("API key"),
      row,
      save: row.getByRole("button", { name: /Save/ }) as HTMLButtonElement,
      remove: row.getByRole("button", { name: /Delete/ }) as HTMLButtonElement,
      poll: (next: AppSnapshot["custom_endpoint"]) => view.rerender(page(next)),
    };
  }

  const savedEndpoint = {
    base_url: "https://api.example.com/v1",
    model: "whisper-1",
    api_key_configured: true,
  };

  it.each(["", "endpoint-secret"])(
    "saves a custom endpoint with API key %j",
    async (key) => {
      const user = userEvent.setup();
      const endpoint = renderEndpoint();
      expect(endpoint.row.getByText("Endpoint not set")).toBeTruthy();
      await user.type(endpoint.baseUrl, "https://api.example.com/v1");
      expect(endpoint.save.disabled).toBe(true);
      await user.type(endpoint.model, "whisper-1");
      if (key) await user.type(endpoint.apiKey, key);
      await user.click(endpoint.save);
      expect(endpoint.actions.onSaveCustomEndpoint).toHaveBeenCalledWith({
        baseUrl: "https://api.example.com/v1",
        model: "whisper-1",
        apiKey: key,
      });
      await waitFor(() => expect(endpoint.apiKey.value).toBe(""));
      endpoint.poll({ ...savedEndpoint, api_key_configured: Boolean(key) });
      expect(endpoint.baseUrl.value).toBe("https://api.example.com/v1");
      expect(endpoint.model.value).toBe("whisper-1");
      expect(
        endpoint.row.getByText(
          `Endpoint saved · ${key ? "API key saved" : "no API key"}`,
        ),
      ).toBeTruthy();
    },
  );

  it("keeps endpoint edits across polling and a failed save", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    actions.onSaveCustomEndpoint = vi
      .fn()
      .mockRejectedValue("Base URL is not reachable");
    const endpoint = renderEndpoint(savedEndpoint, actions);
    expect(endpoint.baseUrl.value).toBe("https://api.example.com/v1");
    expect(endpoint.model.value).toBe("whisper-1");
    expect(endpoint.apiKey.value).toBe("");

    await user.clear(endpoint.model);
    await user.type(endpoint.model, "other-model");
    await user.type(endpoint.apiKey, "endpoint-secret");
    endpoint.poll({ ...savedEndpoint });
    expect(endpoint.model.value).toBe("other-model");
    await user.click(endpoint.save);

    expect((await endpoint.row.findByRole("alert")).textContent).toBe(
      "Base URL is not reachable",
    );
    expect(endpoint.baseUrl.value).toBe("https://api.example.com/v1");
    expect(endpoint.model.value).toBe("other-model");
    expect(endpoint.apiKey.value).toBe("endpoint-secret");
  });

  it("deletes a custom endpoint and clears its inputs", async () => {
    const user = userEvent.setup();
    const endpoint = renderEndpoint(savedEndpoint);
    await user.type(endpoint.apiKey, "endpoint-secret");
    await user.click(endpoint.remove);
    expect(endpoint.actions.onDeleteCustomEndpoint).toHaveBeenCalledOnce();
    await waitFor(() => expect(endpoint.apiKey.value).toBe(""));
    endpoint.poll(null);
    expect(endpoint.baseUrl.value).toBe("");
    expect(endpoint.model.value).toBe("");
    expect(endpoint.remove.disabled).toBe(true);
  });
});
