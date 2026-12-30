// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import { cancelTextTransform, transformText } from "@/lib/tauri-client";
import type { AppSettings } from "@/lib/types";
import { OutputModePreview } from "./OutputModePreview";

vi.mock("@/lib/tauri-client", () => ({
  transformText: vi.fn(),
  cancelTextTransform: vi.fn().mockResolvedValue(undefined),
}));

type Result = Awaited<ReturnType<typeof transformText>>;

const result = (text: string): Result => ({
  kind: "dictation",
  text,
  model: "model",
  target_language: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  // Radix Select needs these, which jsdom lacks.
  HTMLElement.prototype.hasPointerCapture = () => false;
  HTMLElement.prototype.scrollIntoView = () => {};
});
afterEach(cleanup);

function setup(patch: Partial<AppSettings> = {}, keyConfigured = true) {
  const snapshot = mockSnapshot();
  snapshot.openrouter_key_configured = keyConfigured;
  snapshot.settings.text_transform_model = "vendor/text-model";
  Object.assign(snapshot.settings, patch);
  const view = render(<OutputModePreview snapshot={snapshot} />);
  return {
    ...view,
    user: userEvent.setup(),
    input: screen.getByLabelText("Sample text") as HTMLTextAreaElement,
    run: screen.getByText("Run preview") as HTMLButtonElement,
    output: () => screen.getByLabelText("Preview result").textContent,
    save: (next: Partial<AppSettings>) =>
      view.rerender(
        <OutputModePreview
          snapshot={{
            ...snapshot,
            settings: { ...snapshot.settings, ...next },
          }}
        />,
      ),
  };
}

function deferred() {
  let resolve!: (value: Result) => void;
  vi.mocked(transformText).mockImplementationOnce(
    () => new Promise<Result>((done) => (resolve = done)),
  );
  return (text: string) => resolve(result(text));
}

describe("output mode preview", () => {
  it.each([
    ["As spoken is picked without translation", {}, true, /As spoken types/],
    [
      "As spoken only has Natural wording",
      { dictation_natural_wording: true },
      true,
      /As spoken types/,
    ],
    [
      "the provider is missing",
      { dictation_mode: "clean" },
      false,
      /Add an OpenRouter API key/,
    ],
    [
      "the mode has no instructions",
      {
        custom_modes: [{ id: "a", name: "Empty", prompt: "" }],
        dictation_mode: "a",
      },
      true,
      /no instructions/,
    ],
  ])("says why it is blocked when %s", async (_, patch, key, reason) => {
    const view = setup(patch, key);
    await view.user.type(view.input, "um hello");
    expect(view.run.disabled).toBe(true);
    expect(view.container.textContent).toMatch(reason);
    expect(transformText).not.toHaveBeenCalled();
  });

  it.each([
    [{ dictation_mode: "writing" }, "writing"],
    [{ dictation_translation_enabled: true }, "standard"],
  ])("runs manually for %o and keeps the input", async (patch, mode) => {
    vi.mocked(transformText).mockResolvedValueOnce(result("Hello."));
    const view = setup(patch);
    expect(view.container.textContent).toContain("vendor/text-model");
    expect(view.run.disabled).toBe(true);
    await view.user.type(view.input, "um hello");
    expect(transformText).not.toHaveBeenCalled();
    await view.user.click(view.run);
    await waitFor(() => expect(view.output()).toBe("Hello."));
    expect(transformText).toHaveBeenCalledWith(expect.any(String), {
      kind: "dictation",
      text: "um hello",
      target_language: null,
      mode,
    });
    expect(view.input.value).toBe("um hello");
    expect(cancelTextTransform).not.toHaveBeenCalled();
  });

  it("tries a picked mode without selecting it", async () => {
    vi.mocked(transformText).mockResolvedValueOnce(result("Beep."));
    const view = setup({ dictation_mode: "clean" });
    const picker = () => screen.getByRole("combobox", { name: "Mode" });
    expect(picker().textContent).toBe("Clean up");
    await view.user.click(picker());
    await view.user.click(screen.getByRole("option", { name: "Robot" }));
    expect(
      screen.getByText("Dictation uses Clean up, not this mode."),
    ).toBeTruthy();
    // The pick outlasts a selection made elsewhere.
    view.save({ dictation_mode: "business" });
    expect(picker().textContent).toBe("Robot");
    await view.user.type(view.input, "um hello");
    await view.user.click(view.run);
    expect(vi.mocked(transformText).mock.calls[0][1].mode).toBe("robot");
  });

  it("shows errors and keeps the input", async () => {
    vi.mocked(transformText).mockRejectedValueOnce(new Error("HTTP 500"));
    const view = setup({ dictation_mode: "clean" });
    await view.user.type(view.input, "um hello");
    await view.user.click(view.run);
    expect((await screen.findByRole("alert")).textContent).toBe("HTTP 500");
    expect(view.input.value).toBe("um hello");
    expect(view.run.disabled).toBe(false);
  });

  it.each(["cancel", "input edit", "selection", "instructions", "unmount"])(
    "cancels and ignores the late result on %s",
    async (action) => {
      const finish = deferred();
      const view = setup({ dictation_mode: "clean" });
      await view.user.type(view.input, "um hello");
      await view.user.click(view.run);
      expect(view.run.disabled).toBe(true);
      const requestId = vi.mocked(transformText).mock.calls[0][0];

      // A polled snapshot with the same saved values keeps the request.
      view.save({});
      expect(cancelTextTransform).not.toHaveBeenCalled();

      if (action === "cancel") {
        await view.user.click(screen.getByText("Cancel preview"));
      } else if (action === "input edit") {
        await view.user.type(view.input, "!");
      } else if (action === "selection") {
        view.save({ dictation_mode: "business" });
      } else if (action === "instructions") {
        view.save({ mode_prompts: { clean: "Shout." } });
      } else {
        view.unmount();
      }
      expect(cancelTextTransform).toHaveBeenCalledExactlyOnceWith(requestId);
      finish("stale");
      await Promise.resolve();
      expect(screen.queryByText("stale")).toBeNull();
      if (action !== "unmount") expect(view.run.disabled).toBe(false);
    },
  );
});
