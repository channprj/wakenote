// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/components/ui/sonner";
import { forgetScroll } from "@/hooks/use-kept-scroll";
import { primaryModifierEventInit, shortcutHint } from "@/lib/primary-modifier";
import {
  applyListVisibilityRequest,
  emptyListVisibilityState,
} from "@/lib/list-visibility";
import type { TextRoute } from "@/lib/text-route";
import type {
  LlmReportHistoryItem,
  LlmReportRunSnapshot,
  SetListVisibilityRequest,
} from "@/lib/types";

const client = vi.hoisted(() => ({
  cancelLlmReport: vi.fn(),
  downloadLlmReport: vi.fn(),
  listLlmReportHistory: vi.fn(),
  listLlmReportRuns: vi.fn(),
  loadListVisibility: vi.fn(),
  meetingDetail: vi.fn(async () => Promise.reject(new Error("gone"))),
  loadLlmReportHistoryDetail: vi.fn(),
  loadTranscriptDays: vi.fn(),
  loadTranscriptsForDay: vi.fn(),
  retryLlmReport: vi.fn(),
  setListVisibility: vi.fn(),
  startLlmReport: vi.fn(),
  subscribeLlmReportRuns: vi.fn(),
}));
vi.mock("@/lib/tauri-client", () => client);

import { ReportHistoryPanel, reportsPlace } from "./ReportHistoryPanel";

let reports: LlmReportHistoryItem[];
let runs: LlmReportRunSnapshot[];
let contents: Record<string, string>;
let publishRun: (run: LlmReportRunSnapshot) => void;

const NOW = new Date(2026, 6, 27, 12);

function report(
  id: string,
  content: string,
  overrides: Partial<LlmReportHistoryItem> = {},
): LlmReportHistoryItem {
  contents[id] = content;
  return {
    report_id: id,
    kind: "summary",
    created_at: new Date(2026, 6, 27, 9, 24).toISOString(),
    file_name: `${id}.md`,
    report_path: `/tmp/${expect.getState().currentTestName}/${id}.md`,
    model: "z-ai/glm-5.2",
    iterations_used: 1,
    max_iterations: 3,
    success_criteria_met: true,
    completion_reason: "success_criteria_met",
    quality_feedback: "Complete and grounded.",
    selected_count: 4,
    date_range: "2026-07-26",
    usage: {
      request_count: 2,
      prompt_tokens: 180,
      completion_tokens: 60,
      total_tokens: 240,
      cost: 0.0015,
    },
    legacy: false,
    ...overrides,
  };
}

function run(
  id: string,
  overrides: Partial<LlmReportRunSnapshot> = {},
): LlmReportRunSnapshot {
  return {
    run_id: id,
    parent_run_id: null,
    revision: 1,
    status: "running",
    stage: "evaluating",
    kind: "detailed_report",
    created_at: new Date(2026, 6, 27, 11, 57, 30).toISOString(),
    updated_at: new Date(2026, 6, 27, 11, 59).toISOString(),
    started_at: new Date(2026, 6, 27, 11, 57, 30).toISOString(),
    finished_at: null,
    iteration: 1,
    max_iterations: 3,
    message: "Checking success criteria",
    detail: null,
    error: null,
    progress: [
      {
        run_id: id,
        stage: "generating",
        iteration: 1,
        max_iterations: 3,
        message: "Drafting report",
        detail: null,
      },
      {
        run_id: id,
        stage: "evaluating",
        iteration: 1,
        max_iterations: 3,
        message: "Checking success criteria",
        detail: "The dates need a source.",
      },
    ],
    model: "z-ai/glm-5.2",
    selected_count: 2,
    date_range: "2026-07-27",
    report_id: null,
    report_path: null,
    completion_reason: null,
    success_criteria_met: null,
    quality_feedback: null,
    usage: null,
    ...overrides,
  };
}

const waiting = (id: string, overrides: Partial<LlmReportRunSnapshot> = {}) =>
  run(id, {
    status: "queued",
    stage: null,
    started_at: null,
    iteration: 0,
    progress: [],
    ...overrides,
  });

const ready: TextRoute = {
  provider: "openrouter",
  providerLabel: "OpenRouter",
  model: "z-ai/glm-5.2",
  blockedReason: null,
};

async function renderPanel(
  overrides: Partial<Parameters<typeof ReportHistoryPanel>[0]> = {},
) {
  const props = {
    routes: { summary: ready, detailed_report: ready },
    maxIterations: 3,
    onOpenIntegrationSettings: vi.fn(),
    ...overrides,
  };
  const panel = (more: { listRequest?: number } = {}) => (
    <>
      <ReportHistoryPanel {...props} {...more} />
      <Toaster />
    </>
  );
  const view = render(panel());
  await waitFor(() =>
    expect(
      screen.queryByRole("status", { name: "Loading reports" }),
    ).toBeNull(),
  );
  const requestList = (listRequest: number) =>
    view.rerender(panel({ listRequest }));
  return { ...view, ...props, requestList };
}

const row = (title: string | RegExp) =>
  screen.getByRole("button", { name: title }).closest("li")!;
