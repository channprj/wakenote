// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { showInFileManagerLabel } from "@/lib/primary-modifier";
import * as client from "@/lib/tauri-client";
import type { LlmReportRunSnapshot, RecentTranscript } from "@/lib/types";
import { TranscriptsPanel } from "./TranscriptsPanel";
import {
  DAY,
  deferred,
  installDomStubs,
  installRowLayout,
  pageBody,
  scrollPageTo,
  transcript,
} from "./transcripts/test-helpers";

const events = vi.hoisted(() => ({
  handlers: new Map<string, Set<(event: { payload: unknown }) => void>>(),
  hold: null as Promise<void> | null,
}));
const reportRuns = vi.hoisted(() => ({ runs: [] as LlmReportRunSnapshot[] }));
const visibility = vi.hoisted(() => ({
  state: { meetings: [], transcripts: [], report_runs: [], legacy_reports: [] },
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (
    name: string,
    handler: (event: { payload: unknown }) => void,
  ) => {
    const set = events.handlers.get(name) ?? new Set();
    events.handlers.set(name, set.add(handler));
    await events.hold;
    return () => set.delete(handler);
  },
}));
vi.mock("@/hooks/use-list-visibility", () => ({
  useListVisibility: () => ({
    state: visibility.state,
    loading: false,
    mutating: false,
    error: null,
    announcement: "",
    reload: vi.fn(),
    setTargetsHidden: vi.fn().mockResolvedValue(true),
  }),
}));
vi.mock("@/hooks/use-llm-report-runs", () => ({
  useLlmReportRuns: () => ({ activeRun: null, runs: reportRuns.runs }),
}));
vi.mock("@/lib/tauri-client", async (original) => ({
  ...(await original<typeof client>()),
  loadTranscriptDays: vi.fn(),
  loadTranscriptsForDay: vi.fn(),
  exportTranscriptDay: vi.fn(),
  mergeTranscriptAudio: vi.fn(),
  regenerateTranscript: vi.fn(),
  startLlmReport: vi.fn(),
  trashTranscripts: vi.fn(),
  openTranscriptFolder: vi.fn().mockResolvedValue(undefined),
}));

installDomStubs();
const api = vi.mocked(client);
const at = (minute: string, overrides: Partial<RecentTranscript> = {}) =>
  transcript({
    text: `entry ${minute}`,
    recorded_at: `${DAY}T09:${minute}:00+09:00`,
    ...overrides,
  });
const entries = [at("01"), at("02"), at("03")];

beforeEach(() => {
  vi.setSystemTime(new Date(`${DAY}T12:00:00+09:00`));
  Object.assign(window, { __TAURI_INTERNALS__: {} });
  events.handlers.clear();
  events.hold = null;
  reportRuns.runs = [];
  api.loadTranscriptDays.mockResolvedValue([{ day: DAY, count: 3 }]);
  api.loadTranscriptsForDay.mockResolvedValue(entries);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
});

const listening = () =>
  waitFor(() => expect(events.handlers.get("dictation-state")?.size).toBe(1));
const emit = (name: string, payload: unknown) =>
  act(async () => {
    for (const handler of events.handlers.get(name) ?? []) handler({ payload });
  });

async function openPanel(
  props: Partial<ComponentProps<typeof TranscriptsPanel>> = {},
) {
  const user = userEvent.setup();
  const view = render(<TranscriptsPanel {...props} />);
  await waitFor(() => expect(api.loadTranscriptsForDay).toHaveBeenCalled());
  await act(async () => {});
  return { user, view };
}
const chooseFromDayMenu = async (
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) => {
  await user.click(screen.getByRole("button", { name: "More day actions" }));
  await user.click(screen.getByRole("menuitem", { name }));
};

