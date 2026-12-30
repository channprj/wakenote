// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CostSummary, CostTotals } from "@/lib/transcription-costs";
import { TranscriptionCostDashboardView } from "./TranscriptionCostDashboard";

afterEach(cleanup);

describe("TranscriptionCostDashboardView", () => {
  it("opens the dedicated usage page from View usage", () => {
    const onDetails = vi.fn();
    render(
      <TranscriptionCostDashboardView
        summary={null}
        error={null}
        onRefresh={vi.fn()}
        onDetails={onDetails}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "View usage" }));
    expect(onDetails).toHaveBeenCalledOnce();
  });

  it("offers to refresh only after an error", () => {
    const onRefresh = vi.fn();
    const view = (error: string | null) => (
      <TranscriptionCostDashboardView
        summary={null}
        error={error}
        onRefresh={onRefresh}
      />
    );
    const { rerender } = render(view(null));
    expect(screen.getAllByText("Loading…")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull();
    rerender(view("Could not load the usage."));
    expect(screen.getByRole("alert").textContent).toBe(
      "Could not load the usage.",
    );
    expect(screen.queryByText("Loading…")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  const total = (changes: Partial<CostTotals> = {}): CostTotals => ({
    cost: 0,
    duration: 0,
    requests: 0,
    unpriced: 0,
    pricedEntries: 1,
    referenceRequests: 0,
    referenceCost: 0,
    ...changes,
  });
  const show = (periods: Partial<CostSummary>) =>
    render(
      <TranscriptionCostDashboardView
        error={null}
        onRefresh={vi.fn()}
        summary={{
          today: total(),
          week: total(),
          month: total(),
          entry_count: 42,
          ...periods,
        }}
      />,
    );

  it("shows each period and what has no price", () => {
    show({
      today: total({ requests: 2, unpriced: 2, pricedEntries: 0 }),
      week: total({ cost: 0.09, requests: 8 }),
      month: total({ cost: 1.2345, requests: 42, unpriced: 3 }),
    });
    const period = (name: string) => screen.getByRole("region", { name });
    expect(period("Today").textContent).toContain("Not priced");
    expect(period("This week").textContent).toContain("$0.0900");
    expect(period("This month").textContent).toContain("$1.23");
    expect(period("This month").textContent).toContain("3 without a price");
    expect(screen.queryByText(/estimated from audio length/)).toBeNull();
  });

  it("says once what is estimated, for the widest period", () => {
    const some = total({ referenceRequests: 4, referenceCost: 0.048 });
    const more = total({ referenceRequests: 130, referenceCost: 3.51 });
    show({ today: some, week: some, month: more });
    expect(
      screen.getByText(
        "This month includes $3.51 for 130 Soniox requests, estimated from audio length.",
      ),
    ).toBeTruthy();
    cleanup();

    // In the first days of a month, the week reaches further back.
    show({ today: some, week: more, month: some });
    expect(
      screen.getByText(/^This week includes \$3\.51 for 130 Soniox requests/),
    ).toBeTruthy();
  });
});
