// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TranscriptDay } from "@/lib/types";
import type { TextRoute } from "@/lib/text-route";
import { ReportComposer } from "./ReportComposer";

const days: TranscriptDay[] = [
  { day: "2026-07-25", count: 3 },
  { day: "2026-07-27", count: 4 },
];

const ready: TextRoute = {
  provider: "openrouter",
  providerLabel: "OpenRouter",
  model: "z-ai/glm-5.2",
  blockedReason: null,
};
const routes = { summary: ready, detailed_report: ready };
const noKey: TextRoute = {
  ...ready,
  blockedReason: "Add an OpenRouter API key in Settings › Integrations",
};

function renderComposer(overrides: Partial<Parameters<typeof ReportComposer>[0]> = {}) {
  const onGenerate = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <ReportComposer
      days={days}
      hasActiveRun={false}
      maxIterations={3}
      routes={routes}
      onGenerate={onGenerate}
      onOpenChange={onOpenChange}
      open
      {...overrides}
    />,
  );
  return { onGenerate, onOpenChange };
}

function generateButton() {
  return screen.getByRole("button", { name: "Generate" }) as HTMLButtonElement;
}

afterEach(cleanup);

describe("ReportComposer", () => {
  it("preserves the edited day selection while captures refresh", async () => {
    const onGenerate = vi.fn();
    const props = {
      hasActiveRun: false,
      maxIterations: 3,
      routes,
      onGenerate,
      onOpenChange: vi.fn(),
      open: true,
    };
    const { rerender } = render(<ReportComposer {...props} days={days} />);

    await userEvent.click(
      screen.getByRole("checkbox", { name: /2026-07-25/ }),
    );
    rerender(<ReportComposer {...props} days={[...days]} />);
    await userEvent.click(screen.getByRole("button", { name: "Generate" }));

    expect(onGenerate).toHaveBeenCalledWith("summary", [
      "2026-07-25",
      "2026-07-27",
    ]);
  });

  it("selects the newest day when captures finish loading", () => {
    const props = {
      hasActiveRun: false,
      maxIterations: 3,
      routes,
      onGenerate: vi.fn(),
      onOpenChange: vi.fn(),
      open: true,
    };
    const { rerender } = render(<ReportComposer {...props} days={[]} />);

    rerender(<ReportComposer {...props} days={days} />);

    expect(screen.getByText("4 captures from 2026-07-27")).toBeTruthy();
  });

  it("starts a fresh default selection when reopened", async () => {
    const onGenerate = vi.fn();
    const props = {
      hasActiveRun: false,
      maxIterations: 3,
      routes,
      onGenerate,
      onOpenChange: vi.fn(),
    };
    const { rerender } = render(
      <ReportComposer {...props} days={days} open />,
    );
    await userEvent.click(
      screen.getByRole("checkbox", { name: /2026-07-25/ }),
    );

    rerender(<ReportComposer {...props} days={days} open={false} />);
    rerender(<ReportComposer {...props} days={days} open />);
    await userEvent.click(screen.getByRole("button", { name: "Generate" }));

    expect(onGenerate).toHaveBeenCalledWith("summary", ["2026-07-27"]);
  });

  it("offers both report kinds with summary chosen by default", () => {
    renderComposer();

    const summary = screen.getByRole("radio", { name: /Summary/ }) as HTMLInputElement;
    const detailed = screen.getByRole("radio", {
      name: /Detailed report/,
    }) as HTMLInputElement;

    expect(summary.checked).toBe(true);
    expect(detailed.checked).toBe(false);
  });

  it("lists each capture day with its count, newest first", () => {
    renderComposer();

    const listed = screen
      .getAllByRole("checkbox")
      .map((checkbox) => checkbox.closest("label")?.textContent ?? "");

    expect(listed[0]).toContain("2026-07-27");
    expect(listed[0]).toContain("4 captures");
    expect(listed[1]).toContain("2026-07-25");
    expect(listed[1]).toContain("3 captures");
  });

  it("generates the chosen kind for the selected days", async () => {
    const user = userEvent.setup();
    const { onGenerate } = renderComposer();

    await user.click(screen.getByRole("radio", { name: /Detailed report/ }));
    await user.click(screen.getByRole("checkbox", { name: /2026-07-25/ }));
    await user.click(screen.getByRole("button", { name: "Generate" }));

    expect(onGenerate).toHaveBeenCalledWith("detailed_report", [
      "2026-07-25",
      "2026-07-27",
    ]);
  });

  it("recomputes the scope as days are toggled", async () => {
    const user = userEvent.setup();
    renderComposer();

    expect(screen.getByText("4 captures from 2026-07-27")).toBeTruthy();

    await user.click(screen.getByRole("checkbox", { name: /2026-07-25/ }));

    expect(
      screen.getByText("7 captures across 2 days · 2026-07-25 → 2026-07-27"),
    ).toBeTruthy();
  });

  it("blocks generation without an OpenRouter key and offers Settings", async () => {
    const user = userEvent.setup();
    const onOpenIntegrationSettings = vi.fn();
    renderComposer({
      routes: { summary: noKey, detailed_report: ready },
      onOpenIntegrationSettings,
    });

    expect(generateButton().disabled).toBe(true);
    expect(screen.getByText(/OpenRouter API key/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Open Integrations" }));
    expect(onOpenIntegrationSettings).toHaveBeenCalled();
  });

  it("gates and names the model of the selected report kind only", async () => {
    const user = userEvent.setup();
    renderComposer({
      routes: {
        summary: ready,
        detailed_report: {
          provider: "custom",
          providerLabel: "chat server",
          model: "",
          blockedReason: "Add an OpenAI-compatible chat server",
        },
      },
    });

    expect(screen.getByText("z-ai/glm-5.2 · OpenRouter")).toBeTruthy();
    expect(generateButton().disabled).toBe(false);

    await user.click(screen.getByRole("radio", { name: /Detailed report/ }));

    expect(screen.getByText("Not set up · chat server")).toBeTruthy();
    expect(screen.getByText(/OpenAI-compatible chat server/)).toBeTruthy();
    expect(generateButton().disabled).toBe(true);
  });

  it("disables Generate with an explanation for prop-level gates", () => {
    const cases: Array<{
      label: string;
      overrides: Partial<Parameters<typeof ReportComposer>[0]>;
      explanation: string | RegExp;
    }> = [
      {
        label: "active run",
        overrides: { hasActiveRun: true },
        explanation: /already being generated/,
      },
      {
        label: "no capture days",
        overrides: { days: [] },
        explanation: "No captures to report on yet",
      },
    ];

    for (const { label, overrides, explanation } of cases) {
      cleanup();
      renderComposer(overrides);

      expect(generateButton().disabled, label).toBe(true);
      expect(screen.getByText(explanation)).toBeTruthy();
    }
  });

  it("blocks generation once every day is deselected", async () => {
    const user = userEvent.setup();
    renderComposer();

    await user.click(screen.getByRole("checkbox", { name: /2026-07-27/ }));

    expect(generateButton().disabled).toBe(true);
    expect(screen.getByText(/at least one day/)).toBeTruthy();
    expect(screen.getByText("No captures selected")).toBeTruthy();
  });

  it("surfaces day-loading and run-start failures in an alert", () => {
    const cases: Array<{
      label: string;
      overrides: Partial<Parameters<typeof ReportComposer>[0]>;
      message: string;
    }> = [
      {
        label: "day-loading failure",
        overrides: { days: [], daysError: "transcript index unavailable" },
        message: "transcript index unavailable",
      },
      {
        label: "run-start failure",
        overrides: { error: "OpenRouter returned 429" },
        message: "OpenRouter returned 429",
      },
    ];

    for (const { label, overrides, message } of cases) {
      cleanup();
      renderComposer(overrides);

      expect(screen.getByRole("alert").textContent, label).toContain(message);
    }
  });

  it("shows the model and iteration budget the run will use", () => {
    renderComposer();

    expect(screen.getByText("z-ai/glm-5.2 · OpenRouter")).toBeTruthy();
    expect(screen.getByText("Up to 3 passes")).toBeTruthy();
  });

  it("closes on Cancel", async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderComposer();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
