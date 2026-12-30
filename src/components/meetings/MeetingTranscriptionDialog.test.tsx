// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockModels } from "@/lib/app-state";
import { MeetingTranscriptionDialog } from "./MeetingTranscriptionDialog";

afterEach(cleanup);

Object.defineProperties(HTMLElement.prototype, {
  hasPointerCapture: {
    configurable: true,
    value: () => false,
  },
  setPointerCapture: {
    configurable: true,
    value: () => {},
  },
  releasePointerCapture: {
    configurable: true,
    value: () => {},
  },
  scrollIntoView: {
    configurable: true,
    value: () => {},
  },
});

/** Soniox tells speakers apart too. */
function modelsWithSpeakers() {
  return readyModels().map((model) =>
    model.id === "soniox-async-v5"
      ? {
          ...model,
          capabilities: { ...model.capabilities, diarization: true },
        }
      : model,
  );
}

const labelsOn = () =>
  screen
    .getByRole("switch", { name: "Speaker labels" })
    .getAttribute("aria-checked") === "true";
const chooseModel = async (name: string) => {
  await userEvent.click(screen.getByRole("combobox", { name: "Model" }));
  await userEvent.click(screen.getByRole("option", { name }));
};

function readyModels() {
  return mockModels().map((model) =>
    model.id === "whisper-medium"
      ? { ...model, status: "ready" as const }
      : model,
  );
}

