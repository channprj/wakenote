// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import * as client from "@/lib/tauri-client";
import type { RecentTranscript } from "@/lib/types";
import { OtherDays } from "./OtherDays";
import { installDomStubs, transcript } from "./test-helpers";

const { reportError } = vi.hoisted(() => ({ reportError: vi.fn() }));
vi.mock("@/hooks/use-app-snapshot", () => ({ reportError }));
vi.mock("@/lib/tauri-client", async (original) => ({
  ...(await original<typeof client>()),
  searchTranscripts: vi.fn(),
}));
const searchTranscripts = vi.mocked(client.searchTranscripts);

/** Counts per day of the days that have a match. */
const answer = (days: Record<string, number>, in_icloud = 0) => ({
  transcripts: [],
  total: Object.values(days).reduce((sum, count) => sum + count, 0),
  days: Object.entries(days).map(([day, count]) => ({ day, count })),
  in_icloud,
});

function row({
  query,
  foundHere = true,
  read = {},
  reloadingDay,
}: {
  query: string;
  foundHere?: boolean;
  read?: Record<string, RecentTranscript[]>;
  reloadingDay?: string | null;
}) {
  return (
    <OtherDays
      query={query}
      day="2026-05-10"
      todayDay="2026-05-10"
      foundHere={foundHere}
      visibleByDay={new Map(Object.entries(read))}
      reloadingDay={reloadingDay}
      onOpenDay={vi.fn()}
    />
  );
}
const status = () => screen.getByRole("status").textContent;
const buttons = () =>
  screen.queryAllByRole("button").map((button) => button.textContent);
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeAll(installDomStubs);
beforeEach(() => {
  vi.useFakeTimers();
  searchTranscripts.mockReset();
  reportError.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("OtherDays", () => {
  it("shows the count of every day, and only then that there is no other", async () => {
    searchTranscripts.mockResolvedValueOnce(
      answer({ "2026-05-10": 250, "2026-05-09": 220, "2026-05-01": 5 }),
    );
    const { rerender } = render(row({ query: "roadmap" }));
    expect(status()).toBe("Looking through the other days…");
    await wait(200);
    expect(status()).toBe("Also on");
    expect(buttons()).toEqual(["Yesterday 220", "May 1 5"]);

    searchTranscripts.mockResolvedValueOnce(answer({ "2026-05-10": 1 }));
    rerender(row({ query: "roadmaps" }));
    await wait(200);
    expect(status()).toBe("Only on this day");
    expect(buttons()).toEqual([]);
  });

  it("keeps the days while a Korean syllable is built", async () => {
    searchTranscripts.mockImplementation(async (words) =>
      answer("회의록".startsWith(words) ? { "2026-05-09": 3 } : {}),
    );
    const { rerender } = render(row({ query: "회의" }));
    await wait(200);
    for (const [query, foundHere] of [
      ["회읠", false],
      ["회의로", false],
      ["회의록", true],
    ] as const) {
      rerender(row({ query, foundHere }));
      await wait(220);
      expect(status()).toBe("Also on");
      expect(buttons()).toEqual(["Yesterday 3"]);
    }

    rerender(row({ query: "회의롣", foundHere: false }));
    await wait(700);
    expect(status()).toBe("Not on any other day");
    expect(buttons()).toEqual([]);
  });

  it("does not show the days of one word as those of another", async () => {
    searchTranscripts.mockResolvedValueOnce(answer({ "2026-05-09": 30 }));
    const { rerender } = render(row({ query: "배포" }));
    await wait(200);
    searchTranscripts.mockResolvedValueOnce(answer({ "2026-05-01": 5 }));
    rerender(row({ query: "roadmap" }));
    expect(status()).toBe("Looking through the other days…");
    expect(buttons()).toEqual([]);
    await wait(200);
    expect(buttons()).toEqual(["May 1 5"]);
  });

  it("counts again once a day has come back from iCloud", async () => {
    searchTranscripts.mockResolvedValueOnce(answer({ "2026-05-09": 4 }, 40));
    const { rerender } = render(row({ query: "배포" }));
    await wait(200);
    screen.getByText("40 in iCloud were not searched");
    searchTranscripts.mockResolvedValue(answer({ "2026-05-09": 44 }));
    rerender(row({ query: "배포", reloadingDay: "2026-05-09" }));
    expect(buttons()).toEqual(["Yesterday 4"]);
    rerender(row({ query: "배포", reloadingDay: null }));
    await wait(200);
    expect(screen.queryByText(/in iCloud/)).toBeNull();
    expect(buttons()).toEqual(["Yesterday 44"]);
  });

  it("follows what was hidden, shown, or removed without another search", async () => {
    searchTranscripts.mockResolvedValue(
      answer({ "2026-05-09": 1, "2026-05-01": 2 }),
    );
    const said = transcript({ text: "roadmap, roadmap" });
    const { rerender } = render(row({ query: "roadmap" }));
    await wait(200);
    rerender(row({ query: "roadmap", read: { "2026-05-09": [] } }));
    expect(buttons()).toEqual(["May 1 2"]);
    rerender(
      row({
        query: "roadmap",
        read: { "2026-05-09": [], "2026-05-08": [said] },
      }),
    );
    expect(buttons()).toEqual(["May 8 2", "May 1 2"]);
    await wait(1000);
    expect(searchTranscripts).toHaveBeenCalledOnce();
  });

  it("does not claim that there is no other day when it cannot know", async () => {
    searchTranscripts.mockResolvedValueOnce(answer({}, 120));
    const { rerender } = render(row({ query: "roadmap" }));
    await wait(200);
    expect(status()).toBe("Not on any other day on this Mac");
    expect(screen.getByText("120 in iCloud were not searched")).toBeTruthy();

    searchTranscripts.mockRejectedValueOnce(new Error("no folder"));
    rerender(row({ query: "roadmaps" }));
    await wait(200);
    expect(status()).toBe("Could not search the other days");
    expect(reportError).toHaveBeenCalledOnce();
  });
});