describe("live updates", () => {
  it("adds a finished transcript and the text of an ended dictation", async () => {
    await openPanel();
    await listening();
    expect(screen.getByText("entry 03")).toBeTruthy();
    api.loadTranscriptsForDay.mockResolvedValue([...entries, at("04")]);
    await emit("live-transcript-final", {
      recorded_at: `${DAY}T09:04:00+09:00`,
      audio_path: null,
    });
    expect(screen.getByText("entry 04")).toBeTruthy();
    expect(api.loadTranscriptDays).toHaveBeenCalledTimes(1);

    api.loadTranscriptsForDay.mockResolvedValue([...entries, at("05")]);
    await emit("dictation-state", { state: "listening" });
    expect(screen.queryByText("entry 05")).toBeNull();
    await emit("dictation-state", { state: "idle" });
    expect(screen.getByText("entry 05")).toBeTruthy();
  });

  it("releases every listener, also one that is ready after closing", async () => {
    const count = () =>
      [...events.handlers.values()].reduce((sum, set) => sum + set.size, 0);
    const view = render(<TranscriptsPanel />);
    await listening();
    expect(count()).toBe(3);
    view.unmount();
    expect(count()).toBe(0);

    const ready = deferred<void>();
    events.hold = ready.promise;
    const late = render(<TranscriptsPanel />);
    await waitFor(() => expect(count()).toBe(1));
    late.unmount();
    await act(async () => ready.resolve());
    expect(count()).toBe(0);
  });
});

