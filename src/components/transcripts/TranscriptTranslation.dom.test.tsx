// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TranscriptTranslation } from "./TranscriptTranslation";
import { transformText, cancelTextTransform } from "@/lib/tauri-client";
import type { TranslationPreferences } from "@/lib/text-translation";

vi.mock("@/lib/tauri-client", () => ({
  transformText: vi.fn(),
  cancelTextTransform: vi.fn().mockResolvedValue(undefined),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("transcript translation", () => {
  it("requests and shows nothing when translation is off or untargeted", () => {
    const base: TranslationPreferences = {
      enabled: true,
      language: "ko",
      model: "model",
      configured: true,
    };
    const cases: { label: string; preferences: TranslationPreferences }[] = [
      { label: "translation off", preferences: { ...base, enabled: false } },
      { label: "language null", preferences: { ...base, language: null } },
      { label: "language auto", preferences: { ...base, language: "auto" } },
    ];

    for (const { label, preferences } of cases) {
      cleanup();
      vi.clearAllMocks();
      const { container } = render(
        <TranscriptTranslation text="Original one" preferences={preferences} />,
      );

      expect(transformText, label).not.toHaveBeenCalled();
      expect(container.innerHTML, label).toBe("");
    }
  });

  it("ignores a late result after the target language changes and cancels old work", async () => {
    let resolveOld!: (value: Awaited<ReturnType<typeof transformText>>) => void;
    vi.mocked(transformText)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve;
          }),
      )
      .mockResolvedValueOnce({
        kind: "translate",
        text: "新しい翻訳",
        target_language: "ja",
        model: "model",
      });
    const view = render(
      <TranscriptTranslation
        text="Original two"
        preferences={{
          enabled: true,
          language: "ko",
          model: "model",
          configured: true,
        }}
      />,
    );
    await waitFor(() => expect(transformText).toHaveBeenCalledTimes(1));
    view.rerender(
      <TranscriptTranslation
        text="Original two"
        preferences={{
          enabled: true,
          language: "ja",
          model: "model",
          configured: true,
        }}
      />,
    );
    expect(await screen.findByText("新しい翻訳")).toBeTruthy();
    await act(async () =>
      resolveOld({
        kind: "translate",
        text: "late Korean",
        target_language: "ko",
        model: "model",
      }),
    );
    expect(screen.queryByText("late Korean")).toBeNull();
    expect(cancelTextTransform).toHaveBeenCalled();
  });

  it("says why a request failed and offers to retry it", async () => {
    vi.mocked(transformText)
      .mockRejectedValueOnce(new Error("Provider unavailable"))
      .mockResolvedValueOnce({
        kind: "translate",
        text: "재시도 성공",
        target_language: "ko",
        model: "model",
      });
    render(
      <TranscriptTranslation
        text="Original three"
        preferences={{
          enabled: true,
          language: "ko",
          model: "model",
          configured: true,
        }}
      />,
    );
    expect(
      await screen.findByText("Could not translate. Provider unavailable"),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry translation" }));
    expect(await screen.findByText("재시도 성공")).toBeTruthy();
  });
});

describe("unset transcript translation language", () => {
  const preferences = {
    enabled: true,
    language: "ko" as const,
    configured: true,
    model: "model",
  };

  it("cancels pending work and ignores its result when the target is cleared", async () => {
    let finish!: (value: Awaited<ReturnType<typeof transformText>>) => void;
    vi.mocked(transformText).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { rerender } = render(
      <TranscriptTranslation
        text="Pending target source"
        preferences={preferences}
      />,
    );
    await waitFor(() => expect(transformText).toHaveBeenCalledOnce());
    expect(screen.getByText("Translating…")).toBeTruthy();
    rerender(
      <TranscriptTranslation
        text="Pending target source"
        preferences={{ ...preferences, language: null }}
      />,
    );
    expect(cancelTextTransform).toHaveBeenCalledOnce();
    await act(async () =>
      finish({
        kind: "translate",
        text: "Late translation",
        target_language: "ko",
        model: "model",
      }),
    );
    expect(screen.queryByText("Late translation")).toBeNull();
    expect(screen.queryByText("Translating…")).toBeNull();
    expect(transformText).toHaveBeenCalledOnce();
  });

  it("hides an existing translation when the target is cleared", async () => {
    vi.mocked(transformText).mockResolvedValueOnce({
      kind: "translate",
      text: "Completed translation",
      target_language: "ko",
      model: "model",
    });
    const { rerender } = render(
      <TranscriptTranslation
        text="Completed target source"
        preferences={preferences}
      />,
    );
    expect(await screen.findByText("Completed translation")).toBeTruthy();
    rerender(
      <TranscriptTranslation
        text="Completed target source"
        preferences={{ ...preferences, language: null }}
      />,
    );
    expect(screen.queryByText("Completed translation")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Copy translation" }),
    ).toBeNull();
  });
});

describe("transcript translation request", () => {
  const preferences = {
    enabled: true,
    language: "ko" as const,
    configured: true,
    model: "model",
  };

  it("waits until the row is near the screen", async () => {
    let show!: () => void;
    const disconnect = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(notify: (entries: { isIntersecting: boolean }[]) => void) {
          show = () => notify([{ isIntersecting: true }]);
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    vi.mocked(transformText).mockResolvedValue({
      kind: "translate",
      text: "화면 근처",
      target_language: "ko",
      model: "model",
    });
    render(
      <TranscriptTranslation text="Far below" preferences={preferences} />,
    );
    expect(transformText).not.toHaveBeenCalled();
    act(() => show());
    expect(await screen.findByText("화면 근처")).toBeTruthy();
    expect(transformText).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("copies the translation, not the original", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    vi.mocked(transformText).mockResolvedValue({
      kind: "translate",
      text: "복사할 번역",
      target_language: "ko",
      model: "model",
    });
    render(
      <TranscriptTranslation text="Copy source" preferences={preferences} />,
    );
    await screen.findByText("복사할 번역");
    fireEvent.click(screen.getByRole("button", { name: "Copy translation" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("복사할 번역"));
  });
});
