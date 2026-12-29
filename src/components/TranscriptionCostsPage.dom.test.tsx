// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { TranscriptionCostsView } from "./TranscriptionCostsPage";
import {
  aggregateCosts,
  defaultCostFilters,
  defaultCostQuery,
  shiftCostDate,
} from "@/lib/transcription-costs";
import type { TranscriptionCostDetails } from "@/lib/types";
import { installSettingsDom } from "@/test-fixtures/settings-harness";

installSettingsDom();

function details(): TranscriptionCostDetails {
  const end = defaultCostFilters().end;
  return {
    currency: "USD",
    generated_at: new Date().toISOString(),
    entry_limit: 10_000,
    entries: [
      {
        source_id: "meeting:known",
        recorded_at: `${end}T12:00:00`,
        provider: "OpenAI",
        model_id: "openai-test",
        estimated_cost_usd: 0.06,
        audio_duration_ms: 600_000,
        request_count: 3,
        unpriced_request_count: 0,
      },
      {
        source_id: "dictation:unknown",
        recorded_at: `${shiftCostDate(end, -6)}T12:00:00`,
        provider: "Soniox",
        model_id: "soniox-test",
        estimated_cost_usd: null,
        audio_duration_ms: 300_000,
        request_count: 2,
        unpriced_request_count: 2,
      },
    ],
  };
}
const MODELS = [
  { id: "openai-test", display_name: "OpenAI · Test" },
  { id: "soniox-test", display_name: "Soniox · Test" },
];
function view(data: TranscriptionCostDetails | null = details(), extra = {}) {
  const onBack = vi.fn();
  const onRefresh = vi.fn();
  const Page = () => {
    const [query, setQuery] = useState(defaultCostQuery);
    return (
      <TranscriptionCostsView
        details={data}
        models={MODELS}
        loading={false}
        error={null}
        query={query}
        onQueryChange={setQuery}
        onBack={onBack}
        onRefresh={onRefresh}
        {...extra}
      />
    );
  };
  render(<Page />);
  return { onBack, onRefresh, user: userEvent.setup() };
}
const totals = () =>
  within(screen.getByRole("region", { name: "Totals for the period" }));
const choose = async (
  user: ReturnType<typeof userEvent.setup>,
  select: string,
  option: string,
) => {
  await user.click(screen.getByRole("combobox", { name: select }));
  await user.click(screen.getByRole("option", { name: option }));
};