const openMenu = async (scope = within(document.body)) => {
  await userEvent.click(scope.getByRole("button", { name: /^More actions/ }));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  reports = [];
  runs = [];
  contents = {};
  let hidden = emptyListVisibilityState();
  for (const mock of Object.values(client)) mock.mockReset();
  client.listLlmReportHistory.mockImplementation(async () => [...reports]);
  client.listLlmReportRuns.mockImplementation(async () => [...runs]);
  client.subscribeLlmReportRuns.mockImplementation(async (listener) => {
    publishRun = (next) => act(() => listener(next));
    return vi.fn();
  });
  client.loadLlmReportHistoryDetail.mockImplementation(async (id: string) => ({
    item: reports.find((item) => item.report_id === id),
    content: contents[id],
  }));
  client.loadListVisibility.mockImplementation(async () => hidden);
  client.setListVisibility.mockImplementation(
    async (request: SetListVisibilityRequest) => {
      hidden = applyListVisibilityRequest(hidden, request);
      return hidden;
    },
  );
  client.loadTranscriptDays.mockResolvedValue([
    { day: "2026-07-27", count: 2 },
  ]);
  client.loadTranscriptsForDay.mockResolvedValue([{ text: "hello" }]);
});

const untouched = { ...reportsPlace };
afterEach(() => {
  cleanup();
  Object.assign(reportsPlace, untouched);
  forgetScroll("reports");
  toast.dismiss();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("report list", () => {
  it("groups reports by day under what they are about", async () => {
    reports = [
      report("a", "# Standup notes\n\nText"),
      report("b", "# Summary\n\nSearch ships first.", {
        kind: "detailed_report",
        created_at: new Date(2026, 6, 26, 15, 2).toISOString(),
        date_range: "2026-07-24 ~ 2026-07-26",
      }),
    ];
    await renderPanel();

    const today = screen.getByRole("region", { name: "Today" });
    const yesterday = screen.getByRole("region", { name: "Yesterday" });
    expect(
      await within(today).findByRole("button", { name: "Standup notes" }),
    ).toBeTruthy();
    expect(today.textContent).toContain("Summary of yesterday · 4 transcripts");
    expect(
      within(yesterday).getByRole("button", { name: "Search ships first." }),
    ).toBeTruthy();
    expect(yesterday.textContent?.replace(/\s/g, " ")).toContain(
      "Detailed report of Jul 24 – 26",
    );
  });

  it("orders by time even when time zones are written differently", async () => {
    // 01:00 UTC is 10:00 in Seoul, one hour before the report.
    runs = [
      run("older", {
        status: "cancelled",
        created_at: "2026-07-27T01:00:00+00:00",
      }),
      run("newer", {
        status: "cancelled",
        kind: "summary",
        created_at: "2026-07-27T02:30:00+00:00",
      }),
    ];
    reports = [
      report("a", "# Between", { created_at: "2026-07-27T11:00:00+09:00" }),
    ];
    await renderPanel();
    await screen.findByRole("button", { name: "Between" });

    expect(
      [...document.querySelectorAll<HTMLElement>("[data-key]")].map(
        (item) => item.dataset.key,
      ),
    ).toEqual(["run:newer", "report:a", "run:older"]);
  });

  it("puts a running report first, with its stage, pass, time, and Cancel", async () => {
    reports = [report("a", "# Standup notes")];
    runs = [run("live")];
    client.cancelLlmReport.mockResolvedValue(undefined);
    await renderPanel();

    const [first] = screen.getAllByRole("listitem");
    expect(first.textContent).toContain("Writing a detailed report");
    expect(first.textContent).toContain("Checking quality · Pass 1 of 3");
    expect(first.textContent).toContain("2:30");

    await userEvent.click(
      within(first).getByRole("button", { name: "Cancel" }),
    );
    expect(client.cancelLlmReport).toHaveBeenCalledWith("live");
  });

  it("explains a failed run in its row", async () => {
    runs = [
      run("failed", {
        status: "failed",
        stage: "failed",
        error: "OpenRouter request failed with HTTP 429",
      }),
    ];
    await renderPanel();

    expect(row("Detailed report of today").textContent).toContain(
      "Failed · OpenRouter is limiting requests",
    );
  });

  it("finds reports by title, model, and date, and by kind", async () => {
    reports = [
      report("a", "# Standup notes"),
      report("b", "# Customer interviews", {
        kind: "detailed_report",
        model: "anthropic/claude-sonnet-5",
      }),
    ];
    await renderPanel();
    await screen.findByRole("button", { name: "Customer interviews" });
    const find = screen.getByRole("searchbox", { name: "Find reports" });

    await userEvent.type(find, "INTERVIEWS claude");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);

    await userEvent.type(find, " zebra");
    expect(
      screen.getByText(/Nothing matches “INTERVIEWS claude zebra”/),
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "Show all reports" }),
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(2);

    await userEvent.click(screen.getByRole("tab", { name: "Summaries" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Standup notes" })).toBeTruthy();
  });

  it("finds what a row and its heading show, and nothing else", async () => {
    reports = [
      report("a", "# Standup notes", {
        created_at: new Date(2026, 6, 25, 9).toISOString(),
        date_range: "2026-06-12",
      }),
    ];
    runs = [
      run("live"),
      run("stopped", {
        kind: "summary",
        status: "cancelled",
        stage: "cancelled",
        message: "Stopped",
        created_at: new Date(2026, 6, 26, 8).toISOString(),
      }),
    ];
    await renderPanel();
    await screen.findByRole("button", { name: "Standup notes" });
    const find = screen.getByRole("searchbox", { name: "Find reports" });
    const found = async (query: string) => {
      await userEvent.clear(find);
      await userEvent.type(find, query);
      return [...document.querySelectorAll<HTMLElement>("[data-key]")].map(
        (item) => item.dataset.key,
      );
    };

    expect(await found("summary of jun 12")).toEqual(["report:a"]);
    expect(await found("saturday july 25")).toEqual(["report:a"]);
    expect(await found("yesterday")).toEqual(["run:stopped"]);
    expect(await found("sunday")).toEqual(["run:stopped"]);
    expect(await found("canceled")).toEqual(["run:stopped"]);
    expect(await found("in progress")).toEqual(["run:live"]);
    expect(await found("monday")).toEqual([]);
  });

  it("names the list its filter tabs control, also when nothing matches", async () => {
    reports = [report("a", "# Standup notes")];
    await renderPanel();

    const list = screen.getByRole("tabpanel", { name: "Reports" });
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab.getAttribute("aria-controls")).toBe(list.id);
    }
    await userEvent.click(
      screen.getByRole("tab", { name: "Detailed reports" }),
    );
    expect(
      within(screen.getByRole("tabpanel", { name: "Reports" })).getByText(
        "No detailed reports here",
      ),
    ).toBeTruthy();
  });

  it("offers the first report when there is none", async () => {
    await renderPanel();

    expect(screen.getByText("No reports yet")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "New report" })).toHaveLength(
      1,
    );
  });

  it("shows a load failure and tries again", async () => {
    client.listLlmReportHistory.mockRejectedValueOnce(new Error("disk gone"));
    reports = [report("a", "# Standup notes")];
    await renderPanel();

    expect(screen.getByRole("alert").textContent).toContain("disk gone");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(
      await screen.findByRole("button", { name: "Standup notes" }),
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ignores an older list that arrives after a newer one", async () => {
    await renderPanel();
    let resolveOlder: (items: LlmReportHistoryItem[]) => void = () => {};
    client.listLlmReportHistory
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOlder = resolve;
          }),
      )
      .mockResolvedValueOnce([report("b", "# Roadmap")]);
    publishRun(run("one", { status: "completed", report_id: "a" }));
    publishRun(run("two", { status: "completed", report_id: "b" }));
    await screen.findByRole("button", { name: "Roadmap" });

    await act(async () => resolveOlder([]));

    expect(screen.getByRole("button", { name: "Roadmap" })).toBeTruthy();
  });
});

