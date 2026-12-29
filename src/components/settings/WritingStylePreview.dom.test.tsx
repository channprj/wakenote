// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import { cancelTextTransform, transformText } from "@/lib/tauri-client";
import type { AppSettings } from "@/lib/types";
import { WritingStylePreview } from "./WritingStylePreview";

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
});
afterEach(cleanup);

function setup(patch: Partial<AppSettings> = {}, keyConfigured = true) {
  const snapshot = mockSnapshot();
  snapshot.openrouter_key_configured = keyConfigured;
  snapshot.settings.text_transform_model = "vendor/text-model";
  Object.assign(snapshot.settings, patch);
  const view = render(<WritingStylePreview snapshot={snapshot} />);
  return {
    ...view,
    user: userEvent.setup(),
    input: screen.getByLabelText("Sample text") as HTMLTextAreaElement,
    run: screen.getByText("Run preview") as HTMLButtonElement,
    output: () => screen.getByLabelText("Preview result").textContent,
    save: (next: Partial<AppSettings>) =>
      view.rerender(
        <WritingStylePreview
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

describe("writing style preview", () => {
  it.each([
    ["nothing is on", {}, true],
    ["the provider is missing", { dictation_style: "clean" as const }, false],
  ])("stays blocked when %s", async (_, patch, keyConfigured) => {
    const view = setup(patch, keyConfigured);
    await view.user.type(view.input, "um hello");
    expect(view.run.disabled).toBe(true);
    expect(transformText).not.toHaveBeenCalled();
  });

  it.each([
    { dictation_style: "writing" as const },
    { dictation_natural_wording: true },
    { dictation_translation_enabled: true },
    { transcription_post_processing_enabled: true },
    { dictation_post_processing_enabled: true },
  ])("runs manually for %o and keeps the input", async (patch) => {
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
    });
    expect(view.input.value).toBe("um hello");
    expect(cancelTextTransform).not.toHaveBeenCalled();
  });

  it("shows errors and keeps the input", async () => {
    vi.mocked(transformText).mockRejectedValueOnce(new Error("HTTP 500"));
    const view = setup({ dictation_natural_wording: true });
    await view.user.type(view.input, "um hello");
    await view.user.click(view.run);
    expect((await screen.findByRole("alert")).textContent).toBe("HTTP 500");
    expect(view.input.value).toBe("um hello");
    expect(view.run.disabled).toBe(false);
  });

  it.each(["cancel", "input edit", "settings change", "switch", "unmount"])(
    "cancels and ignores the late result on %s",
    async (action) => {
      const finish = deferred();
      const view = setup({ dictation_style: "clean" });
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
      } else if (action === "settings change") {
        view.save({ dictation_style: "formal" });
      } else if (action === "switch") {
        view.save({ dictation_post_processing_enabled: true });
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