describe("cloud usage page", () => {
  it("discloses incomplete history when a capped ledger overlaps the period", () => {
    view({ ...details(), entry_limit: 2 });
    expect(
      totals().getByText(/This Mac keeps the latest 2 records/),
    ).toBeTruthy();
  });

  it("includes and excludes Soniox reference estimates with clear attribution", async () => {
    const data = details();
    data.entries[1].model_id = "soniox-realtime-v5";
    const { user } = view(data);
    expect(totals().getByText("$0.0700")).toBeTruthy();
    expect(
      totals().getByText(/Includes \$0\.0100 for 2 Soniox requests/),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Estimate options" }));
    const options = screen.getByRole("dialog").textContent;
    expect(options).toContain("$0.10 per hour for recordings");
    expect(options).toContain("$0.12 for live audio");
    await user.click(
      screen.getByRole("switch", {
        name: "Include Soniox reference estimates",
      }),
    );
    await user.keyboard("{Escape}");
    expect(totals().getByText("$0.0600")).toBeTruthy();
    expect(totals().queryByText(/Soniox/)).toBeNull();
    expect(totals().getByText("60%")).toBeTruthy();
    expect(totals().getByText(/2 requests came without a price/)).toBeTruthy();
  });

  it("shows totals, one chart, and models by name", () => {
    view();
    expect(totals().getByText("$0.0600")).toBeTruthy();
    expect(totals().getByText("15 min")).toBeTruthy();
    expect(totals().getByText("5")).toBeTruthy();
    expect(
      screen.getByRole("group", { name: /^Estimated cost by provider chart/ }),
    ).toBeTruthy();
    const table = within(screen.getByRole("table", { name: "Usage by model" }));
    const cells = table
      .getAllByRole("row")
      .slice(1)
      .map((row) =>
        [...row.querySelectorAll("td")].slice(1).map((td) => td.textContent),
      );
    expect(cells).toEqual([
      ["3", "10 min", "$0.3600", "$0.0600"],
      ["2", "5 min", "—", "Not priced"],
    ]);
    expect(table.getByText("OpenAI · Test")).toBeTruthy();
    expect(table.queryByText("openai-test")).toBeNull();
  });

  it("changes the grouping without changing totals", async () => {
    const data = details();
    const { user } = view(data);
    for (const [label, title, granularity] of [
      ["Week", "Weekly values", "week"],
      ["Month", "Monthly values", "month"],
      ["Day", "Daily values", "day"],
    ] as const) {
      await user.click(screen.getByRole("radio", { name: label }));
      const { length } = aggregateCosts(data.entries, {
        ...defaultCostFilters(),
        granularity,
      }).buckets;
      expect(
        screen.getByRole("button", { name: new RegExp(title) }).textContent,
      ).toContain(`${length} period`);
      expect(totals().getByText("$0.0600")).toBeTruthy();
    }
  });

  it("switches the chart to the running total and to audio", async () => {
    const { user } = view();
    await user.click(screen.getByRole("radio", { name: "Running total" }));
    expect(
      screen.getByRole("group", { name: /^Running total chart/ }),
    ).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "Audio" }));
    expect(
      screen.getByRole("group", { name: /^Audio transcribed chart/ }),
    ).toBeTruthy();
  });

  it("filters by provider and by one model", async () => {
    const { user } = view();
    await choose(user, "Model", "All of Soniox");
    expect(totals().getByText("Not priced")).toBeTruthy();
    const table = () =>
      within(screen.getByRole("table", { name: "Usage by model" }));
    expect(table().queryByText("OpenAI · Test")).toBeNull();
    expect(screen.getByText("No prices in this period")).toBeTruthy();
    await choose(user, "Model", "OpenAI · Test");
    expect(table().getByText("OpenAI · Test")).toBeTruthy();
    expect(table().queryByText("Soniox · Test")).toBeNull();
  });

  it("pages through exact values and starts over after a period change", async () => {
    const { user } = view();
    await user.click(screen.getByRole("button", { name: /Daily values/ }));
    expect(screen.getByRole("status").textContent).toBe("Page 1 of 3");
    await user.click(screen.getByRole("button", { name: "Older periods" }));
    expect(screen.getByRole("status").textContent).toBe("Page 2 of 3");
    await choose(user, "Period", "Last 7 days");
    await user.click(screen.getByRole("button", { name: /Daily values/ }));
    expect(
      within(screen.getByRole("table", { name: "Daily values" })).getAllByRole(
        "row",
      ),
    ).toHaveLength(8);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("validates custom dates without showing misleading totals", async () => {
    const { user } = view();
    await choose(user, "Period", "Custom dates");
    const start = screen.getByLabelText("Start date");
    fireEvent.change(start, {
      target: { value: shiftCostDate(defaultCostFilters().end, 1) },
    });
    expect(screen.getByRole("alert").textContent).toMatch(/Start date must/);
    expect(start.getAttribute("aria-invalid")).toBe("true");
    expect(
      screen.queryByRole("region", { name: "Totals for the period" }),
    ).toBeNull();
    fireEvent.change(start, { target: { value: "" } });
    expect(screen.getByRole("alert").textContent).toMatch(/valid start/);
  });

  it("explains an empty period, refreshes, and goes back", async () => {
    const { onBack, onRefresh, user } = view({ ...details(), entries: [] });
    expect(screen.getByText("No cloud usage in this period")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Transcription" }));
    await user.click(screen.getByRole("button", { name: "Refresh usage" }));
    expect(onBack).toHaveBeenCalledOnce();
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  it("shows loading, then keeps old data beside a refresh error", async () => {
    view(null, { loading: true });
    expect(screen.getByText("Loading usage…")).toBeTruthy();
    cleanup();
    const failed = view(null, { error: "Could not load." });
    await failed.user.click(screen.getByRole("button", { name: "Try again" }));
    expect(failed.onRefresh).toHaveBeenCalledOnce();
    cleanup();
    view(details(), { error: "Could not load." });
    expect(screen.getByRole("alert").textContent).toContain(
      "These are the last loaded records.",
    );
    expect(totals().getByText("$0.0600")).toBeTruthy();
  });
});
