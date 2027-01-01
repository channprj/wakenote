// @vitest-environment jsdom
/// <reference types="vitest/jsdom" />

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
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";
import type { SettingsSection } from "@/lib/navigation";
import { showInFileManagerLabel } from "@/lib/primary-modifier";
import type {
  ModelDescriptor,
  QueueJob,
  QueueJobStatus,
  QueueSnapshot,
  RecentTranscript,
} from "@/lib/types";
import { forgetActivityPlace, QueuePanel } from "./QueuePanel";
import { SETTINGS_SEARCH } from "./settings/search";
import {
  installFocusVisible,
  installRowLayout,
  pageBody,
  scrollPageTo,
} from "./transcripts/test-helpers";

const api = vi.hoisted(() => ({ day: vi.fn() }));
vi.mock("@/lib/tauri-client", async (original) => ({
  ...(await original<typeof import("@/lib/tauri-client")>()),
  loadTranscriptsForDay: api.day,
}));

const NOW = new Date(2026, 7, 4, 12).getTime();

beforeEach(() => {
  // Node's native storage can shadow jsdom's browser storage in Vitest.
  vi.stubGlobal("localStorage", jsdom.window.localStorage);
  window.localStorage.clear();
  api.day.mockReset().mockResolvedValue([]);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
});
afterEach(() => {
  cleanup();
  forgetActivityPlace();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

for (const [name, value] of Object.entries({
  hasPointerCapture: (): boolean => false,
  setPointerCapture: () => {},
  releasePointerCapture: () => {},
  scrollIntoView: () => {},
})) {
  Object.defineProperty(HTMLElement.prototype, name, {
    configurable: true,
    value,
  });
}

function job(
  id: number,
  status: QueueJobStatus = "completed",
  patch: Partial<QueueJob> = {},
): QueueJob {
  return {
    id,
    audio_path: `/recordings/20260804/${String(id).padStart(6, "0")}.wav`,
    model_id: "alpha",
    status,
    ...patch,
  };
}

function model(id: string, contexts = ["file"]): ModelDescriptor {
  return {
    id,
    display_name: id[0].toUpperCase() + id.slice(1),
    engine: "test",
    provider_runtime: "test",
    size_mb: 1,
    languages: ["en"],
    speed_score: 1,
    accuracy_score: 1,
    offline: true,
    status: "ready",
    capabilities: {
      file_transcription: contexts.includes("file"),
      realtime: contexts.includes("realtime"),
      streaming: "unsupported",
      diarization: false,
      cost_reporting: "none",
      maximum_request_bytes: null,
      selectable_contexts:
        contexts as ModelDescriptor["capabilities"]["selectable_contexts"],
    },
  };
}

const models = [
  model("alpha"),
  model("beta"),
  model("talker", ["realtime"]),
  { ...model("missing"), status: "missing" as const },
];

const snapshot = (jobs: QueueJob[]): QueueSnapshot => ({
  jobs,
  pending_count: jobs.filter((item) => item.status === "pending").length,
  running_count: jobs.filter((item) => item.status === "running").length,
  failed_count: jobs.filter((item) => item.status === "failed").length,
});

function mount(
  jobs: QueueJob[],
  patch: Partial<Parameters<typeof QueuePanel>[0]> = {},
) {
  const handlers = {
    onImportAudioFiles: vi.fn(),
    onEnqueueBacklog: vi.fn(),
    onMarkAllRead: vi.fn(),
    onCancelCurrent: vi.fn(),
    onCancelJob: vi.fn(),
    onProcessNext: vi.fn(),
    onRetry: vi.fn(),
    onSkip: vi.fn(),
    onOpenFolder: vi.fn(),
    onOpenSettings: vi.fn(),
    onTrash: vi.fn(async (ids: number[]) => ids),
    onReprocess: vi.fn(async () => true),
  };
  const element = (next: QueueJob[], more: typeof patch = {}) => (
    <QueuePanel
      queue={snapshot(next)}
      models={models}
      selectedModelId="alpha"
      canProcessTranscription
      nowMs={NOW}
      {...handlers}
      {...patch}
      {...more}
    />
  );
  const view = render(element(jobs));
  return {
    ...handlers,
    user: userEvent.setup(),
    update: (next: QueueJob[], more?: typeof patch) =>
      view.rerender(element(next, more)),
    unmount: view.unmount,
  };
}

const section = (name: string) => screen.getByRole("region", { name });
const file = (id: number) => `${String(id).padStart(6, "0")}.wav`;
const shownIds = (scope: HTMLElement = document.body) =>
  [...scope.querySelectorAll<HTMLElement>("[data-job-id]")].map((row) =>
    Number(row.dataset.jobId),
  );
const rowToggle = (id: number) =>
  document.querySelector<HTMLElement>(
    `[data-job-id="${id}"] button[aria-expanded]`,
  )!;
const pick = (id: number) =>
  screen.getByRole("checkbox", { name: `Select ${file(id)}` });
const button = (name: string | RegExp) => screen.getByRole("button", { name });

type User = ReturnType<typeof userEvent.setup>;
async function setFilter(user: User, label: string, option: string) {
  if (!screen.queryByRole("dialog", { name: "Activity filters" })) {
    await user.click(button("Filters"));
  }
  await user.click(screen.getByRole("combobox", { name: label }));
  await user.click(screen.getByRole("option", { name: option }));
}
const headerMenu = (user: User) => user.click(button("More Activity actions"));

describe("what Activity shows first", () => {
  it("answers what needs me, what runs, and what happened, in that order", () => {
    mount([
      job(1),
      job(2, "pending"),
      job(3, "failed", { error: "whisper exited with 3" }),
      job(4, "running"),
      job(5, "failed", { is_read: true }),
      job(6, "skipped", { is_read: false }),
    ]);
    expect(
      screen
        .getAllByRole("heading", { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(["Needs attention", "In progress", "Today"]);
    expect(shownIds(section("Needs attention"))).toEqual([3]);
    expect(shownIds(section("In progress"))).toEqual([4, 2]);
    expect(shownIds(section("Today"))).toEqual([6, 5, 1]);
    expect(screen.getByText("1 waiting · 1 needs attention")).toBeTruthy();
  });

  it("names the fallback model that transcribed in place of another", async () => {
    const { user } = mount([
      job(1, "completed", { effective_model_id: "beta" }),
    ]);
    expect(
      screen.queryByRole("region", { name: "Needs attention" }),
    ).toBeNull();
    expect(screen.getByText("Beta, in place of Alpha")).toBeTruthy();
    await user.click(rowToggle(1));
    expect(screen.getAllByText("Beta, in place of Alpha")).toHaveLength(2);
  });

  it("explains a problem in words with its actions beside it", async () => {
    const { user, onRetry, onSkip } = mount([
      job(1, "failed", {
        issue: {
          severity: "error",
          code: "rate_limit",
          message: "429 Too Many Requests",
          occurred_at: "2026-08-03T01:00:00Z",
        },
      }),
      job(2, "completed", {
        issue: {
          severity: "warning",
          code: "transcript_artifact",
          message: "Transcript may contain an artifact",
          occurred_at: "2026-08-03T01:00:00Z",
        },
      }),
    ]);
    const attention = within(section("Needs attention"));
    expect(
      attention.getByText("The provider received too many requests."),
    ).toBeTruthy();
    expect(attention.getByRole("img", { name: "Error" })).toBeTruthy();
    expect(attention.getByRole("img", { name: "Warning" })).toBeTruthy();
    // A finished transcript with a warning is there to check, not to skip.
    expect(
      attention.queryByRole("button", { name: `Skip ${file(2)}` }),
    ).toBeNull();
    await user.click(button(`Retry ${file(1)}`));
    await user.click(button(`Skip ${file(1)}`));
    expect(onRetry).toHaveBeenCalledExactlyOnceWith(1);
    expect(onSkip).toHaveBeenCalledExactlyOnceWith(1);
  });

  it.each(["Retry", "Skip"] as const)(
    "leaves the next recording alone when %s is double-clicked",
    (action) => {
      const limited = (id: number) =>
        job(id, "failed", {
          issue: {
            severity: "error",
            code: "rate_limit",
            message: "x",
            occurred_at: null,
          },
        });
      const { update, ...handlers } = mount([limited(1)]);
      // The row leaves on the first click, so the next one is under the pointer.
      handlers[`on${action}`].mockImplementation(() => update([limited(2)]));
      fireEvent.click(button(`${action} ${file(1)}`), { detail: 1 });
      fireEvent.click(button(`${action} ${file(2)}`), { detail: 2 });
      expect(handlers[`on${action}`]).toHaveBeenCalledExactlyOnceWith(1);
      fireEvent.click(button(`${action} ${file(2)}`), { detail: 1 });
      expect(handlers[`on${action}`]).toHaveBeenLastCalledWith(2);
    },
  );

  const failedWith = (
    code: "authentication" | "model",
    patch: Partial<QueueJob> = {},
  ) =>
    job(1, "failed", {
      issue: { severity: "error", code, message: "x", occurred_at: null },
      ...patch,
    });
  const provided = (id: string, provider_runtime: string) => ({
    ...model(id),
    provider_runtime,
    offline: false,
  });

  const settingsOn = (section: SettingsSection) =>
    SETTINGS_SEARCH.filter((entry) => entry.section === section).map(
      (entry) => entry.label,
    );

  it.each([
    ["authentication", "Open Integrations"],
    ["model", "Open models"],
  ] as const)(
    "offers the setting that ends a problem with the %s, and the retry after it",
    async (code, label) => {
      const { user, onRetry, onSkip } = mount([failedWith(code)]);
      expect(button(`${label} for ${file(1)}`)).toBeTruthy();
      await user.click(button(`Retry ${file(1)}`));
      expect(onRetry).toHaveBeenCalledExactlyOnceWith(1);

      expect(
        screen.queryByRole("button", { name: `Skip ${file(1)}` }),
      ).toBeNull();
      await user.click(button(`More actions for ${file(1)}`));
      expect(screen.queryByRole("menuitem", { name: "Retry" })).toBeNull();
      await user.click(screen.getByRole("menuitem", { name: "Skip" }));
      expect(onSkip).toHaveBeenCalledExactlyOnceWith(1);
    },
  );

  it("keeps Skip in sight when the audio is gone and no retry can follow", async () => {
    const { user, onSkip } = mount([
      failedWith("authentication", { audio_discarded: true }),
    ]);
    expect(button(`Open Integrations for ${file(1)}`)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: `Retry ${file(1)}` }),
    ).toBeNull();
    await user.click(button(`More actions for ${file(1)}`));
    expect(screen.queryByRole("menuitem", { name: "Skip" })).toBeNull();
    await user.keyboard("{Escape}");
    await user.click(button(`Skip ${file(1)}`));
    expect(onSkip).toHaveBeenCalledExactlyOnceWith(1);
  });

  it.each([
    ["openai-stt", "OpenAI"],
    ["openrouter-stt", "OpenRouter"],
    ["soniox-realtime", "Soniox"],
    ["custom-stt", "OpenAI-compatible speech server"],
    ["something-else", undefined],
  ])("points at the provider of a %s model", async (runtime, setting) => {
    const { user, onOpenSettings } = mount(
      [failedWith("authentication", { model_id: "cloud" })],
      { models: [...models, provided("cloud", runtime)] },
    );
    await user.click(button(`Open Integrations for ${file(1)}`));
    expect(onOpenSettings).toHaveBeenCalledExactlyOnceWith(
      "integrations",
      setting,
    );
    expect([undefined, ...settingsOn("integrations")]).toContain(setting);
  });

  it.each([
    ["the model in use", "alpha", "Transcription model"],
    ["another model", "beta", undefined],
  ])(
    "points at the model setting only for %s",
    async (_, model_id, setting) => {
      const { user, onOpenSettings } = mount([
        failedWith("model", { model_id }),
      ]);
      await user.click(button(`Open models for ${file(1)}`));
      expect(onOpenSettings).toHaveBeenCalledExactlyOnceWith("models", setting);
      expect([undefined, ...settingsOn("models")]).toContain(setting);
    },
  );

  it("cancels the running transcription and skips a waiting one", async () => {
    const { user, onCancelJob, onSkip } = mount([
      job(1, "running"),
      job(2, "pending"),
    ]);
    await user.click(button(`Cancel ${file(1)}`));
    await user.click(button(`Skip ${file(2)}`));
    expect(onCancelJob).toHaveBeenCalledExactlyOnceWith(1);
    expect(onSkip).toHaveBeenCalledExactlyOnceWith(2);
  });

  it("offers the import when nothing was ever transcribed", async () => {
    const { user, onImportAudioFiles } = mount([]);
    expect(screen.getByText("Nothing has been transcribed yet")).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
    await user.click(button("Import audio"));
    expect(onImportAudioFiles).toHaveBeenCalledOnce();
  });
});

describe("history", () => {
  it("shows one day, moves to another, and offers the nearest one when empty", async () => {
    const yesterday = job(9, "completed", {
      audio_path: "/recordings/20260803/120000.wav",
    });
    const { user, update } = mount([job(1), yesterday]);
    expect(shownIds()).toEqual([1]);
    await user.click(button("Go to 2026-08-03 Activity"));
    expect(shownIds(section("Yesterday"))).toEqual([9]);

    update([job(1)]);
    expect(
      screen.getByText("No finished transcriptions on this day."),
    ).toBeTruthy();
    await user.click(button("Show Today"));
    expect(shownIds(section("Today"))).toEqual([1]);
  });

  it("moves to the new day after midnight", () => {
    const { update } = mount([job(1)]);
    update([job(1)], { nowMs: NOW + 24 * 60 * 60_000 });
    expect(section("Today")).toBeTruthy();
    expect(shownIds()).toEqual([]);
    expect(button("Show Yesterday")).toBeTruthy();
  });

  it("names a dictation by its transcript once the day's file is read", async () => {
    const entry: RecentTranscript = {
      transcript_path: "/recordings/20260804/000001.txt",
      audio_path: null,
      recorded_at: "2026-08-04T00:00:01Z",
      text: "Buy oat milk",
    };
    api.day.mockResolvedValue([entry]);
    mount([job(1, "completed", { activity_kind: "dictation" })]);
    expect(await screen.findByText("Buy oat milk")).toBeTruthy();
    expect(api.day).toHaveBeenCalledExactlyOnceWith("2026-08-04");
  });

  it("reads 50 rows at a time and starts over when the list changes", async () => {
    const { user } = mount(Array.from({ length: 51 }, (_, i) => job(i + 1)));
    expect(shownIds()).toHaveLength(50);
    expect(screen.getByText("1–50 of 51")).toBeTruthy();
    await user.click(button("Next Activity page"));
    expect(shownIds()).toEqual([1]);
    await setFilter(user, "Activity order", "Oldest first");
    expect(shownIds()[0]).toBe(1);
    expect(shownIds()).toHaveLength(50);
  });

  it("opens the details in place and closes them again", async () => {
    api.day.mockResolvedValue([
      {
        transcript_path: "/recordings/20260804/000001.txt",
        audio_path: null,
        recorded_at: "2026-08-04T00:00:01Z",
        text: "The whole transcript",
      },
    ]);
    const { user, onOpenFolder } = mount([job(1), job(2)]);
    await user.click(rowToggle(1));
    const row = within(
      document.querySelector<HTMLElement>('[data-job-id="1"]')!,
    );
    expect((await row.findByLabelText("Transcript")).textContent).toBe(
      "The whole transcript",
    );
    expect(row.getByText("/recordings/20260804/000001.wav")).toBeTruthy();
    expect(row.getByText("/recordings/20260804/000001.txt")).toBeTruthy();
    await user.click(row.getByRole("button", { name: showInFileManagerLabel() }));
    expect(onOpenFolder).toHaveBeenCalledWith(
      "/recordings/20260804/000001.wav",
    );

    await user.click(rowToggle(2));
    expect(rowToggle(1).getAttribute("aria-expanded")).toBe("false");
    await waitFor(() => expect(row.queryByLabelText("Transcript")).toBeNull());
  });

  it("follows a row that someone opens, not one that was open before", async () => {
    const observe = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe = observe;
        unobserve() {}
        disconnect() {}
      },
    );
    const followed = () =>
      observe.mock.calls.filter(([element]) => element.matches("li")).length;
    const first = mount([job(1), job(2), job(3)]);
    await first.user.click(rowToggle(3));
    expect(followed()).toBe(1);
    await first.user.click(rowToggle(3));
    expect(followed()).toBe(1);
    await first.user.keyboard("{Enter}");
    expect(followed()).toBe(2);
    first.unmount();
    mount([job(1), job(2), job(3)]);
    expect(rowToggle(3).getAttribute("aria-expanded")).toBe("true");
    expect(followed()).toBe(2);
  });

  it("keeps a row open under the second click of a double click", async () => {
    const { user } = mount([job(1), job(2), job(3)]);
    await user.dblClick(rowToggle(3));
    expect(rowToggle(3).getAttribute("aria-expanded")).toBe("true");
  });

  it("shows the provider's own words and the error file of a failure", async () => {
    const { user } = mount([
      job(1, "failed", {
        issue: {
          severity: "error",
          code: "rate_limit",
          message: "429 slow down",
          occurred_at: "2026-08-04T01:00:00Z",
        },
      }),
    ]);
    await user.click(rowToggle(1));
    expect(screen.getByText("429 slow down")).toBeTruthy();
    expect(
      screen.getByText("/recordings/20260804/000001.error.txt"),
    ).toBeTruthy();
  });

  it("lets a failed transcript load be tried again", async () => {
    api.day.mockRejectedValue(new Error("disk"));
    const { user } = mount([job(1)]);
    await user.click(rowToggle(1));
    await screen.findByText("The transcript could not be loaded.");
    api.day.mockResolvedValue([]);
    await user.click(button("Try again"));
    expect(
      await screen.findByText(
        "No transcript text is saved for this recording.",
      ),
    ).toBeTruthy();
  });
});

describe("while recordings are transcribed", () => {
  const done = (count: number, from = 1) =>
    Array.from({ length: count }, (_, index) => job(from + index));
  const top = (id: number) =>
    document.querySelector(`[data-job-id="${id}"]`)!.getBoundingClientRect()
      .top;

  it("holds the row under the pointer while work comes and goes above it", () => {
    installRowLayout();
    const failed = [job(901, "failed"), job(902, "failed")];
    const { update } = mount([...failed, ...done(60)]);
    scrollPageTo(40);
    fireEvent.pointerOver(rowToggle(55));
    const before = top(55);
    for (const status of ["pending", "running", "completed"] as const) {
      update([...failed, ...done(60), job(61, status)]);
      expect(top(55)).toBe(before);
    }
  });

  it("keeps Retry under the pointer at the top while more recordings fail", () => {
    installRowLayout();
    const failed = (count: number) =>
      Array.from({ length: count }, (_, index) => job(901 + index, "failed"));
    const { update } = mount([...failed(3), ...done(5)]);
    const before = top(902);
    fireEvent.pointerOver(button(`Retry ${file(902)}`));
    update([...failed(4), ...done(5)]);
    expect(shownIds()[0]).toBe(904);
    expect(top(902)).toBe(before);

    vi.useFakeTimers();
    fireEvent.pointerLeave(pageBody());
    act(() => void vi.advanceTimersByTime(1000));
    vi.useRealTimers();
    expect(pageBody().scrollTop).toBe(0);
  });

  it("keeps the end of a full page for its reader", () => {
    installRowLayout();
    const { update } = mount(done(120));
    scrollPageTo(1600);
    const before = top(71);
    update(done(130));
    expect(top(71)).toBe(before);
  });

  it("moves nothing under an open menu or its dialog", async () => {
    installRowLayout();
    installFocusVisible(false);
    const { user, update } = mount(done(20));
    await user.click(button(`More actions for ${file(15)}`));
    // user-event leaves this out when the pointer goes to the menu.
    fireEvent.pointerLeave(pageBody());
    update([...done(20), job(21, "running")]);
    expect(shownIds()[0]).toBe(20);
    await user.click(screen.getByRole("menuitem", { name: "Move to Trash…" }));
    update(done(21));
    expect(shownIds()[0]).toBe(20);
    await user.click(button("Cancel"));
    expect(shownIds()[0]).toBe(21);
    expect(pageBody().scrollTop).toBe(0);
  });

  it("comes back to the view, filters, page, and row it was left on", async () => {
    installRowLayout();
    const first = mount([job(901, "failed"), ...done(120)]);
    await setFilter(first.user, "Filter by status", "Completed");
    await first.user.keyboard("{Escape}");
    await first.user.click(button("Next Activity page"));
    scrollPageTo(400);
    const before = top(55);
    first.unmount();

    const second = mount([job(901, "failed"), ...done(125)]);
    expect(top(55)).toBe(before);
    expect(screen.getByText("56–105 of 125")).toBeTruthy();
    await second.user.click(button("Remove filter: Completed"));
    await second.user.click(screen.getByRole("tab", { name: /^Needs/ }));
    second.unmount();

    mount([job(901, "failed"), ...done(125)]);
    expect(shownIds()).toEqual([901]);
  }, 20_000);
});

describe("filters", () => {
  const jobs = [
    job(1, "failed", { activity_kind: "dictation", is_read: true }),
    job(2, "failed", { activity_kind: "live_transcription", is_read: true }),
    job(3, "failed", {
      activity_kind: "dictation",
      model_id: "beta",
      is_read: true,
    }),
    job(4, "completed", { activity_kind: "dictation" }),
  ];

  it("combines them, keeps them in sight, and clears them in one click", async () => {
    const { user } = mount(jobs);
    await setFilter(user, "Filter by transcription type", "Dictation");
    await setFilter(user, "Filter by status", "Hide successful");
    await setFilter(user, "Filter by AI model", "Alpha");
    expect(shownIds()).toEqual([1]);
    await user.keyboard("{Escape}");

    await user.click(button("Remove filter: Alpha"));
    expect(shownIds()).toEqual([3, 1]);
    await user.click(button("Clear all"));
    expect(shownIds()).toEqual([4, 3, 2, 1]);
    expect(screen.queryByRole("button", { name: /^Remove filter/ })).toBeNull();
  });

  it("lists warnings and errors of every day, also the resolved ones", async () => {
    const { user } = mount([
      ...jobs,
      job(8, "failed", {
        audio_path: "/recordings/20260802/120000.wav",
        is_read: true,
      }),
      job(9, "failed", { audio_path: "/recordings/20260801/120000.wav" }),
    ]);
    await setFilter(user, "Filter by status", "Warnings and errors");
    expect(shownIds()).toEqual([9, 3, 2, 1, 8]);
    await setFilter(user, "Filter by status", "Resolved");
    expect(shownIds()).toEqual([3, 2, 1, 8]);
  });

  it("offers a way out when nothing matches", async () => {
    const { user } = mount([job(1)]);
    await setFilter(user, "Filter by status", "Waiting");
    await user.keyboard("{Escape}");
    expect(screen.getByText("No recordings match these filters")).toBeTruthy();
    await user.click(button("Clear filters"));
    expect(shownIds()).toEqual([1]);
  });

  it("previews five problems and shows all of them in their own view", async () => {
    const { user } = mount([
      ...Array.from({ length: 6 }, (_, i) => job(i + 1, "failed")),
      job(7),
    ]);
    expect(shownIds(section("Needs attention"))).toHaveLength(5);
    await user.click(button("Show all 6"));
    expect(
      screen
        .getByRole("tab", { name: /^Needs attention/ })
        .getAttribute("aria-selected"),
    ).toBe("true");
    expect(shownIds()).toEqual([6, 5, 4, 3, 2, 1]);
  });

  it("counts the waiting recordings that its link will show", async () => {
    const { user } = mount([
      job(1, "running", { activity_kind: "dictation" }),
      ...Array.from({ length: 6 }, (_, i) =>
        job(i + 2, "pending", { activity_kind: "dictation" }),
      ),
      job(9, "pending", { activity_kind: "imported_audio" }),
    ]);
    await setFilter(user, "Filter by transcription type", "Dictation");
    await user.keyboard("{Escape}");
    await user.click(button("Show all 6 waiting"));
    expect(shownIds()).toEqual([2, 3, 4, 5, 6, 7]);
  });

  it("says so when nothing needs attention", async () => {
    const { user } = mount([job(1)]);
    await user.click(screen.getByRole("tab", { name: "Needs attention" }));
    expect(screen.getByText("Nothing needs attention")).toBeTruthy();
  });
});

describe("selection", () => {
  it("fills a range with Shift, adds single rows, and clears with Escape", async () => {
    const { user } = mount([1, 2, 3, 4, 5].map((id) => job(id)));
    await user.click(pick(5));
    fireEvent.click(pick(3), { shiftKey: true });
    expect(screen.getByText("3 selected")).toBeTruthy();
    await user.click(pick(4));
    await user.click(pick(1));
    expect(screen.getByText("3 selected")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("selects and clears every match from above the list", async () => {
    const { user } = mount(
      Array.from({ length: 52 }, (_, i) => job(i + 1, "failed")),
    );
    const all = screen.getByRole("checkbox", { name: "Select all" });
    expect(all.getAttribute("aria-checked")).toBe("false");

    // More than the preview draws.
    await user.click(all);
    expect(screen.getByText("52 selected")).toBeTruthy();
    expect(all.getAttribute("aria-checked")).toBe("true");

    await user.click(pick(52));
    expect(all.getAttribute("aria-checked")).toBe("mixed");
    await user.click(all);
    expect(screen.getByText("52 selected")).toBeTruthy();

    await user.click(all);
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("transcribes every match again across pages with the chosen model and remembers it", async () => {
    const jobs = Array.from({ length: 52 }, (_, i) => job(i + 1, "failed"));
    const first = mount(jobs);
    await first.user.click(
      screen.getByRole("tab", { name: /^Needs attention/ }),
    );
    await first.user.click(pick(52));
    await first.user.click(button("Select all 52"));
    await first.user.click(
      screen.getByRole("combobox", { name: "Model to transcribe again with" }),
    );
    expect(
      screen.getAllByRole("option").map((option) => option.textContent),
    ).toEqual(["Alpha", "Beta"]);
    await first.user.click(screen.getByRole("option", { name: "Beta" }));
    await first.user.click(button("Transcribe 52 again"));
    expect(first.onReprocess).toHaveBeenCalledExactlyOnceWith(
      jobs.map((item) => item.id).reverse(),
      "beta",
    );
    await waitFor(() => expect(screen.queryByRole("toolbar")).toBeNull());

    first.unmount();
    const second = mount(jobs);
    await second.user.click(pick(52));
    expect(
      screen.getByRole("combobox", { name: "Model to transcribe again with" })
        .textContent,
    ).toContain("Beta");
  });

  it("keeps the selection when the request was refused", async () => {
    const { user } = mount([job(1)], {
      onReprocess: vi.fn(async () => false),
    });
    await user.click(pick(1));
    await user.click(button("Transcribe 1 again"));
    expect(screen.getByText("1 selected")).toBeTruthy();
  });

  it("only offers Trash for recordings that cannot be transcribed again", async () => {
    const { user } = mount([
      job(1, "completed", { audio_discarded: true }),
      job(2, "running"),
    ]);
    await user.click(pick(1));
    await user.click(pick(2));
    const bar = within(screen.getByRole("toolbar"));
    expect(bar.queryByRole("button", { name: /^Transcribe/ })).toBeNull();
    expect(bar.getByRole("button", { name: "Move to Trash" })).toBeTruthy();
  });

  it("explains why nothing can be transcribed again without a ready model", async () => {
    const { user } = mount([job(1)], { models: [] });
    await user.click(pick(1));
    expect(
      screen.getByText("No model is ready to transcribe again"),
    ).toBeTruthy();
  });
});

describe("Trash", () => {
  it("asks once for many recordings and says the running one stops first", async () => {
    const { user, onTrash } = mount([job(1), job(2, "running"), job(3)]);
    for (const id of [1, 2, 3]) await user.click(pick(id));
    await user.click(button("Move to Trash"));
    const dialog = within(
      screen.getByRole("alertdialog", { name: "Move 3 recordings to Trash?" }),
    );
    expect(dialog.getByText(/is canceled first/)).toBeTruthy();
    expect(onTrash).not.toHaveBeenCalled();
    await user.click(dialog.getByRole("button", { name: "Move to Trash" }));
    expect(onTrash).toHaveBeenCalledExactlyOnceWith([2, 3, 1]);
  });

  it("returns the keyboard to the row when a row's request is dropped", async () => {
    const { user, onTrash } = mount([job(1)]);
    await user.click(button(`More actions for ${file(1)}`));
    await user.click(screen.getByRole("menuitem", { name: "Move to Trash…" }));
    const dialog = screen.getByRole("alertdialog", {
      name: `Move ${file(1)} to Trash?`,
    });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(rowToggle(1)));
    expect(onTrash).not.toHaveBeenCalled();
  });

  it("closes the player of a recording that was moved", async () => {
    const { user } = mount([job(1)]);
    await user.click(button(`Play ${file(1)}`));
    expect(
      screen.getByRole("region", { name: "Activity audio player" }),
    ).toBeTruthy();
    await user.click(button(`More actions for ${file(1)}`));
    await user.click(screen.getByRole("menuitem", { name: "Move to Trash…" }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Move to Trash",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("region", { name: "Activity audio player" }),
      ).toBeNull(),
    );
  });
});

describe("row menu and playback", () => {
  it("keeps one player, which the row can pause", async () => {
    const { user } = mount([job(1), job(2)]);
    await user.click(button(`Play ${file(1)}`));
    await user.click(button(`Play ${file(2)}`));
    const players = screen.getAllByRole("region", {
      name: "Activity audio player",
    });
    expect(players).toHaveLength(1);
    expect(within(players[0]).getAllByText(file(2)).length).toBeGreaterThan(0);
    await user.click(button(`Pause ${file(2)}`));
    expect(button(`Play ${file(2)}`)).toBeTruthy();
    await user.click(button("Close player"));
    expect(
      screen.queryByRole("region", { name: "Activity audio player" }),
    ).toBeNull();
  });

  it("does not offer playback or another transcription without audio", async () => {
    const { user } = mount([job(1, "completed", { audio_discarded: true })]);
    expect(
      screen.queryByRole("button", { name: `Play ${file(1)}` }),
    ).toBeNull();
    await user.click(button(`More actions for ${file(1)}`));
    expect(screen.getByText("The audio was not kept")).toBeTruthy();
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual([showInFileManagerLabel(), "Move to Trash…"]);
  });

  it("transcribes one recording again with another model", async () => {
    const { user, onReprocess } = mount([job(1)]);
    await user.click(button(`More actions for ${file(1)}`));
    screen.getByRole("menuitem", { name: "Transcribe again with" }).focus();
    await user.keyboard("{ArrowRight}");
    (await screen.findByRole("menuitem", { name: "Beta" })).focus();
    await user.keyboard("{Enter}");
    expect(onReprocess).toHaveBeenCalledExactlyOnceWith([1], "beta");
  });

  it("retries, reveals, and skips a cancelled recording", async () => {
    const { user, onRetry, onOpenFolder, onSkip } = mount([
      job(1, "cancelled"),
    ]);
    const choose = async (name: string) => {
      await user.click(button(`More actions for ${file(1)}`));
      await user.click(screen.getByRole("menuitem", { name }));
    };
    await choose("Retry");
    await choose(showInFileManagerLabel());
    await choose("Skip");
    expect(onRetry).toHaveBeenCalledWith(1);
    expect(onOpenFolder).toHaveBeenCalledWith(job(1).audio_path);
    expect(onSkip).toHaveBeenCalledWith(1);
  });
});

describe("header menu", () => {
  it("processes the next recording, or names what keeps it waiting", async () => {
    const { user, onProcessNext, update } = mount([job(1, "pending")]);
    await headerMenu(user);
    await user.click(screen.getByRole("menuitem", { name: /^Process next/ }));
    expect(onProcessNext).toHaveBeenCalledOnce();

    update([job(1, "running"), job(2, "pending")]);
    await headerMenu(user);
    const item = screen.getByRole("menuitem", { name: /^Process next/ });
    expect(item.textContent).toContain("A transcription is already running");
    expect(item.getAttribute("aria-disabled")).toBe("true");
  });

  it("asks before it scans the whole save folder", async () => {
    const { user, onEnqueueBacklog } = mount([job(1)]);
    const open = async () => {
      await headerMenu(user);
      await user.click(
        screen.getByRole("menuitem", { name: "Find missing transcripts…" }),
      );
    };
    await open();
    await user.click(button("Cancel"));
    expect(onEnqueueBacklog).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(document.activeElement).toBe(button("More Activity actions")),
    );
    await open();
    await user.click(button("Scan and queue"));
    expect(onEnqueueBacklog).toHaveBeenCalledOnce();
  });

  it("resolves problems of every day at once", async () => {
    const { user, onMarkAllRead, update } = mount([
      job(1, "failed"),
      job(2, "failed", { audio_path: "/recordings/20260701/120000.wav" }),
      job(3, "cancelled"),
    ]);
    await headerMenu(user);
    const item = screen.getByRole("menuitem", { name: /^Mark all resolved/ });
    expect(item.textContent).toContain("2 recordings from every day");
    await user.click(item);
    expect(onMarkAllRead).toHaveBeenCalledOnce();

    update([job(1, "failed", { is_read: true })]);
    expect(
      screen.queryByRole("region", { name: "Needs attention" }),
    ).toBeNull();
  });

  it("can cancel the running transcription while a filter hides it", async () => {
    const { user, onCancelCurrent } = mount([job(1, "running"), job(2)]);
    await user.click(screen.getByRole("tab", { name: "Needs attention" }));
    await headerMenu(user);
    await user.click(
      screen.getByRole("menuitem", {
        name: "Cancel the running transcription",
      }),
    );
    expect(onCancelCurrent).toHaveBeenCalledOnce();
  });
});

it("reads the length of an open recording and lets the file go again", async () => {
  const load = HTMLMediaElement.prototype.load as Mock;
  const created: HTMLAudioElement[] = [];
  const RealAudio = window.Audio;
  vi.stubGlobal(
    "Audio",
    class {
      constructor() {
        const audio = new RealAudio();
        created.push(audio);
        // biome-ignore lint/correctness/noConstructorReturn: a real element is observed.
        return audio;
      }
    },
  );
  const { user, unmount } = mount([job(1)]);
  await user.click(rowToggle(1));
  await waitFor(() => expect(created[0]?.hasAttribute("src")).toBe(true));
  Object.defineProperty(created[0], "duration", { value: 65 });
  act(() => void created[0].dispatchEvent(new Event("loadedmetadata")));
  expect(screen.getByText("1:05")).toBeTruthy();
  load.mockClear();
  unmount();
  expect(created[0].hasAttribute("src")).toBe(false);
  expect(load).toHaveBeenCalledOnce();
});