describe("hiding reports", () => {
  it("hides one report, offers Undo, and lists it under Hidden", async () => {
    reports = [report("a", "# Standup notes"), report("b", "# Roadmap")];
    await renderPanel();
    await screen.findByRole("button", { name: "Roadmap" });

    await userEvent.click(
      within(row("Roadmap")).getByRole("button", {
        name: "Hide Roadmap from the list",
      }),
    );
    expect(await screen.findByText("Report hidden")).toBeTruthy();
    expect(screen.getByText("The file stays on disk.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Roadmap" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: /^Hidden/ }));
    expect(screen.getByRole("button", { name: "Roadmap" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Standup notes" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /^Hidden/ }));

    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("button", { name: "Roadmap" })).toBeTruthy();
  });

  it("hides running and legacy reports in one batch without stopping them", async () => {
    reports = [report("old", "# Old notes", { legacy: true })];
    runs = [run("live")];
    await renderPanel();
    await screen.findByRole("button", { name: "Old notes" });

    await userEvent.click(
      screen.getByRole("checkbox", {
        name: "Select Writing a detailed report",
      }),
    );
    const bar = screen.getByRole("toolbar", { name: "Selection actions" });
    await userEvent.click(
      within(bar).getByRole("button", { name: "Select all" }),
    );
    expect(bar.textContent).toContain("2 selected");
    await userEvent.click(
      within(bar).getByRole("button", { name: "Hide from list" }),
    );

    expect(client.setListVisibility).toHaveBeenCalledWith({
      hidden: true,
      targets: [
        { kind: "report_run", id: "live" },
        { kind: "legacy_report", id: "old" },
      ],
    });
    expect(client.cancelLlmReport).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        screen.queryByRole("toolbar", { name: "Selection actions" }),
      ).toBeNull(),
    );
    expect(screen.getByText("Every report is hidden")).toBeTruthy();
  });

  it("selects every listed report from above the list", async () => {
    reports = [
      report("a", "# Standup notes"),
      report("b", "# Roadmap notes"),
      report("c", "# Retro"),
    ];
    await renderPanel();
    await screen.findByRole("button", { name: "Retro" });
    const all = screen.getByRole("checkbox", { name: "Select all" });
    expect(all.getAttribute("aria-checked")).toBe("false");

    await userEvent.click(
      screen.getByRole("checkbox", { name: "Select Retro" }),
    );
    expect(all.getAttribute("aria-checked")).toBe("mixed");
    await userEvent.type(screen.getByRole("searchbox"), "notes");
    await userEvent.click(all);
    expect(screen.getByText("2 selected")).toBeTruthy();
    expect(all.getAttribute("aria-checked")).toBe("true");

    await userEvent.click(all);
    expect(
      screen.queryByRole("toolbar", { name: "Selection actions" }),
    ).toBeNull();
  });

  it("extends a selection with Shift and clears it with Escape", async () => {
    reports = ["a", "b", "c"].map((id, index) =>
      report(id, `# Report ${id}`, {
        created_at: new Date(2026, 6, 27, 9 - index).toISOString(),
      }),
    );
    await renderPanel();
    await screen.findByRole("button", { name: "Report c" });
    const user = userEvent.setup();

    await user.click(screen.getByRole("checkbox", { name: "Select Report a" }));
    await user.keyboard("{Shift>}");
    await user.click(screen.getByRole("checkbox", { name: "Select Report c" }));
    await user.keyboard("{/Shift}");
    expect(screen.getByText("3 selected")).toBeTruthy();

    await user.keyboard("{Escape}");
    expect(screen.queryByText("3 selected")).toBeNull();
  });

  it("offers the hidden reports when there are no others", async () => {
    reports = [report("a", "# Standup notes"), report("b", "# Roadmap")];
    await client.setListVisibility({
      targets: ["a", "b"].map((id) => ({ kind: "legacy_report", id })),
      hidden: true,
    });
    for (const item of reports) item.legacy = true;
    await renderPanel();

    expect(screen.getByText("Every report is hidden")).toBeTruthy();
    expect(screen.queryByText(/^Turn a day of transcripts/)).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Show 2 hidden" }),
    );
    expect(await screen.findByRole("button", { name: "Roadmap" })).toBeTruthy();
  });

  it("keeps the selection and says why when hiding fails", async () => {
    reports = [report("a", "# Standup notes")];
    client.setListVisibility.mockRejectedValue(new Error("read-only disk"));
    await renderPanel();
    const checkbox = await screen.findByRole("checkbox", {
      name: "Select Standup notes",
    });

    await userEvent.click(checkbox);
    await userEvent.click(
      within(
        screen.getByRole("toolbar", { name: "Selection actions" }),
      ).getByRole("button", { name: "Hide from list" }),
    );

    expect(await screen.findByText("read-only disk")).toBeTruthy();
    expect(checkbox.getAttribute("aria-checked")).toBe("true");
  });
});

