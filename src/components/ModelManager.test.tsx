// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { defaultSettings, mockModels } from "@/lib/app-state";
import type { ProviderCredentials } from "@/lib/model-choice";
import type { AppSettings, ModelDescriptor } from "@/lib/types";
import { installSettingsDom } from "@/test-fixtures/settings-harness";
import { ModelManager } from "./ModelManager";

installSettingsDom();

const CONNECTED = {
  openrouter_key_configured: true,
  openai_key_configured: true,
  soniox_key_configured: true,
  custom_endpoint: null as ProviderCredentials["custom_endpoint"],
};

const NO_FALLBACK = { streaming_enabled: false, fallback_model_id: null };

function renderManager({
  changes = {},
  settings = {},
  credentials = {},
}: {
  changes?: Record<string, Partial<ModelDescriptor>>;
  settings?: Partial<AppSettings>;
  credentials?: Partial<typeof CONNECTED>;
} = {}) {
  const actions = {
    onUse: vi.fn(),
    onVerify: vi.fn(),
    onDownload: vi.fn(),
    onCancelDownload: vi.fn(),
    onDelete: vi.fn(),
    onConnect: vi.fn(),
  };
  render(
    <ModelManager
      models={mockModels().map((model) => ({
        ...model,
        ...(model.id === "whisper-medium" ? { status: "ready" as const } : {}),
        ...changes[model.id],
      }))}
      settings={{
        ...defaultSettings(),
        selected_model: "whisper-medium",
        dictation_model: "",
        meeting_model: "",
        ...settings,
      }}
      credentials={{ ...CONNECTED, ...credentials }}
      actions={actions}
    />,
  );
  return { actions, user: userEvent.setup() };
}

const row = (name: string) =>
  within(
    within(screen.getByRole("list"))
      .getByText(name, { selector: "p" })
      .closest("li") as HTMLElement,
  );

async function openMenu(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  await user.click(row(name).getByRole("button", { name: `More for ${name}` }));
  return within(screen.getByRole("menu"));
}