describe("progress and results", () => {
  it("shows an export while it runs, where it went, and why it failed", async () => {
    const { user } = await openPanel();
    const save =
      deferred<Awaited<ReturnType<typeof client.exportTranscriptDay>>>();
    api.exportTranscriptDay.mockReturnValueOnce(save.promise);
    await chooseFromDayMenu(user, "Export day…");
    expect(screen.getByText(`Exporting ${DAY}`)).toBeTruthy();
    await act(async () =>
      save.resolve({
        destination_path: "/tmp/day.txt",
        day_count: 1,
        transcript_count: 3,
      }),
    );
    await user.click(screen.getByRole("button", { name: showInFileManagerLabel() }));
    expect(api.openTranscriptFolder).toHaveBeenCalledWith("/tmp/day.txt");

    api.exportTranscriptDay.mockRejectedValueOnce(new Error("Disk is full"));
    await chooseFromDayMenu(user, "Export day…");
    expect(await screen.findByText("Disk is full")).toBeTruthy();
    await user.click(
      screen.getByRole("button", {
        name: "Dismiss: Could not export the transcripts",
      }),
    );
    expect(screen.queryByText("Disk is full")).toBeNull();
  });

  it("follows a merge through its stages", async () => {
    const { user } = await openPanel();
    const merged =
      deferred<Awaited<ReturnType<typeof client.mergeTranscriptAudio>>>();
    let report!: Parameters<typeof client.mergeTranscriptAudio>[1];
    api.mergeTranscriptAudio.mockImplementationOnce((_entries, onProgress) => {
      report = onProgress;
      return merged.promise;
    });
    await chooseFromDayMenu(user, "Merge audio of 3 recordings");
    await act(async () =>
      report?.({
        operation_id: "merge-1",
        stage: "converting",
        completed_inputs: 1,
        total_inputs: 3,
        percent: 40,
        current_input_label: "09:02",
        destination_path: null,
      }),
    );
    expect(
      screen.getByText("40% · Converting · 1 of 3 files · 09:02"),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("progressbar", { name: "Merging audio progress" })
        .getAttribute("aria-valuenow"),
    ).toBe("40");
    await act(async () => merged.reject(new Error("Encoder stopped")));
    expect(screen.getByText("Could not merge the audio")).toBeTruthy();
    expect(screen.getByText("Encoder stopped")).toBeTruthy();
  });

  it("removes what was moved to the Trash and names what was not", async () => {
    const onTrashed = vi.fn();
    const { user } = await openPanel({ onTrashed });
    const remaining = entries.slice(0, 1);
    // The new counts take a while, and the page must not wait for them.
    api.loadTranscriptDays.mockReturnValue(new Promise(() => {}));
    api.trashTranscripts.mockImplementationOnce(async () => {
      api.loadTranscriptsForDay.mockResolvedValue(remaining);
      return {
        removed_transcript_paths: entries
          .slice(1)
          .map((entry) => entry.transcript_path),
        failures: [
          {
            transcript_path: remaining[0].transcript_path,
            error: "File is locked",
          },
        ],
      } as Awaited<ReturnType<typeof client.trashTranscripts>>;
    });
    await chooseFromDayMenu(user, "Select all");
    await user.click(
      screen.getByRole("button", {
        name: "Move selected transcripts to Trash",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Move to Trash" }));
    expect(
      await screen.findByText("1 transcript could not be moved to Trash"),
    ).toBeTruthy();
    expect(screen.getByText("File is locked")).toBeTruthy();
    expect(screen.queryByText("entry 03")).toBeNull();
    expect(screen.getByText("entry 01")).toBeTruthy();
    expect(screen.getByText("1 selected")).toBeTruthy();
    expect(screen.queryByText(/from iCloud/)).toBeNull();
    expect(onTrashed).toHaveBeenCalledWith([entries[2], entries[1]]);
  });

  it("transcribes the rest again after one fails and counts down as text returns", async () => {
    const { user } = await openPanel({
      models: [{ id: "small", display_name: "Whisper Small", status: "ready" }],
    });
    await listening();
    api.regenerateTranscript.mockImplementation(async (path) => {
      if (path === entries[2].audio_path) throw new Error("File is missing");
      return undefined as never;
    });
    await chooseFromDayMenu(user, "Select all");
    fireEvent.contextMenu(screen.getByText("entry 02"));
    await user.click(
      screen.getByRole("menuitem", { name: "Transcribe again with" }),
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Whisper Small" }),
    );
    expect(
      await screen.findByText(/^1 of 3 done · Whisper Small/),
    ).toBeTruthy();
    expect(api.regenerateTranscript).toHaveBeenCalledTimes(3);
    await emit("live-transcript-final", {
      recorded_at: entries[0].recorded_at,
      audio_path: entries[0].audio_path,
    });
    expect(screen.getByText(/^2 of 3 done/)).toBeTruthy();
    await emit("live-transcript-failed", {
      audio_path: entries[1].audio_path,
      error: "Model stopped",
    });
    expect(
      screen.getByText("2 recordings could not be transcribed again"),
    ).toBeTruthy();
    expect(screen.getByText("File is missing")).toBeTruthy();
  });

  it("says why a report did not start", async () => {
    const { user } = await openPanel({
      reportBlockers: { summary: null, detailed_report: null },
    });
    api.startLlmReport.mockRejectedValueOnce(new Error("Server is offline"));
    await chooseFromDayMenu(user, "Summarize");
    expect(api.startLlmReport).toHaveBeenCalledWith({
      kind: "summary",
      transcripts: [...entries].reverse(),
    });
    expect(await screen.findByText("Server is offline")).toBeTruthy();
  });

  it.each([
    ["summary", "completed", "Open summary"],
    ["detailed_report", "completed", "Open report"],
    ["summary", "running", "Open summary"],
    ["summary", "failed", "Open summary"],
  ] as const)("leads from a %s that %s to %s", async (kind, status, label) => {
    const onOpenReports = vi.fn();
    const run = {
      run_id: "run-1",
      kind,
      status,
      error: null,
      message: "",
    } as LlmReportRunSnapshot;
    reportRuns.runs = [run];
    api.startLlmReport.mockResolvedValueOnce(run);
    const { user } = await openPanel({
      onOpenReports,
      reportBlockers: { summary: null, detailed_report: null },
    });
    await chooseFromDayMenu(user, "Summarize");
    await user.click(await screen.findByRole("button", { name: label }));
    expect(onOpenReports.mock.calls).toEqual([["run-1"]]);
  });

  it("says why translation cannot run and opens its settings", async () => {
    const onOpenSettings = vi.fn();
    const { user } = await openPanel({
      onOpenSettings,
      translation: {
        enabled: true,
        language: "ko",
        model: "",
        configured: false,
        blockedReason: "Choose a model",
      },
    });
    expect(screen.getByText("Choose a model.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open settings" }));
    expect(onOpenSettings).toHaveBeenCalledWith("integrations");
  });
});

it("comes back to the day it was left on, unless a link names another", async () => {
  const previous = "2026-05-09";
  api.loadTranscriptDays.mockResolvedValue([
    { day: DAY, count: 3 },
    { day: previous, count: 3 },
  ]);
  const { user, view } = await openPanel();
  await user.click(screen.getByRole("button", { name: "Previous week" }));
  await user.click(
    screen.getByRole("button", { name: `Go to ${previous} transcripts` }),
  );
  expect(screen.getByRole("heading", { name: "Yesterday" })).toBeTruthy();
  view.unmount();
  const again = await openPanel();
  expect(screen.getByRole("heading", { name: "Yesterday" })).toBeTruthy();
  again.view.unmount();

  await openPanel({ initialSourceFilter: "dictation", initialActiveDay: DAY });
  expect(screen.getByRole("heading", { name: "Today" })).toBeTruthy();
  expect(screen.getByText("No dictations on this day")).toBeTruthy();
});

describe("coming back", () => {
  const line = (index: number) =>
    transcript({
      text: `Line ${index}`,
      recorded_at: new Date(
        Date.parse(`${DAY}T01:00:00+09:00`) + index * 1000,
      ).toISOString(),
    });
  const today = (count: number) =>
    api.loadTranscriptsForDay.mockResolvedValue(
      Array.from({ length: count }, (_, index) => line(index + 1)),
    );
  const top = (text: string) =>
    screen.getByText(text).closest("li")!.getBoundingClientRect().top;
  // Whatever an earlier test left behind, this link opens today at its top.
  const openToday = async () => {
    (await openPanel({ initialActiveDay: DAY })).view.unmount();
  };

  it("shows the row that was being read, although others came first", async () => {
    installRowLayout();
    today(120);
    await openToday();
    const first = await openPanel();
    await screen.findByText("Line 80");
    scrollPageTo(1600);
    const reading = top("Line 80");
    first.view.unmount();

    today(130);
    const second = await openPanel();
    await screen.findByText("Line 80");
    expect(top("Line 80")).toBe(reading);

    await second.user.click(
      screen.getByRole("button", { name: "Next Transcript page" }),
    );
    expect(pageBody().scrollTop).toBe(0);
    scrollPageTo(400);
    const below = top("Line 55");
    second.view.unmount();

    // Left again before the day was read.
    api.loadTranscriptsForDay.mockReturnValue(new Promise(() => {}));
    (await openPanel()).view.unmount();

    today(131);
    await openPanel();
    await screen.findByText("Line 55");
    expect(top("Line 55")).toBe(below);
  }, 20_000);

  it("starts with the newest one when hundreds came in the meantime", async () => {
    installRowLayout();
    today(60);
    await openToday();
    const { view } = await openPanel();
    await screen.findByText("Line 50");
    scrollPageTo(400);
    view.unmount();

    today(460);
    await openPanel();
    await screen.findByText("Line 460");
    expect(pageBody().scrollTop).toBe(0);
    expect(screen.queryByText("Line 50")).toBeNull();
  }, 20_000);

  it("starts at the top after a link, or when it was left there", async () => {
    installRowLayout();
    today(60);
    await openToday();
    const first = await openPanel();
    await screen.findByText("Line 60");
    first.view.unmount();
    today(61);
    const second = await openPanel();
    expect(await screen.findByText("Line 61")).toBeTruthy();
    expect(pageBody().scrollTop).toBe(0);
    scrollPageTo(800);
    second.view.unmount();

    await openPanel({ initialActiveDay: DAY, initialSourceFilter: "all" });
    await screen.findByText("Line 61");
    expect(pageBody().scrollTop).toBe(0);
  });
});