describe("reading a report", () => {
  it("opens the report text and comes back to the same place", async () => {
    reports = [
      report("a", "# Standup notes\n\nWe ship Friday."),
      report("b", "# Roadmap"),
    ];
    await renderPanel();
    await screen.findByRole("button", { name: "Standup notes" });
    await userEvent.type(screen.getByRole("searchbox"), "standup");
    document.querySelector('[data-slot="page-body"]')!.scrollTop = 120;

    await userEvent.click(
      screen.getByRole("button", { name: "Standup notes" }),
    );
    expect(
      await within(screen.getByRole("article")).findByRole("heading", {
        name: "Standup notes",
      }),
    ).toBeTruthy();
    expect(await screen.findByText("We ship Friday.")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Reports" }));
    expect(document.activeElement?.textContent).toBe("Standup notes");
    expect(document.querySelector('[data-slot="page-body"]')!.scrollTop).toBe(
      120,
    );
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe(
      "standup",
    );
  });

  it("goes back with Escape, but only after an open menu has closed", async () => {
    reports = [report("a", "# Standup notes")];
    await renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Standup notes" }),
    );
    await screen.findByRole("button", { name: "Copy report Markdown" });

    await openMenu();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("button", { name: "Reports" })).toBeTruthy();

    await userEvent.click(screen.getByRole("article"));
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("heading", { name: "Reports" })).toBeTruthy();
  });

  it("copies, downloads, runs again, and opens the source day", async () => {
    const user = userEvent.setup();
    reports = [report("a", "# Standup notes")];
    runs = [run("made-a", { status: "completed", report_id: "a" })];
    client.downloadLlmReport.mockResolvedValue("/Users/me/a.md");
    client.retryLlmReport.mockImplementation(async () => {
      const next = run("again", { kind: "summary" });
      runs = [next, ...runs];
      return next;
    });
    const onOpenSourceDay = vi.fn();
    await renderPanel({ onOpenSourceDay });
    await user.click(
      await screen.findByRole("button", { name: "Standup notes" }),
    );

    await user.click(
      await screen.findByRole("button", { name: "Copy report Markdown" }),
    );
    expect(await navigator.clipboard.readText()).toBe("# Standup notes");
    expect(screen.getByText("Copied")).toBeTruthy();

    await openMenu();
    await user.click(
      screen.getByRole("menuitem", { name: "Download Markdown" }),
    );
    expect(client.downloadLlmReport).toHaveBeenCalledWith("a", "a.md");
    expect(await screen.findByText("/Users/me/a.md")).toBeTruthy();

    await openMenu();
    await user.click(
      screen.getByRole("menuitem", { name: "Open transcripts from yesterday" }),
    );
    expect(onOpenSourceDay).toHaveBeenCalledWith("2026-07-26");

    await openMenu();
    await user.click(screen.getByRole("menuitem", { name: "Run again" }));
    expect(client.retryLlmReport).toHaveBeenCalledWith("made-a");
    expect(
      await screen.findByRole("heading", { name: "Writing a summary" }),
    ).toBeTruthy();
  });

  it("leads from a report on a meeting to the meeting, not to its day", async () => {
    const user = userEvent.setup();
    reports = [
      report("a", "# Standup notes", {
        selected_count: 42,
        meeting: { id: "standup", title: "Weekly standup" },
      }),
    ];
    const onOpenMeeting = vi.fn();
    await renderPanel({ onOpenSourceDay: vi.fn(), onOpenMeeting });
    await user.click(
      await screen.findByRole("button", { name: "Standup notes" }),
    );
    expect(screen.getByText(/· Weekly standup ·/)).toBeTruthy();
    expect(screen.queryByText(/42 transcripts/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "More actions" }));
    expect(
      screen.queryByRole("menuitem", { name: /Open transcripts/ }),
    ).toBeNull();
    await user.click(screen.getByRole("menuitem", { name: "Open meeting" }));
    expect(onOpenMeeting).toHaveBeenCalledWith("standup");
  });

  it("says when a report cannot be saved", async () => {
    reports = [report("a", "# Standup notes")];
    client.downloadLlmReport.mockRejectedValue(new Error("disk is full"));
    await renderPanel();
    await screen.findByRole("button", { name: "Standup notes" });

    await openMenu(within(row("Standup notes")));
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Download Markdown" }),
    );

    expect(
      await screen.findByText("The report could not be saved"),
    ).toBeTruthy();
    expect(screen.getByText("disk is full")).toBeTruthy();
  });

  it("keeps how the report was made in Run details", async () => {
    reports = [
      report("a", "# Standup notes", {
        success_criteria_met: false,
        quality_feedback: "The owner is missing.",
      }),
    ];
    runs = [run("made-a", { status: "completed", report_id: "a" })];
    const { onOpenIntegrationSettings } = await renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Standup notes" }),
    );

    expect(
      await screen.findByText(/has not passed its quality check/),
    ).toBeTruthy();
    const toggle = await screen.findByRole("button", { name: "Run details" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(toggle);

    const fact = (label: string) =>
      screen.getByText(label).nextElementSibling?.textContent;
    expect(fact("Model")).toBe("z-ai/glm-5.2");
    expect(fact("Passes")).toBe("1 of 3");
    expect(fact("Transcripts")).toBe("4");
    expect(fact("Input tokens")).toBe("180");
    expect(fact("Output tokens")).toBe("60");
    expect(fact("Total tokens")).toBe("240");
    expect(fact("Provider cost")).toBe("0.001500 credits");
    expect(fact("API requests")).toBe("2");
    expect(fact("File")).toBe("a.md");
    expect(screen.getByText("Success criteria not met")).toBeTruthy();
    expect(screen.getByText("The owner is missing.")).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: "Report steps" })).getByText(
        "The dates need a source.",
      ),
    ).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Edit prompt" }));
    expect(onOpenIntegrationSettings).toHaveBeenCalled();
  });

  it("marks what a legacy report never recorded", async () => {
    reports = [
      report("a", "# Old notes", {
        legacy: true,
        model: null,
        iterations_used: null,
        max_iterations: null,
        success_criteria_met: null,
        completion_reason: null,
        quality_feedback: null,
        selected_count: null,
        date_range: null,
        usage: null,
      }),
    ];
    await renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Old notes" }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: /Run details/ }),
    );

    expect(screen.getByText(/Written before WakeNote recorded/)).toBeTruthy();
    expect(screen.getAllByText("Not recorded").length).toBeGreaterThan(3);
    await openMenu();
    expect(
      screen.getByRole("menuitem", { name: "Download Markdown" }),
    ).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Run again/ })).toBeNull();
  });

  it("offers to retry a report that cannot be opened", async () => {
    reports = [report("a", "# Standup notes")];
    await renderPanel();
    const open = await screen.findByRole("button", { name: "Standup notes" });
    client.loadLlmReportHistoryDetail.mockRejectedValueOnce(new Error("moved"));
    await userEvent.click(open);

    expect((await screen.findByRole("alert")).textContent).toContain("moved");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("button", { name: "Copy report Markdown" }),
    ).toBeTruthy();
  });

  it("returns to the list when the open report is hidden", async () => {
    reports = [report("a", "# Standup notes")];
    await renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Standup notes" }),
    );

    await openMenu();
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Hide from list" }),
    );

    expect(await screen.findByText("Every report is hidden")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
  });
});