describe("MeetingTranscriptionDialog", () => {
  it("preserves edited options while the open dialog receives refreshed models", async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    const props = {
      open: true,
      onOpenChange: vi.fn(),
      initialModelId: "whisper-medium",
      initialLanguage: "auto" as const,
      targetCount: 1,
      onSubmit,
    };
    const models = readyModels();
    const { rerender } = render(
      <MeetingTranscriptionDialog {...props} models={models} />,
    );

    await userEvent.click(screen.getByRole("combobox", { name: "Model" }));
    await userEvent.click(
      screen.getByRole("option", {
        name: "OpenAI · GPT-4o Transcribe Diarize",
      }),
    );
    await userEvent.click(screen.getByRole("combobox", { name: "Language" }));
    await userEvent.click(screen.getByRole("option", { name: "Korean" }));
    await userEvent.click(screen.getByRole("button", { name: "More options" }));
    await userEvent.click(screen.getByRole("switch", { name: "Streaming" }));

    rerender(<MeetingTranscriptionDialog {...props} models={[...models]} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Start transcription" }),
    );

    expect(onSubmit).toHaveBeenCalledWith({
      model_id: "openai-gpt-4o-transcribe-diarize",
      language: "ko",
      streaming_enabled: true,
      speaker_separation_enabled: true,
    });
  });

  it("resets to fresh initial options only after the dialog closes", async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    const models = readyModels();
    const baseProps = {
      onOpenChange: vi.fn(),
      models,
      initialModelId: "whisper-medium",
      targetCount: 1,
      onSubmit,
    };
    const { rerender } = render(
      <MeetingTranscriptionDialog {...baseProps} open initialLanguage="auto" />,
    );

    await userEvent.click(screen.getByRole("combobox", { name: "Language" }));
    await userEvent.click(screen.getByRole("option", { name: "Korean" }));
    rerender(
      <MeetingTranscriptionDialog
        {...baseProps}
        open={false}
        initialLanguage="en"
      />,
    );
    rerender(
      <MeetingTranscriptionDialog {...baseProps} open initialLanguage="en" />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Start transcription" }),
    );

    expect(onSubmit).toHaveBeenCalledWith({
      model_id: "whisper-medium",
      language: "en",
      streaming_enabled: false,
      speaker_separation_enabled: false,
    });
  });

  it("falls back safely when the selected model stops being available", async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    const models = readyModels();
    const props = {
      open: true,
      onOpenChange: vi.fn(),
      initialModelId: "whisper-medium",
      initialLanguage: "ko" as const,
      targetCount: 1,
      onSubmit,
    };
    const { rerender } = render(
      <MeetingTranscriptionDialog {...props} models={models} />,
    );

    await userEvent.click(screen.getByRole("combobox", { name: "Model" }));
    await userEvent.click(
      screen.getByRole("option", {
        name: "OpenAI · GPT-4o Transcribe Diarize",
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "More options" }));
    await userEvent.click(screen.getByRole("switch", { name: "Streaming" }));

    rerender(
      <MeetingTranscriptionDialog
        {...props}
        models={models.filter(
          (model) => model.id !== "openai-gpt-4o-transcribe-diarize",
        )}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Start transcription" }),
    );

    expect(onSubmit).toHaveBeenCalledWith({
      model_id: "whisper-medium",
      language: "ko",
      streaming_enabled: false,
      speaker_separation_enabled: false,
    });
  });

  it("submits one capability-normalized request for every target", async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    const onOpenChange = vi.fn();
    render(
      <MeetingTranscriptionDialog
        open
        onOpenChange={onOpenChange}
        models={readyModels()}
        initialModelId="whisper-medium"
        initialLanguage="ko"
        targetCount={3}
        onSubmit={onSubmit}
      />,
    );

    expect(screen.getByText("Transcribe 3 meetings")).toBeTruthy();
    await userEvent.click(screen.getByRole("combobox", { name: "Model" }));
    await userEvent.click(
      screen.getByRole("option", {
        name: "OpenAI · GPT-4o Transcribe Diarize",
      }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Start 3 transcriptions" }),
    );

    expect(onSubmit).toHaveBeenCalledWith({
      model_id: "openai-gpt-4o-transcribe-diarize",
      language: "ko",
      streaming_enabled: false,
      speaker_separation_enabled: true,
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("says that a required option is on instead of offering a switch", async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    render(
      <MeetingTranscriptionDialog
        open
        onOpenChange={vi.fn()}
        models={readyModels()}
        initialModelId="soniox-realtime-v5"
        initialLanguage="auto"
        targetCount={1}
        onSubmit={onSubmit}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.getByText("Always on with this model")).toBeTruthy();
    expect(screen.getByText(/^Needs OpenAI/)).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Start transcription" }),
    );

    expect(onSubmit).toHaveBeenCalledWith({
      model_id: "soniox-realtime-v5",
      language: "auto",
      language_hints: ["en", "ko"],
      streaming_enabled: true,
      speaker_separation_enabled: false,
    });
  });

  it("starts each model with its own speaker labels and says what they mean", async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    render(
      <MeetingTranscriptionDialog
        open
        onOpenChange={vi.fn()}
        models={modelsWithSpeakers()}
        initialModelId="soniox-async-v5"
        initialLanguage="auto"
        targetCount={1}
        onSubmit={onSubmit}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "More options" }));
    expect(labelsOn()).toBe(false);
    expect(
      screen.getByText(/Everyone keeps theirs for the whole meeting/),
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole("switch", { name: "Speaker labels" }),
    );

    await chooseModel("OpenAI · GPT-4o Transcribe Diarize");
    expect(labelsOn()).toBe(true);
    expect(
      screen.getByText(/Letters start over in each part of the recording/),
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole("switch", { name: "Speaker labels" }),
    );

    // Every model keeps what was chosen for it.
    await chooseModel("Whisper Medium");
    expect(
      screen.getByText(
        "Needs OpenAI · GPT-4o Transcribe Diarize or Soniox · Async V6",
      ),
    ).toBeTruthy();
    await chooseModel("OpenAI · GPT-4o Transcribe Diarize");
    expect(labelsOn()).toBe(false);
    await chooseModel("Soniox · Async V6");
    expect(labelsOn()).toBe(true);

    await userEvent.click(
      screen.getByRole("button", { name: "Start transcription" }),
    );
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        model_id: "soniox-async-v5",
        speaker_separation_enabled: true,
      }),
    );
  });

  it("starts with what the meeting had before", async () => {
    render(
      <MeetingTranscriptionDialog
        open
        onOpenChange={vi.fn()}
        models={modelsWithSpeakers()}
        initialModelId="soniox-async-v5"
        initialLanguage="auto"
        initialSpeakerLabels
        targetCount={1}
        onSubmit={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "More options" }));
    expect(labelsOn()).toBe(true);
  });

  it("stays open while it is starting", async () => {
    let finish: (started: boolean) => void = () => {};
    const onOpenChange = vi.fn();
    render(
      <MeetingTranscriptionDialog
        open
        onOpenChange={onOpenChange}
        models={readyModels()}
        initialModelId="whisper-medium"
        initialLanguage="auto"
        targetCount={1}
        onSubmit={() => new Promise<boolean>((resolve) => (finish = resolve))}
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Start transcription" }),
    );
    await userEvent.keyboard("{Escape}");
    expect(onOpenChange).not.toHaveBeenCalled();
    finish(true);
    await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("warns that starting over replaces the saved parts", () => {
    render(
      <MeetingTranscriptionDialog
        open
        onOpenChange={vi.fn()}
        models={readyModels()}
        initialModelId="whisper-medium"
        initialLanguage="auto"
        targetCount={1}
        savedParts={4}
        onSubmit={vi.fn()}
      />,
    );
    expect(
      screen.getByText(
        "This replaces the 4 parts that are already transcribed.",
      ),
    ).toBeTruthy();
  });

  it("explains what is missing when no model can transcribe meetings", () => {
    render(
      <MeetingTranscriptionDialog
        open
        onOpenChange={vi.fn()}
        models={[]}
        initialModelId=""
        initialLanguage="auto"
        targetCount={1}
        onSubmit={vi.fn()}
      />,
    );
    expect(
      screen.getByText(/No model can transcribe meetings yet/),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Start transcription" }),
    ).toBeNull();
  });

  it("uses configured Soniox hints and can request automatic detection", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(true);
    render(
      <MeetingTranscriptionDialog
        open
        onOpenChange={vi.fn()}
        models={readyModels()}
        initialModelId="soniox-async-v5"
        initialLanguage="auto"
        initialLanguageHints={["ja", "en"]}
        targetCount={1}
        onSubmit={onSubmit}
      />,
    );
    const hints = screen.getByRole("button", {
      name: "Expected languages",
    });
    expect(hints.textContent).toBe("English, Japanese");
    await user.click(hints);
    await user.click(screen.getByRole("menuitem", { name: "Auto-detect" }));
    await user.click(
      screen.getByRole("button", { name: "Start transcription" }),
    );
    expect(onSubmit).toHaveBeenCalledWith({
      model_id: "soniox-async-v5",
      language: "auto",
      language_hints: [],
      streaming_enabled: false,
      speaker_separation_enabled: false,
    });
  });

  it("stays open and shows the submission error when submission fails", async () => {
    const onOpenChange = vi.fn();
    render(
      <MeetingTranscriptionDialog
        open
        onOpenChange={onOpenChange}
        models={readyModels()}
        initialModelId="whisper-medium"
        initialLanguage="auto"
        targetCount={2}
        error="Could not start 1 of 2 meetings."
        onSubmit={vi.fn().mockResolvedValue(false)}
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Start 2 transcriptions" }),
    );

    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "Could not start 1 of 2 meetings.",
    );
  });
});
