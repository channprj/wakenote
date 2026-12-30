// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TranscriptDay } from "@/lib/types";
import type { TextRoute } from "@/lib/text-route";
import { ReportComposer } from "./ReportComposer";

const days: TranscriptDay[] = [
  { day: "2026-07-25", count: 3 },
  { day: "2026-07-27", count: 4 },
];

/** The scope line, with the thin spaces Intl puts in ranges made plain. */
function scope() {
  return screen.getByRole("status").textContent?.replace(/\s/g, " ");
}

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

function renderComposer(
  overrides: Partial<Parameters<typeof ReportComposer>[0]> = {},
) {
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
      onOpenIntegrationSettings={vi.fn()}
      onReloadDays={vi.fn()}
      open
      {...overrides}
    />,
  );
  return { onGenerate, onOpenChange };
}

function generateButton() {
  return screen.getByRole("button", {
    name: "Write summary",
  }) as HTMLButtonElement;
}

afterEach(cleanup);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 6, 27, 12));
  // Radix measures a checkbox inside a form.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ReportComposer", () => {
  it("says that meetings are summarized elsewhere and leads there", async () => {
    const onOpenMeetings = vi.fn();
    renderComposer({ onOpenMeetings });
    expect(screen.getByText(/^Meetings are not included/).textContent).toBe(
      "Meetings are not included. Summarize them from Meetings.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Meetings" }));
    expect(onOpenMeetings).toHaveBeenCalledOnce();
  });

  it("says so too when there are no transcripts", () => {
    renderComposer({ days: [] });
    expect(screen.getByText(/^Meetings are not included/)).toBeTruthy();
  });

  it("preserves the edited day selection while days refresh", async () => {
    const onGenerate = vi.fn();
    const props = {
      hasActiveRun: false,
      maxIterations: 3,
      routes,
      onGenerate,
      onOpenChange: vi.fn(),
      onOpenIntegrationSettings: vi.fn(),
      onReloadDays: vi.fn(),
      open: true,
    };
    const { rerender } = render(<ReportComposer {...props} days={days} />);

    await userEvent.click(screen.getByRole("checkbox", { name: /July 25/ }));
    rerender(<ReportComposer {...props} days={[...days]} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Write summary" }),
    );

    expect(onGenerate).toHaveBeenCalledWith("summary", [
      "2026-07-25",
      "2026-07-27",
    ]);
  });

  it("selects the newest day when the days finish loading", () => {
    const props = {
      hasActiveRun: false,
      maxIterations: 3,
      routes,
      onGenerate: vi.fn(),
      onOpenChange: vi.fn(),
      onOpenIntegrationSettings: vi.fn(),
      onReloadDays: vi.fn(),
      open: true,
    };
    const { rerender } = render(<ReportComposer {...props} days={[]} />);

    rerender(<ReportComposer {...props} days={days} />);

    expect(scope()).toContain("4 transcripts from today");
  });

  it("starts a fresh default selection when reopened", async () => {
    const onGenerate = vi.fn();
    const props = {
      hasActiveRun: false,
      maxIterations: 3,
      routes,
      onGenerate,
      onOpenChange: vi.fn(),
      onOpenIntegrationSettings: vi.fn(),
      onReloadDays: vi.fn(),
    };
    const { rerender } = render(<ReportComposer {...props} days={days} open />);
    await userEvent.click(screen.getByRole("checkbox", { name: /July 25/ }));

    rerender(<ReportComposer {...props} days={days} open={false} />);
    rerender(<ReportComposer {...props} days={days} open />);
    await userEvent.click(
      screen.getByRole("button", { name: "Write summary" }),
    );

    expect(onGenerate).toHaveBeenCalledWith("summary", ["2026-07-27"]);
  });

  it("offers both report kinds with summary chosen by default", () => {
    renderComposer();

    const summary = screen.getByRole("radio", {
      name: /Summary/,
    }) as HTMLInputElement;
    const detailed = screen.getByRole("radio", {
      name: /Detailed report/,
    }) as HTMLInputElement;

    expect(summary.checked).toBe(true);
    expect(detailed.checked).toBe(false);
  });

  it("lists each day with its count, newest first", () => {
    renderComposer();

    const listed = screen
      .getAllByRole("listitem")
      .map((item) => item.textContent ?? "");

    expect(listed[0]).toContain("Today Monday, July 27");
    expect(listed[0]).toContain("4 transcripts");
    expect(listed[1]).toContain("Saturday, July 25");
    expect(listed[1]).toContain("3 transcripts");
  });

  it("generates the chosen kind for the selected days", async () => {
    const user = userEvent.setup();
    const { onGenerate } = renderComposer();

    await user.click(screen.getByRole("radio", { name: /Detailed report/ }));
    await user.click(screen.getByRole("checkbox", { name: /July 25/ }));
    await user.click(screen.getByRole("button", { name: "Write report" }));

    expect(onGenerate).toHaveBeenCalledWith("detailed_report", [
      "2026-07-25",
      "2026-07-27",
    ]);
  });

  it("recomputes the scope as days are toggled", async () => {
    const user = userEvent.setup();
    renderComposer();

    expect(scope()).toContain("4 transcripts from today");

    await user.click(screen.getByRole("checkbox", { name: /July 25/ }));

    expect(scope()).toContain("7 transcripts from 2 days, Jul 25 – 27");
  });

  it("covers a period in one click", async () => {
    const user = userEvent.setup();
    const { onGenerate } = renderComposer();
    const week = screen.getByRole("button", { name: "Last 7 days" });
    expect(week.getAttribute("aria-pressed")).toBe("false");

    await user.click(week);

    expect(week.getAttribute("aria-pressed")).toBe("true");
    await user.click(generateButton());
    expect(onGenerate).toHaveBeenCalledWith("summary", [
      "2026-07-25",
      "2026-07-27",
    ]);
  });

  it("selects and clears every day at once", async () => {
    const user = userEvent.setup();
    const { onGenerate } = renderComposer();
    const all = screen.getByRole("checkbox", { name: "Select all" });
    const preset = () =>
      screen
        .getByRole("button", { name: "Last 7 days" })
        .getAttribute("aria-pressed");
    expect(all.getAttribute("aria-checked")).toBe("mixed");

    await user.click(all);
    expect(all.getAttribute("aria-checked")).toBe("true");
    expect(preset()).toBe("true");

    await user.click(all);
    expect(all.getAttribute("aria-checked")).toBe("false");
    expect(preset()).toBe("false");
    expect(generateButton().disabled).toBe(true);

    await user.click(all);
    await user.click(generateButton());
    expect(onGenerate).toHaveBeenCalledWith("summary", [
      "2026-07-25",
      "2026-07-27",
    ]);
  });

  it("keeps a cleared selection while days refresh", async () => {
    const props = {
      hasActiveRun: false,
      maxIterations: 3,
      routes,
      onGenerate: vi.fn(),
      onOpenChange: vi.fn(),
      onOpenIntegrationSettings: vi.fn(),
      onReloadDays: vi.fn(),
      open: true,
    };
    const { rerender } = render(<ReportComposer {...props} days={days} />);
    const all = screen.getByRole("checkbox", { name: "Select all" });
    await userEvent.click(all);
    await userEvent.click(all);

    rerender(<ReportComposer {...props} days={[...days]} />);

    expect(all.getAttribute("aria-checked")).toBe("false");
  });

  it("offers Integrations instead of writing without an OpenRouter key", async () => {
    const user = userEvent.setup();
    const onOpenIntegrationSettings = vi.fn();
    renderComposer({
      routes: { summary: noKey, detailed_report: ready },
      onOpenIntegrationSettings,
    });

    expect(screen.queryByRole("button", { name: "Write summary" })).toBeNull();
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

    expect(scope()).toContain("glm-5.2 on OpenRouter");
    expect(generateButton().disabled).toBe(false);

    await user.click(screen.getByRole("radio", { name: /Detailed report/ }));

    expect(screen.getByText(/OpenAI-compatible chat server/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Write report" })).toBeNull();
  });

  it("cannot write, and says why, for prop-level gates", () => {
    const cases: Array<{
      label: string;
      overrides: Partial<Parameters<typeof ReportComposer>[0]>;
      explanation: string | RegExp;
    }> = [
      {
        label: "active run",
        overrides: { hasActiveRun: true },
        explanation: /being written/,
      },
      {
        label: "no days",
        overrides: { days: [] },
        explanation: /no transcripts yet/,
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

    await user.click(screen.getByRole("checkbox", { name: /July 27/ }));

    expect(generateButton().disabled).toBe(true);
    expect(screen.getByText(/at least one day/)).toBeTruthy();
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

  it("loads the days again after a failure", async () => {
    const onReloadDays = vi.fn();
    renderComposer({ days: [], daysError: "index unavailable", onReloadDays });

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(onReloadDays).toHaveBeenCalledOnce();
  });

  it("shows the model and the pass limit the run will use", () => {
    renderComposer();

    expect(scope()).toContain("glm-5.2 on OpenRouter, up to 3 passes");
  });

  it("closes on Cancel", async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderComposer();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