describe("finding text", () => {
  const pressFind = () =>
    fireEvent.keyDown(document.body, { code: "KeyF", ...primaryModifierEventInit() });
  const openReport = async (content: string) => {
    reports = [report("a", `# Standup notes\n\n${content}`)];
    const view = await renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Standup notes" }),
    );
    await screen.findByRole("button", { name: "Copy report Markdown" });
    return view;
  };
  const field = () => screen.getByRole("textbox", { name: "Find in report" });
  const scrollTo = vi.fn();
  beforeEach(() => {
    scrollTo.mockReset();
    Element.prototype.scrollTo = scrollTo;
    // jsdom has no layout, so every match is far below the page.
    Range.prototype.getBoundingClientRect = () => ({ top: 2_000 }) as DOMRect;
  });

  it("goes to the search field of the list", async () => {
    reports = [report("a", "# Standup notes")];
    await renderPanel();
    expect(screen.getByText(shortcutHint("F"))).toBeTruthy();
    pressFind();
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
    await userEvent.keyboard("standup");
    expect(screen.queryByText(shortcutHint("F"))).toBeNull();
    // Escape belongs to the input method until its word is done.
    const search = screen.getByRole<HTMLInputElement>("searchbox");
    fireEvent.keyDown(search, { key: "Escape", isComposing: true });
    expect(search.value).toBe("standup");
    await userEvent.keyboard("{Escape}");
    expect(search.value).toBe("");
  });

  it("marks every match in a report without touching its text", async () => {
    const highlights = new Map<string, Set<Range>>();
    vi.stubGlobal("CSS", { highlights });
    vi.stubGlobal(
      "Highlight",
      class extends Set<Range> {
        constructor(...ranges: Range[]) {
          super(ranges);
        }
      },
    );
    const marked = (name: string) =>
      [...(highlights.get(name) ?? [])].map(String);
    const view = await openReport(
      "We **ship Fri**day.\n\n- Ship\n  Friday, maybe\n- We ship\n- Friday",
    );
    const before = screen.getByRole("article").innerHTML;

    pressFind();
    await userEvent.type(field(), "ship friday");
    await waitFor(() => expect(screen.getByText("1 of 2")).toBeTruthy());
    // Across bold text and a line break, but not from one item to the next.
    expect(marked("report-match")).toEqual(["ship Friday", "Ship\nFriday"]);
    expect(marked("report-match-current")).toEqual(["ship Friday"]);

    scrollTo.mockClear();
    await userEvent.keyboard("{Enter}");
    expect(marked("report-match-current")).toEqual(["Ship\nFriday"]);
    expect(scrollTo).toHaveBeenCalledOnce();
    fireEvent.keyDown(window, { code: "KeyG", ...primaryModifierEventInit(), shiftKey: true });
    expect(screen.getByText("1 of 2")).toBeTruthy();
    expect(screen.getByRole("article").innerHTML).toBe(before);

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("search")).toBeNull();
    expect(highlights.size).toBe(0);
    // The keyboard goes on from the match.
    expect(document.activeElement?.textContent).toBe("We ship Friday.");

    // The menu offers it too, and leaving takes the marks along.
    await openMenu();
    await userEvent.click(
      screen.getByRole("menuitem", { name: /^Find in report/ }),
    );
    expect(document.activeElement).toBe(field());
    await waitFor(() => expect(highlights.size).toBe(2));
    view.unmount();
    expect(highlights.size).toBe(0);
  });

  it("selects the match it moved to where text cannot be highlighted", async () => {
    await openReport("Ship on Friday. Ship again.");
    pressFind();
    await userEvent.type(field(), "ship");
    await waitFor(() => expect(screen.getByText("1 of 2")).toBeTruthy());
    // A selection in the text would end the typing.
    expect(String(getSelection())).toBe("");
    await userEvent.keyboard("{Enter}");
    expect(String(getSelection())).toBe("Ship");
    expect(getSelection()?.anchorOffset).toBe("Ship on Friday. ".length);
  });
});