describe("ModelManager", () => {
  it("leads with the model in use and lists models by where they run", async () => {
    const { user } = renderManager();
    const inUse = within(screen.getByRole("region", { name: "Model in use" }));
    expect(inUse.getByText("Whisper Medium")).toBeTruthy();
    expect(inUse.getByText(/audio stays here/)).toBeTruthy();
    expect(row("Whisper Medium").getByText("In use")).toBeTruthy();

    const names = () =>
      within(screen.getByRole("list"))
        .getAllByRole("listitem")
        .map((item) => item.querySelector("p")?.textContent);
    const named = (offline: boolean) =>
      mockModels()
        .filter((model) => model.offline === offline)
        .map((model) => model.display_name)
        .sort();
    expect(names().sort()).toEqual(named(true));
    await user.click(screen.getByRole("radio", { name: "Cloud" }));
    expect(screen.getByRole("list", { name: "Cloud models" })).toBeTruthy();
    expect(names().sort()).toEqual(named(false));
  });

  it("opens on the kind of model in use", () => {
    renderManager({ settings: { selected_model: "openai-gpt-transcribe" } });
    expect(
      screen.getByRole("radio", { name: "Cloud" }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("gives each model one action for its state", async () => {
    const { actions, user } = renderManager({
      changes: {
        "whisper-turbo": { status: "installed" },
        "whisper-small": { status: "downloading", download_progress: 42 },
        "whisper-large": {
          status: "error",
          download_error: "https://models.example: Connection reset",
        },
      },
    });
    await user.click(screen.getByRole("button", { name: "Use Whisper Turbo" }));
    expect(actions.onUse).toHaveBeenCalledExactlyOnceWith("whisper-turbo");

    await user.click(
      screen.getByRole("button", { name: "Download SenseVoice Small" }),
    );
    expect(actions.onDownload).toHaveBeenLastCalledWith("sensevoice-small");

    const busy = row("Whisper Small");
    expect(busy.getByText("Downloading 42%")).toBeTruthy();
    expect(busy.getByRole("progressbar")).toBeTruthy();
    await user.click(
      busy.getByRole("button", { name: "Cancel download of Whisper Small" }),
    );
    expect(actions.onCancelDownload).toHaveBeenCalledExactlyOnceWith(
      "whisper-small",
    );

    expect(
      row("Whisper Large").getByText(
        "The download failed. Check the network, then retry.",
      ).title,
    ).toBe("https://models.example: Connection reset");
    await user.click(
      screen.getByRole("button", { name: "Retry Whisper Large" }),
    );
    expect(actions.onDownload).toHaveBeenLastCalledWith("whisper-large");
  });

  it("asks for the key only when it is missing", async () => {
    const { actions, user } = renderManager({
      credentials: { soniox_key_configured: false },
    });
    await user.click(screen.getByRole("radio", { name: "Cloud" }));
    expect(
      screen.getByRole("button", { name: "Use OpenAI · GPT Transcribe" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Use Soniox · Async V6" }),
    ).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Set up key Soniox · Async V6" }),
    );
    expect(actions.onConnect).toHaveBeenCalledExactlyOnceWith("Soniox");
    expect(actions.onUse).not.toHaveBeenCalled();
  });

  describe("your own speech server", () => {
    const NAME = "OpenAI-compatible speech server";
    const saved = {
      custom_endpoint: {
        base_url: "http://192.168.0.10:8000/v1",
        model: "whisper-1",
        api_key_configured: false,
      },
    };

    it("shows its saved model and host, and claims nothing about it", async () => {
      const { user } = renderManager({ credentials: saved });
      await user.click(screen.getByRole("radio", { name: "Cloud" }));
      const server = row(NAME);
      expect(server.getByText("whisper-1 at 192.168.0.10:8000")).toBeTruthy();
      expect(server.queryByText(/Speed|Accuracy|Korean/)).toBeNull();
      expect(server.getByRole("button", { name: `Use ${NAME}` })).toBeTruthy();
      expect(
        screen.getByText(
          "Audio is sent to the provider or server you choose. Providers bill you by use.",
        ),
      ).toBeTruthy();
    });

    it("asks to be set up first", async () => {
      const { actions, user } = renderManager();
      await user.click(screen.getByRole("radio", { name: "Cloud" }));
      expect(row(NAME).getByText("A server you run or choose")).toBeTruthy();
      await user.click(screen.getByRole("button", { name: `Set up ${NAME}` }));
      expect(actions.onConnect).toHaveBeenCalledExactlyOnceWith(NAME);
    });

    it("says where audio goes while it is in use", () => {
      renderManager({
        settings: { selected_model: "custom-endpoint" },
        credentials: saved,
      });
      const inUse = within(
        screen.getByRole("region", { name: "Model in use" }),
      );
      expect(
        inUse.getByText(
          "Sends audio to your speech server: whisper-1 at 192.168.0.10:8000.",
        ),
      ).toBeTruthy();
      expect(inUse.queryByText(/Speed|Accuracy|Korean/)).toBeNull();
    });
  });

  it("says why the model in use cannot run", async () => {
    const { actions, user } = renderManager({
      settings: {
        selected_model: "openai-gpt-transcribe",
        transcription_options: NO_FALLBACK,
      },
      credentials: { openai_key_configured: false },
    });
    const inUse = within(screen.getByRole("region", { name: "Model in use" }));
    expect(inUse.getByRole("alert").textContent).toContain(
      "Transcription needs an OpenAI API key to run.",
    );
    await user.click(inUse.getByRole("button", { name: /Set up key/ }));
    expect(actions.onConnect).toHaveBeenCalledWith("OpenAI");
  });

  it.each([
    [
      "openai-gpt-transcribe",
      "Until you set up an OpenAI API key, Tiny ASR transcribes.",
    ],
    ["whisper-large", "Until this model is downloaded, Tiny ASR transcribes."],
    ["retired-model", "Until you choose one below, Tiny ASR transcribes."],
  ])("says who transcribes while %s cannot", (selected_model, text) => {
    renderManager({
      settings: { selected_model },
      credentials: { openai_key_configured: false },
    });
    expect(screen.getByRole("alert").textContent).toContain(text);
  });

  it("does not count on a cloud fallback that is not connected", () => {
    renderManager({
      settings: {
        transcription_options: {
          streaming_enabled: false,
          fallback_model_id: "soniox-async-v5",
        },
        selected_model: "openai-gpt-transcribe",
      },
      credentials: {
        openai_key_configured: false,
        soniox_key_configured: false,
      },
    });
    expect(screen.getByRole("alert").textContent).toContain(
      "Transcription needs an OpenAI API key to run.",
    );
  });

  it.each([
    ["cancelled by user", "Download canceled."],
    [
      "https://models.example: Connection reset",
      "The download failed. Check the network, then retry.",
    ],
  ])("still says who transcribes after %j", (download_error, problem) => {
    renderManager({
      settings: { selected_model: "whisper-large" },
      changes: { "whisper-large": { status: "error", download_error } },
    });
    expect(screen.getByRole("alert").textContent).toBe(
      `${problem} Until this model is ready, Tiny ASR transcribes.`,
    );
    // The row of the same model does not repeat it.
    expect(screen.getAllByText(problem, { exact: false })).toHaveLength(1);
  });

  it("keeps an unknown selection visible", () => {
    renderManager({ settings: { selected_model: "retired-model" } });
    expect(screen.getByRole("alert").textContent).toContain(
      "retired-model is not available.",
    );
  });

  it("checks files from the menu and deletes only after confirmation", async () => {
    const { actions, user } = renderManager({
      changes: { "whisper-turbo": { status: "ready" } },
    });
    let menu = await openMenu(user, "Whisper Turbo");
    await user.click(menu.getByRole("menuitem", { name: "Check files" }));
    expect(actions.onVerify).toHaveBeenCalledExactlyOnceWith("whisper-turbo");

    menu = await openMenu(user, "Whisper Turbo");
    await user.click(menu.getByRole("menuitem", { name: "Delete…" }));
    expect(actions.onDelete).not.toHaveBeenCalled();
    await user.click(
      within(
        screen.getByRole("alertdialog", { name: "Delete Whisper Turbo?" }),
      ).getByRole("button", { name: "Delete model" }),
    );
    expect(actions.onDelete).toHaveBeenCalledExactlyOnceWith("whisper-turbo");
  });

  it("lists the built-in model first, with nothing to check or delete", () => {
    renderManager();
    expect(
      within(screen.getByRole("list"))
        .getAllByRole("listitem")[0]
        .querySelector("p")?.textContent,
    ).toBe("Tiny ASR");
    const builtIn = row("Tiny ASR");
    expect(builtIn.getByText("Included")).toBeTruthy();
    expect(builtIn.queryByText(/242 MB/)).toBeNull();
    expect(
      builtIn.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["Use Tiny ASR"]);
  });

  it("asks to install again when the built-in model's files are missing", () => {
    renderManager({
      settings: { selected_model: "tiny-asr" },
      changes: { "tiny-asr": { status: "missing" } },
    });
    const message =
      "Its files are missing from the app. Install WakeNote again.";
    expect(
      within(screen.getByRole("region", { name: "Model in use" })).getByRole(
        "alert",
      ).textContent,
    ).toBe(message);
    expect(row("Tiny ASR").queryByText(message)).toBeNull();
    expect(row("Tiny ASR").queryByRole("button")).toBeNull();
    cleanup();

    renderManager({ changes: { "tiny-asr": { status: "missing" } } });
    expect(row("Tiny ASR").getByText(message)).toBeTruthy();
  });

  it.each([
    [{ selected_model: "whisper-turbo" }, "Transcription uses"],
    [{ dictation_model: "whisper-turbo" }, "Dictation uses"],
    [
      { dictation_model: "whisper-turbo", meeting_model: "whisper-turbo" },
      "Dictation and Meetings use",
    ],
  ])("does not delete a model in use: %j", async (settings, reason) => {
    const { user } = renderManager({
      settings,
      changes: { "whisper-turbo": { status: "ready" } },
    });
    const menu = await openMenu(user, "Whisper Turbo");
    expect(
      menu
        .getByRole("menuitem", { name: "Delete…" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    expect(
      menu.getByText(`${reason} this model, so it cannot be deleted.`),
    ).toBeTruthy();
  });

  it("offers no file actions for a cloud model or a running download", async () => {
    const { user } = renderManager({
      changes: { "whisper-small": { status: "downloading" } },
    });
    const menu = await openMenu(user, "Whisper Small");
    expect(menu.queryByRole("menuitem")).toBeNull();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("radio", { name: "Cloud" }));
    const cloud = await openMenu(user, "OpenAI · GPT Transcribe");
    expect(
      cloud.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["OpenAI settings"]);
  });
});