describe("asked for the list", () => {
  it("closes the open report and keeps the list as it was", async () => {
    reports = [report("a", "# Standup notes"), report("b", "# Roadmap")];
    const { requestList } = await renderPanel();
    await screen.findByRole("button", { name: "Standup notes" });
    await userEvent.type(screen.getByRole("searchbox"), "standup");
    document.querySelector('[data-slot="page-body"]')!.scrollTop = 120;
    await userEvent.click(
      screen.getByRole("button", { name: "Standup notes" }),
    );
    expect(screen.getByRole("article")).toBeTruthy();

    requestList(1);
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe(
      "standup",
    );
    expect(document.querySelector('[data-slot="page-body"]')!.scrollTop).toBe(
      120,
    );
  });

  it("closes the form for a new report, unless it is starting one", async () => {
    const { requestList } = await renderPanel();
    const openForm = async () => {
      await userEvent.click(screen.getByRole("button", { name: "New report" }));
      return screen.findByRole("button", { name: "Write summary" });
    };
    await openForm();
    requestList(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    let fail: (cause: Error) => void = () => {};
    client.startLlmReport.mockReturnValue(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    await userEvent.click(await openForm());
    requestList(2);
    await act(async () => fail(new Error("no connection")));
    expect(screen.getByRole("dialog").textContent).toContain("no connection");
  });
});

describe("coming back to the page", () => {
  const body = () => document.querySelector('[data-slot="page-body"]')!;

  it("shows the list as it was", async () => {
    reports = [report("a", "# Standup notes"), report("b", "# Roadmap")];
    const first = await renderPanel({ listRequest: 1 });
    await screen.findByRole("button", { name: "Standup notes" });
    await userEvent.click(screen.getByRole("tab", { name: "Summaries" }));
    await userEvent.type(screen.getByRole("searchbox"), "standup");
    body().scrollTop = 120;
    first.unmount();

    await renderPanel({ listRequest: 3 });
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe(
      "standup",
    );
    expect(
      screen.getByRole("tab", { name: "Summaries", selected: true }),
    ).toBeTruthy();
    expect(body().scrollTop).toBe(120);
  });

  it("shows the open report at the same place, without the list first", async () => {
    reports = [report("a", "# Standup notes\n\nWe ship Friday.")];
    const first = await renderPanel({ listRequest: 1 });
    await screen.findByRole("button", { name: "Standup notes" });
    body().scrollTop = 40;
    await userEvent.click(
      screen.getByRole("button", { name: "Standup notes" }),
    );
    await screen.findByText("We ship Friday.");
    body().scrollTop = 700;
    first.unmount();

    const again = renderPanel({ listRequest: 3 });
    expect(screen.getByRole("article")).toBeTruthy();
    expect(await screen.findByText("We ship Friday.")).toBeTruthy();
    expect(body().scrollTop).toBe(700);

    (await again).requestList(4);
    expect(screen.queryByRole("article")).toBeNull();
    expect(body().scrollTop).toBe(40);
    expect(document.activeElement?.textContent).toBe("Standup notes");
  });

  it("shows how far a run got meanwhile", async () => {
    runs = [run("live")];
    const first = await renderPanel();
    await userEvent.click(
      screen.getByRole("button", { name: "Writing a detailed report" }),
    );
    first.unmount();

    runs = [run("live", { revision: 2, stage: "saving" })];
    await renderPanel();
    expect(screen.getByRole("article")).toBeTruthy();
    expect(await screen.findByText("Saving")).toBeTruthy();
    cleanup();

    reports = [report("done", "# Friday plan\n\nWe ship.")];
    runs = [
      run("live", { revision: 3, status: "completed", report_id: "done" }),
    ];
    await renderPanel();
    expect(await screen.findByText("We ship.")).toBeTruthy();
  });

  it("shows the list when the report is gone", async () => {
    reports = [report("a", "# Standup notes"), report("b", "# Roadmap")];
    const first = await renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Standup notes" }),
    );
    first.unmount();

    reports = reports.slice(1);
    await renderPanel();
    expect(await screen.findByRole("button", { name: "Roadmap" })).toBeTruthy();
  });

  it("lets a link win, and leads from its report to the list", async () => {
    reports = [report("a", "# Standup notes"), report("b", "# Roadmap\n\nQ4.")];
    runs = [run("made-b", { status: "completed", report_id: "b" })];
    const first = await renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Standup notes" }),
    );
    first.unmount();

    const panel = (
      key: string | undefined,
      props: Partial<Parameters<typeof ReportHistoryPanel>[0]>,
    ) => (
      <ReportHistoryPanel
        key={key}
        routes={{ summary: ready, detailed_report: ready }}
        maxIterations={3}
        onOpenIntegrationSettings={vi.fn()}
        {...props}
      />
    );
    const view = render(panel("link", { initialRunId: "made-b" }));
    expect(await screen.findByText("Q4.")).toBeTruthy();

    // The app drops the link when the page's own item is pressed.
    view.rerender(panel(undefined, { listRequest: 5 }));
    expect(screen.queryByRole("article")).toBeNull();
    expect(await screen.findByRole("button", { name: "Roadmap" })).toBeTruthy();
    view.unmount();

    await renderPanel({ initiallyComposing: true });
    expect(
      await screen.findByRole("button", { name: "Write summary" }),
    ).toBeTruthy();
    expect(screen.queryByRole("article", { hidden: true })).toBeNull();
  });
});

describe("opening with a link", () => {
  it("shows the report a run wrote, and its row after going back", async () => {
    reports = [report("a", "# Standup notes\n\nWe ship Friday.")];
    runs = [run("made-a", { status: "completed", report_id: "a" })];
    await renderPanel({ initialRunId: "made-a" });

    expect(await screen.findByText("We ship Friday.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Reports" }));
    expect(document.activeElement?.textContent).toBe("Standup notes");
  });

  it("follows a run that is still writing", async () => {
    runs = [run("live")];
    await renderPanel({ initialRunId: "live" });

    expect(
      await screen.findByRole("heading", { name: "Writing a detailed report" }),
    ).toBeTruthy();
  });

  it("shows the list when the run is unknown", async () => {
    reports = [report("a", "# Standup notes")];
    await renderPanel({ initialRunId: "gone" });

    expect(
      await screen.findByRole("button", { name: "Standup notes" }),
    ).toBeTruthy();
  });

  it("starts with the form for a new report", async () => {
    await renderPanel({ initiallyComposing: true });

    expect(
      await screen.findByRole("button", { name: "Write summary" }),
    ).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("writing a report", () => {
  it("follows a new run until it turns into the report", async () => {
    client.startLlmReport.mockImplementation(async () => {
      runs = [run("new", { kind: "summary", stage: "generating" })];
      return runs[0];
    });
    await renderPanel();
    await userEvent.click(screen.getByRole("button", { name: "New report" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Write summary" }),
    );

    expect(
      await screen.findByRole("heading", { name: "Writing a summary" }),
    ).toBeTruthy();
    expect(client.startLlmReport).toHaveBeenCalledWith({
      kind: "summary",
      transcripts: [{ text: "hello" }],
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("list", { name: "Report steps" })).toBeTruthy();

    reports = [report("done", "# Friday plan\n\nWe ship.")];
    publishRun(
      run("new", {
        kind: "summary",
        revision: 2,
        status: "completed",
        stage: "completed",
        report_id: "done",
      }),
    );

    expect(await screen.findByText("We ship.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Reports" }));
    expect(document.activeElement?.textContent).toBe("Friday plan");
  });

  it("reloads the days when the chosen ones have lost their transcripts", async () => {
    client.loadTranscriptsForDay.mockResolvedValue([]);
    await renderPanel();
    await userEvent.click(screen.getByRole("button", { name: "New report" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Write summary" }),
    );

    expect((await screen.findByRole("alert")).textContent).toContain(
      "no longer have any transcripts",
    );
    expect(client.loadTranscriptDays).toHaveBeenCalledTimes(2);
    expect(client.startLlmReport).not.toHaveBeenCalled();
  });

  it("explains a failed run and runs it again", async () => {
    runs = [
      run("failed", {
        status: "failed",
        stage: "failed",
        error: "OpenRouter request failed with HTTP 401",
      }),
    ];
    client.retryLlmReport.mockImplementation(async () => {
      runs = [run("again"), ...runs];
      return runs[0];
    });
    await renderPanel();
    await userEvent.click(
      screen.getByRole("button", { name: "Detailed report of today" }),
    );

    expect(
      screen.getByRole("heading", { name: "OpenRouter rejected the API key" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Open Integrations" }),
    ).toBeTruthy();
    expect(
      screen.getByText("OpenRouter request failed with HTTP 401"),
    ).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Run again" }));
    expect(client.retryLlmReport).toHaveBeenCalledWith("failed");
    expect(
      await screen.findByRole("heading", { name: "Writing a detailed report" }),
    ).toBeTruthy();
  });

  it("runs a report again while another is written", async () => {
    runs = [
      run("live"),
      run("stopped", {
        kind: "summary",
        status: "cancelled",
        stage: "cancelled",
        created_at: new Date(2026, 6, 27, 8).toISOString(),
      }),
    ];
    client.retryLlmReport.mockImplementation(async () => {
      runs = [waiting("again", { kind: "summary" }), ...runs];
      return runs[0];
    });
    await renderPanel();
    await userEvent.click(
      screen.getByRole("button", { name: "Summary of today" }),
    );
    expect(screen.getByText("You canceled this report")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Run again" }));

    expect(await screen.findByText("Waiting")).toBeTruthy();
    expect(
      screen.getByText(/starts when the report before it is done/),
    ).toBeTruthy();
    expect(screen.queryByTitle("Elapsed time")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(client.cancelLlmReport).toHaveBeenCalledWith("again");

    publishRun(run("again", { kind: "summary", revision: 2 }));
    expect(
      screen.getByRole("heading", { name: "Writing a summary" }),
    ).toBeTruthy();
    expect(screen.getByTitle("Elapsed time")).toBeTruthy();
  });

  it("lists waiting reports in the order they will be written", async () => {
    runs = [
      waiting("last", {
        created_at: new Date(2026, 6, 27, 11, 59).toISOString(),
        meeting: { id: "weekly", title: "Weekly design sync" },
      }),
      waiting("next", {
        created_at: new Date(2026, 6, 27, 11, 58).toISOString(),
      }),
      run("live"),
    ];
    await renderPanel();

    const rows = screen.getAllByRole("listitem");
    expect(rows.map((item) => item.dataset.key)).toEqual([
      "run:live",
      "run:next",
      "run:last",
    ]);
    expect(rows[1].textContent).toContain("Detailed report of today");
    expect(rows[1].textContent).toContain("Waiting · 2 transcripts");
    expect(rows[2].textContent).toContain(
      "Detailed report of Weekly design syncWaiting · today",
    );
    expect(within(rows[1]).queryByTitle("Elapsed time")).toBeNull();
    await userEvent.click(
      within(rows[1]).getByRole("button", { name: "Cancel" }),
    );
    expect(client.cancelLlmReport).toHaveBeenCalledWith("next");

    await userEvent.type(
      screen.getByRole("searchbox", { name: "Find reports" }),
      "waiting",
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("leads from the header to the report settings", async () => {
    const onOpenReportSettings = vi.fn();
    await renderPanel({ onOpenReportSettings });
    await userEvent.click(
      screen.getByRole("button", { name: "Report settings" }),
    );
    expect(onOpenReportSettings).toHaveBeenCalledOnce();
  });
});
