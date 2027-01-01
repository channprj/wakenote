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
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";
import { forgetScroll } from "@/hooks/use-kept-scroll";
import { primaryModifierEventInit } from "@/lib/primary-modifier";
import { mockModels } from "@/lib/app-state";
import type {
  ListVisibilityState,
  LlmReportRunSnapshot,
  ManualMeetingRecordingStatus,
  MeetingDetail,
  MeetingSearch,
  SetListVisibilityRequest,
} from "@/lib/types";
import { meetingDetailOf, meetingSummary } from "./meetings/test-meetings";
import { meetingReportsPlace } from "./meetings/use-meeting-reports";

const mocks = vi.hoisted(() => {
  const backend = {
    cancelLlmReport: vi.fn(),
    cancelMeeting: vi.fn(),
    importMeetingRecording: vi.fn(),
    isTauriRuntime: vi.fn(),
    listLlmReportRuns: vi.fn(),
    listMeetings: vi.fn(),
    loadListVisibility: vi.fn(),
    loadManualMeetingRecordingStatus: vi.fn(),
    logFrontendError: vi.fn(),
    meetingDetail: vi.fn(),
    openTranscriptFolder: vi.fn(),
    renameMeeting: vi.fn(),
    resumeMeeting: vi.fn(),
    searchSavedMeetings: vi.fn(),
    setListVisibility: vi.fn(),
    startLlmReport: vi.fn(),
    startManualMeetingRecording: vi.fn(),
    startMeetingTranscription: vi.fn(),
    stopManualMeetingRecording: vi.fn(),
    subscribeLlmReportRuns: vi.fn(),
    trashMeetings: vi.fn(),
  };
  return {
    backend,
    listen: vi.fn(),
    toast: Object.assign(vi.fn(), {
      error: vi.fn(),
      dismiss: vi.fn(),
      getToasts: () => [] as unknown[],
    }),
  };
});
const { backend } = mocks;

vi.mock("@/lib/tauri-client", () => mocks.backend);
vi.mock("@tauri-apps/api/event", () => ({ listen: mocks.listen }));
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("@/components/audio/AudioPlayer", () => ({ AudioPlayer: () => null }));

import {
  leadToMeetings,
  meetingsPlace,
  MeetingTranscriptionPanel,
} from "./MeetingTranscriptionPanel";

Object.defineProperties(HTMLElement.prototype, {
  hasPointerCapture: { configurable: true, value: () => false },
  scrollIntoView: { configurable: true, value: () => {} },
});

const nothingHidden: ListVisibilityState = {
  meetings: [],
  transcripts: [],
  report_runs: [],
  legacy_reports: [],
};

let generation = 0;
function recording(
  overrides: Partial<ManualMeetingRecordingStatus> = {},
): ManualMeetingRecordingStatus {
  return {
    generation,
    state: "off",
    meeting_id: null,
    started_at: null,
    elapsed_ms: 0,
    remaining_ms: 18_000_000,
    inputs: ["Microphone", "System Audio"],
    stop_reason: null,
    error: null,
    ...overrides,
  };
}

let handlers: Map<string, (event: { payload: unknown }) => void>;
let unlisten: Mock;
let publishRun: (run: LlmReportRunSnapshot) => void;
const emit = (name: string, payload: unknown) =>
  act(() => handlers.get(name)?.({ payload }));

beforeEach(() => {
  for (const mock of Object.values(backend)) mock.mockReset();
  mocks.toast.mockReset();
  mocks.toast.error.mockReset();
  mocks.toast.dismiss.mockReset();
  // Dismissed notices are remembered per recording while the app runs.
  generation += 1;
  handlers = new Map();
  unlisten = vi.fn();
  mocks.listen.mockReset();
  mocks.listen.mockImplementation(async (name, handler) => {
    handlers.set(name, handler);
    return unlisten;
  });
  backend.isTauriRuntime.mockReturnValue(false);
  backend.importMeetingRecording.mockResolvedValue(null);
  backend.listMeetings.mockResolvedValue([]);
  backend.listLlmReportRuns.mockResolvedValue([]);
  backend.subscribeLlmReportRuns.mockImplementation(async (onRun) => {
    publishRun = (run) => act(() => onRun(run));
    return vi.fn();
  });
  backend.loadListVisibility.mockResolvedValue(nothingHidden);
  backend.loadManualMeetingRecordingStatus.mockImplementation(async () =>
    recording(),
  );
  backend.setListVisibility.mockImplementation(
    async ({ targets, hidden }: SetListVisibilityRequest) => ({
      ...nothingHidden,
      meetings: hidden ? targets.map(({ id }) => id) : [],
    }),
  );
  backend.startMeetingTranscription.mockResolvedValue({});
  backend.searchSavedMeetings.mockImplementation(async () => foundMeetings({}));
});
/** An answer of the search: the passage of each found meeting. */
const foundMeetings = (passages: Record<string, string>): MeetingSearch => ({
  meetings: Object.entries(passages).map(([id, passage]) => ({
    id,
    title: id,
    created_at: "2026-08-12T01:00:00Z",
    passage,
  })),
  total: Object.keys(passages).length,
  in_icloud: 0,
});
const untouched = { ...meetingsPlace };
afterEach(() => {
  cleanup();
  Object.assign(meetingsPlace, untouched);
  forgetScroll("meetings");
  meetingReportsPlace.runs = [];
  meetingReportsPlace.dismissed.clear();
  vi.useRealTimers();
});

const readyModels = mockModels().map((model) =>
  model.id === "whisper-medium"
    ? { ...model, status: "ready" as const }
    : model,
);

type PanelProps = Parameters<typeof MeetingTranscriptionPanel>[0];
const renderPanel = (overrides?: Partial<PanelProps>) =>
  render(panel(overrides));

function panel(overrides: Partial<PanelProps> = {}) {
  return (
    <MeetingTranscriptionPanel
      onPermissionRequired={vi.fn().mockResolvedValue(true)}
      models={readyModels}
      meetingModelId="whisper-medium"
      selectedModelId="whisper-medium"
      onMeetingModelChange={vi.fn()}
      onOpenModelSettings={vi.fn()}
      {...overrides}
    />
  );
}

const select = async (title: string) =>
  userEvent.click(
    await screen.findByRole("checkbox", { name: `Select ${title}` }),
  );
/** The selected rows. "Select all" has no name of its own, so it is left out. */
const checked = () =>
  screen
    .queryAllByRole("checkbox", { checked: true })
    .flatMap(
      (box) => box.getAttribute("aria-label")?.replace("Select ", "") ?? [],
    );

describe("recording a meeting", () => {
  it("asks for permission before it records", async () => {
    for (const granted of [false, true]) {
      cleanup();
      backend.startManualMeetingRecording.mockReset();
      backend.startManualMeetingRecording.mockResolvedValue(
        recording({ state: "recording" }),
      );
      const onPermissionRequired = vi.fn().mockResolvedValue(granted);
      renderPanel({ onPermissionRequired });
      await userEvent.click(
        await screen.findByRole("button", { name: "Record meeting" }),
      );

      const label = `permission granted=${granted}`;
      expect(onPermissionRequired, label).toHaveBeenCalledWith(
        "manual_meeting",
      );
      await waitFor(() =>
        expect(
          backend.startManualMeetingRecording,
          label,
        ).toHaveBeenCalledTimes(granted ? 1 : 0),
      );
    }
  });

  it("shows elapsed and remaining time, then opens the saved meeting", async () => {
    const saved = meetingSummary({ id: "live", title: "Meeting 09:00" });
    backend.loadManualMeetingRecordingStatus.mockImplementation(async () =>
      recording({
        state: "recording",
        meeting_id: "live",
        elapsed_ms: 3_723_000,
        remaining_ms: 14_277_000,
      }),
    );
    backend.stopManualMeetingRecording.mockResolvedValue(
      recording({ meeting_id: "live", stop_reason: "manual" }),
    );
    backend.meetingDetail.mockResolvedValue(meetingDetailOf(saved));
    renderPanel();

    expect(await screen.findByText("1:02:03")).toBeTruthy();
    expect(screen.getByText("Stops by itself in 3:57:57")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Record meeting" })).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Stop and save" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Meeting 09:00" }),
    ).toBeTruthy();
    expect(backend.meetingDetail).toHaveBeenCalledWith("live");
  });

  it("follows the recording once a second and stops when it leaves", async () => {
    vi.useFakeTimers();
    backend.loadManualMeetingRecordingStatus.mockImplementation(async () =>
      recording({ state: "recording" }),
    );
    const view = renderPanel();
    await act(() => vi.advanceTimersByTimeAsync(0));
    const loads = () =>
      backend.loadManualMeetingRecordingStatus.mock.calls.length;
    const before = loads();
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(loads()).toBe(before + 3);
    view.unmount();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(loads()).toBe(before + 3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("says why a recording did not start", async () => {
    backend.startManualMeetingRecording.mockRejectedValue(
      new Error("Microphone permission is required for Meeting Mode"),
    );
    renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Record meeting" }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Recording did not start");
    expect(alert.textContent).toContain(
      "Microphone permission is required for Meeting Mode",
    );
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("explains a recording that ended by itself, once", async () => {
    const cases: Array<[Partial<ManualMeetingRecordingStatus>, string]> = [
      [
        { stop_reason: "maximum_duration", meeting_id: "long" },
        "Recording stopped at the 5-hour limit",
      ],
      [{ stop_reason: "error", meeting_id: "long" }, "Recording stopped early"],
      [{ state: "error", error: "Disk is full" }, "Disk is full"],
    ];
    for (const [status, text] of cases) {
      generation += 1;
      backend.loadManualMeetingRecordingStatus.mockImplementation(async () =>
        recording(status),
      );
      const view = renderPanel();
      expect((await screen.findByRole("alert")).textContent).toContain(text);
      await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
      view.unmount();

      // The backend keeps reporting it, but it was read already.
      renderPanel();
      await screen.findByText("No meetings yet");
      expect(screen.queryByRole("alert"), text).toBeNull();
      cleanup();
    }
  });
});

describe("the meeting list", () => {
  it("does not claim to be empty while meetings load", async () => {
    let resolve: (meetings: unknown[]) => void = () => {};
    backend.listMeetings.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    renderPanel();
    expect(
      await screen.findByRole("status", { name: "Loading meetings" }),
    ).toBeTruthy();
    expect(screen.queryByText("No meetings yet")).toBeNull();
    await act(async () => resolve([]));
    expect(await screen.findByText("No meetings yet")).toBeTruthy();
  });

  it("offers another try when loading fails", async () => {
    backend.listMeetings
      .mockRejectedValueOnce(new Error("folder is gone"))
      .mockResolvedValue([meetingSummary({ id: "a", title: "Found again" })]);
    renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Try again" }),
    );
    expect(
      await screen.findByRole("button", { name: "Found again" }),
    ).toBeTruthy();
  });

  it("shows display names, and a status only when there is one to act on", async () => {
    backend.listMeetings.mockResolvedValue([
      meetingSummary({ id: "a", title: "Done", status: "completed" }),
      meetingSummary({ id: "b", title: "Waiting" }),
      meetingSummary({ id: "c", title: "Broken", status: "failed" }),
    ]);
    renderPanel();
    const row = async (title: string) =>
      (await screen.findByRole("button", { name: title })).closest("li")!;
    expect((await row("Done")).textContent).toMatch(/30 min$/);
    expect((await row("Done")).textContent).not.toMatch(/completed/i);
    expect((await row("Waiting")).textContent).toContain("Not transcribed");
    expect((await row("Waiting")).textContent).not.toContain("Whisper");
    expect((await row("Broken")).textContent).toMatch(/Failed.*Whisper Medium/);
    expect(screen.queryByText(/whisper-medium/)).toBeNull();
  });

  it("keeps what went wrong beside the title, away from the row's actions", async () => {
    backend.listMeetings.mockResolvedValue([
      meetingSummary({ id: "a", title: "Broken", status: "failed" }),
      meetingSummary({ id: "b", title: "Stopped", status: "canceled" }),
    ]);
    renderPanel();
    const facts = async (title: string) =>
      (await screen.findByRole("button", { name: title })).nextElementSibling
        ?.textContent;
    expect(await facts("Broken")).toMatch(/^Failed · /);
    expect(await facts("Stopped")).toMatch(/^Canceled · /);
    expect(screen.getAllByText("Failed")).toHaveLength(1);
    expect(screen.getAllByText("Canceled")).toHaveLength(1);
  });

  it("offers the hidden meetings when there are no others", async () => {
    backend.listMeetings.mockResolvedValue([
      meetingSummary({ id: "a", title: "First" }),
      meetingSummary({ id: "b", title: "Second" }),
    ]);
    backend.loadListVisibility.mockResolvedValue({
      ...nothingHidden,
      meetings: ["a", "b"],
    });
    renderPanel();
    expect(await screen.findByText("Every meeting is hidden")).toBeTruthy();
    expect(screen.queryByText(/^Record the microphone/)).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Show 2 hidden" }),
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("returns to its list on request and keeps the rest", async () => {
    const meetings = Array.from({ length: 12 }, (_, index) =>
      meetingSummary({
        id: `${index}`,
        title: `Sync ${index}`,
        status: "completed",
      }),
    );
    backend.listMeetings.mockResolvedValue(meetings);
    backend.meetingDetail.mockResolvedValue(
      meetingDetailOf(meetings[11], ["Text."]),
    );
    let finishImport: (value: null) => void = () => {};
    backend.importMeetingRecording.mockReturnValue(
      new Promise((resolve) => {
        finishImport = resolve;
      }),
    );
    const view = renderPanel({ listRequest: 1 });
    await userEvent.type(
      await screen.findByRole("searchbox", { name: "Search meetings" }),
      "sync 11",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Import meeting" }),
    );
    const body = () =>
      document.querySelector<HTMLElement>("[data-slot=page-body]")!;
    body().scrollTop = 120;
    await userEvent.click(screen.getByRole("button", { name: "Sync 11" }));
    await screen.findByText("Text.");

    view.rerender(panel({ listRequest: 1 }));
    expect(screen.getByText("Text.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "More actions" }));
    await userEvent.keyboard("{Escape}");

    view.rerender(panel({ listRequest: 2 }));
    expect(screen.queryByText("Text.")).toBeNull();
    const field = screen.getByRole<HTMLInputElement>("searchbox");
    expect(field.value).toBe("sync 11");
    expect(body().scrollTop).toBe(120);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: /Import meeting/ })
        .disabled,
    ).toBe(true);
    await act(async () => finishImport(null));
  });

  it("closes the transcription dialog with the meeting, but not its failure", async () => {
    const meeting = meetingSummary({ id: "a", title: "First" });
    backend.listMeetings.mockResolvedValue([meeting]);
    backend.meetingDetail.mockResolvedValue(meetingDetailOf(meeting));
    const view = renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Transcribe First" }),
    );
    let fail: (cause: Error) => void = () => {};
    backend.startMeetingTranscription.mockReturnValue(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    await userEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Start transcription",
      }),
    );
    view.rerender(panel({ listRequest: 1 }));
    expect(screen.queryByRole("dialog")).toBeNull();

    await act(async () => fail(new Error("no space left")));
    expect((await screen.findByRole("dialog")).textContent).toContain(
      "no space left",
    );
  });

  it("keeps the full title available when a long one is cut", async () => {
    const title =
      "아주 긴 회의 제목이 목록 너비를 넘어가더라도 전체를 볼 수 있어야 합니다";
    backend.listMeetings.mockResolvedValue([
      meetingSummary({ id: "a", title }),
    ]);
    renderPanel();
    expect(await screen.findByTitle(title)).toBeTruthy();
  });

  it("changes the default model from the header menu", async () => {
    const onMeetingModelChange = vi.fn();
    renderPanel({ onMeetingModelChange });
    await userEvent.click(
      await screen.findByRole("button", { name: "Default model for meetings" }),
    );
    // One group for models on this Mac, one for cloud models.
    const groups = screen
      .getAllByRole("group")
      .filter((group) => group.hasAttribute("aria-label"));
    expect(groups).toHaveLength(2);
    for (const group of groups) {
      expect(
        within(group).getByText(group.getAttribute("aria-label")!),
      ).toBeTruthy();
    }
    expect(
      screen
        .getByRole("menuitemradio", { name: "Whisper Medium" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      screen.getByRole("menuitemradio", { name: /Soniox.*Real-time/ }),
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole("menuitemradio", { name: "Soniox · Async V6" }),
    );
    expect(onMeetingModelChange).toHaveBeenCalledWith("soniox-async-v5");
  });

  it("offers the transcription model as the default, and names it", async () => {
    const onMeetingModelChange = vi.fn();
    const view = renderPanel({
      onMeetingModelChange,
      meetingModelId: "soniox-async-v5",
      selectedModelId: "whisper-medium",
    });
    const open = async () => {
      await userEvent.click(
        await screen.findByRole("button", {
          name: "Default model for meetings",
        }),
      );
      return screen.getByRole("menuitemradio", {
        name: /^Same as transcription/,
      });
    };
    let same = await open();
    expect(same.getAttribute("aria-checked")).toBe("false");
    expect(same.textContent).toBe("Same as transcriptionWhisper Medium");
    await userEvent.click(same);
    expect(onMeetingModelChange).toHaveBeenCalledWith("");

    view.rerender(
      panel({ meetingModelId: "", selectedModelId: "whisper-large" }),
    );
    same = await open();
    expect(same.getAttribute("aria-checked")).toBe("true");
    expect(same.textContent).toBe(
      "Same as transcriptionUses Tiny ASR while Whisper Large cannot transcribe meetings.",
    );
    expect(
      screen
        .getByRole("menuitemradio", { name: "Tiny ASR" })
        .getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("extends a selection with Shift and clears it with Escape", async () => {
    backend.listMeetings.mockResolvedValue(
      ["One", "Two", "Three", "Four"].map((title, index) =>
        meetingSummary({
          id: title,
          title,
          created_at: `2026-08-12T0${9 - index}:00:00Z`,
        }),
      ),
    );
    renderPanel();
    await select("One");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Three" }), {
      shiftKey: true,
    });
    expect(checked()).toEqual(["One", "Two", "Three"]);
    await userEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(checked()).toHaveLength(4);
    await userEvent.keyboard("{Escape}");
    expect(checked()).toEqual([]);
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("selects every found meeting from above the list", async () => {
    backend.listMeetings.mockResolvedValue(
      ["Sync 1", "Sync 2", "Budget"].map((title) =>
        meetingSummary({ id: title, title }),
      ),
    );
    renderPanel();
    const all = await screen.findByRole("checkbox", { name: "Select all" });
    expect(all.getAttribute("aria-checked")).toBe("false");

    await select("Sync 1");
    expect(all.getAttribute("aria-checked")).toBe("mixed");
    await userEvent.type(screen.getByRole("searchbox"), "sync");
    await userEvent.click(all);
    expect(checked().sort()).toEqual(["Sync 1", "Sync 2"]);
    expect(all.getAttribute("aria-checked")).toBe("true");

    await userEvent.click(all);
    expect(checked()).toEqual([]);
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("finds a meeting by what was said and opens it there", async () => {
    const meetings = ["Zoom", "Budget"].map((title) =>
      meetingSummary({ id: title, title, status: "completed" }),
    );
    backend.listMeetings.mockResolvedValue(meetings);
    backend.meetingDetail.mockResolvedValue(
      meetingDetailOf(meetings[0], [
        "Good morning.",
        "Two people move to the recording pipeline.",
      ]),
    );
    backend.searchSavedMeetings.mockImplementation(async (words: string) =>
      foundMeetings(
        "the recording pipeline".includes(words)
          ? { Zoom: "Two people move to the recording pipeline." }
          : {},
      ),
    );
    renderPanel();
    const field = await screen.findByRole("searchbox");
    await userEvent.type(field, "recording pipe");
    const passage = await screen.findByText("recording pipe");
    expect(passage.tagName).toBe("MARK");
    expect(backend.searchSavedMeetings).toHaveBeenCalledWith(
      "recording pipe",
      {},
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    // More of the same words need no new answer.
    await userEvent.type(field, "line");
    expect(screen.getByText("recording pipeline").tagName).toBe("MARK");

    await userEvent.click(screen.getByRole("button", { name: "Zoom" }));
    const find = await screen.findByRole<HTMLInputElement>("textbox", {
      name: "Find in transcript",
    });
    expect(find.value).toBe("recording pipeline");
    expect(document.activeElement).toBe(find);
    expect(screen.getByText("1 of 1")).toBeTruthy();

    // The list keeps the search, and a second visit starts at the top again.
    await userEvent.click(screen.getByRole("button", { name: "Meetings" }));
    expect((await screen.findByRole<HTMLInputElement>("searchbox")).value).toBe(
      "recording pipeline",
    );
  });

  it("does not say that nothing matches before the words were searched", async () => {
    backend.listMeetings.mockResolvedValue(
      ["Zoom", "Budget"].map((title) => meetingSummary({ id: title, title })),
    );
    let respond: (found: MeetingSearch) => void = () => {};
    backend.searchSavedMeetings.mockReturnValue(
      new Promise((resolve) => {
        respond = resolve;
      }),
    );
    renderPanel();
    await userEvent.type(await screen.findByRole("searchbox"), "deadline");
    await waitFor(() =>
      expect(backend.searchSavedMeetings).toHaveBeenCalledOnce(),
    );
    expect(screen.queryByText("No meetings match")).toBeNull();
    await act(async () => respond(foundMeetings({})));
    expect(await screen.findByText("No meetings match")).toBeTruthy();
  });

  it("searches the hidden meetings in their own list", async () => {
    backend.listMeetings.mockResolvedValue(
      ["a", "b"].map((id) => meetingSummary({ id, title: id })),
    );
    backend.loadListVisibility.mockResolvedValue({
      ...nothingHidden,
      meetings: ["a", "b"],
    });
    renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Show 2 hidden" }),
    );
    await userEvent.type(screen.getByRole("searchbox"), "deadline");
    await waitFor(() =>
      expect(backend.searchSavedMeetings).toHaveBeenCalledWith("deadline", {
        hidden: true,
      }),
    );
  });

  it("filters a list by title", async () => {
    backend.listMeetings.mockResolvedValue(
      Array.from({ length: 12 }, (_, index) =>
        meetingSummary({ id: `${index}`, title: `Sync ${index}` }),
      ),
    );
    renderPanel();
    const field = await screen.findByRole("searchbox", {
      name: "Search meetings",
    });
    fireEvent.keyDown(document.body, { code: "KeyF", ...primaryModifierEventInit() });
    expect(document.activeElement).toBe(field);
    await userEvent.keyboard("sync 11");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    await userEvent.clear(field);
    await userEvent.type(field, "nothing");
    await userEvent.click(
      await screen.findByRole("button", { name: "Clear search" }),
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(12);

    // Escape belongs to the input method until its word is done.
    await select("Sync 11");
    await userEvent.type(field, "sync 11");
    fireEvent.keyDown(field, { key: "Escape", isComposing: true });
    expect((field as HTMLInputElement).value).toBe("sync 11");
    expect(checked()).toEqual(["Sync 11"]);
    fireEvent.keyDown(field, { key: "Escape" });
    expect((field as HTMLInputElement).value).toBe("");
  });

  it("acts only on the selected meetings that the search shows", async () => {
    backend.listMeetings.mockResolvedValue(
      Array.from({ length: 12 }, (_, index) =>
        meetingSummary({ id: `${index}`, title: `Sync ${index}` }),
      ),
    );
    renderPanel();
    await select("Sync 0");
    await select("Sync 11");
    const field = screen.getByRole("searchbox", { name: "Search meetings" });
    await userEvent.type(field, "sync 11");
    expect(screen.getByText("1 selected")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Select all" })).toBeNull();
    await userEvent.clear(field);
    await userEvent.type(field, "sync 5");
    expect(screen.queryByRole("toolbar")).toBeNull();

    await userEvent.clear(field);
    await userEvent.type(field, "sync 1");
    await userEvent.click(screen.getByRole("button", { name: "Select all" }));
    await userEvent.click(screen.getByRole("button", { name: "Hide" }));
    const [{ targets }] = backend.setListVisibility.mock.calls[0];
    expect(targets.map(({ id }: { id: string }) => id).sort()).toEqual([
      "1",
      "10",
      "11",
    ]);
  });

  it("hands the keyboard to the opened meeting and back to its row", async () => {
    const meetings = ["First", "Second"].map((title) =>
      meetingSummary({ id: title, title, status: "completed" }),
    );
    backend.listMeetings.mockResolvedValue(meetings);
    backend.meetingDetail.mockResolvedValue(
      meetingDetailOf(meetings[1], ["Text."]),
    );
    renderPanel();
    (await screen.findByRole("button", { name: "Second" })).focus();
    await userEvent.keyboard("{Enter}");
    await screen.findByText("Text.");
    expect(document.activeElement?.textContent).toContain("August 12");
    await userEvent.click(screen.getByRole("button", { name: "Meetings" }));
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Second" }),
    );
  });

  it("takes the undo away with the page", async () => {
    backend.listMeetings.mockResolvedValue([
      meetingSummary({ id: "a", title: "First" }),
    ]);
    const view = renderPanel();
    await select("First");
    await userEvent.click(screen.getByRole("button", { name: "Hide" }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledOnce());
    const [, { id }] = mocks.toast.mock.calls[0];
    expect(id).toBeTruthy();
    view.unmount();
    expect(mocks.toast.dismiss).toHaveBeenCalledWith(id);
  });

  it("hides several meetings at once, with an undo", async () => {
    backend.listMeetings.mockResolvedValue([
      meetingSummary({ id: "a", title: "First" }),
      meetingSummary({ id: "b", title: "Second", status: "processing" }),
      meetingSummary({ id: "c", title: "Third" }),
    ]);
    renderPanel();
    await select("First");
    await select("Second");
    await userEvent.click(screen.getByRole("button", { name: "Hide" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "First" })).toBeNull(),
    );
    expect(backend.setListVisibility).toHaveBeenCalledWith({
      targets: [
        { kind: "meeting", id: "b" },
        { kind: "meeting", id: "a" },
      ],
      hidden: true,
    });
    // Hiding a running meeting leaves its work alone.
    expect(backend.cancelMeeting).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: /^Hidden/ }));
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    await select("First");
    expect(screen.getByRole("button", { name: "Restore" })).toBeTruthy();

    const [message, { action }] = mocks.toast.mock.calls[0];
    expect(message).toBe("2 meetings hidden");
    await act(async () => action.onClick());
    expect(backend.setListVisibility).toHaveBeenLastCalledWith(
      expect.objectContaining({ hidden: false }),
    );
  });

  it("hides one meeting from its own menu and reports a failure", async () => {
    backend.listMeetings.mockResolvedValue([
      meetingSummary({ id: "a", title: "Only one" }),
    ]);
    backend.setListVisibility.mockRejectedValue(new Error("disk is full"));
    renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "More actions for Only one" }),
    );
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Hide from list" }),
    );
    await waitFor(() =>
      expect(mocks.toast.error).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ description: "disk is full" }),
      ),
    );
    expect(screen.getByRole("button", { name: "Only one" })).toBeTruthy();
  });
});

describe("renaming and moving to the Trash", () => {
  const titles = () =>
    [...document.querySelectorAll("[data-meeting-open]")].map(
      (row) => row.textContent,
    );
  /** A backend whose files change with what it is asked for. */
  const keep = (...summaries: ReturnType<typeof meetingSummary>[]) => {
    let saved = summaries;
    backend.listMeetings.mockImplementation(async () => saved);
    backend.meetingDetail.mockImplementation(async (id: string) => {
      const found = saved.find((meeting) => meeting.id === id);
      if (!found) throw new Error("gone");
      return meetingDetailOf(found, ["Some words."]);
    });
    backend.renameMeeting.mockImplementation(
      async (id: string, title: string) => {
        saved = saved.map((meeting) =>
          meeting.id === id ? { ...meeting, title } : meeting,
        );
      },
    );
    const refuse = new Map<string, string>();
    backend.trashMeetings.mockImplementation(async (ids: string[]) => {
      const removed_ids = ids.filter((id) => !refuse.has(id));
      saved = saved.filter(({ id }) => !removed_ids.includes(id));
      return {
        removed_ids,
        failures: ids
          .filter((id) => refuse.has(id))
          .map((id) => ({ id, error: refuse.get(id) })),
      };
    });
    return refuse;
  };
  const three = () =>
    keep(
      meetingSummary({ id: "a", title: "Alpha", status: "completed" }),
      meetingSummary({ id: "b", title: "Beta", status: "completed" }),
      meetingSummary({ id: "c", title: "Gamma", status: "completed" }),
    );
  const menu = async (title: string, item: string) => {
    await userEvent.click(
      await screen.findByRole("button", { name: `More actions for ${title}` }),
    );
    await userEvent.click(screen.getByRole("menuitem", { name: item }));
  };

  it("renames from the row menu and keeps the name when the field is empty", async () => {
    three();
    renderPanel();
    await menu("Beta", "Rename…");
    const name = screen.getByRole<HTMLInputElement>("textbox", {
      name: "Name",
    });
    expect(name.value).toBe("Beta");
    await userEvent.clear(name);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(backend.renameMeeting).not.toHaveBeenCalled();

    await menu("Beta", "Rename…");
    // Typing replaces the old name.
    await userEvent.keyboard("Budget{Enter}");
    await waitFor(() => expect(titles()).toEqual(["Alpha", "Budget", "Gamma"]));
    expect(backend.renameMeeting).toHaveBeenCalledExactlyOnceWith(
      "b",
      "Budget",
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe("Budget"),
    );
  });

  it("renames the open meeting from its title and says why it could not", async () => {
    three();
    backend.renameMeeting.mockRejectedValueOnce("The disk is full.");
    renderPanel();
    await userEvent.click(await screen.findByRole("button", { name: "Alpha" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Rename meeting" }),
    );
    await userEvent.keyboard("Kickoff{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The disk is full.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Rename" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Kickoff",
    );
  });

  it("leaves Enter to the input method while a name is being composed", async () => {
    three();
    renderPanel();
    await menu("Beta", "Rename…");
    const name = screen.getByRole("textbox", { name: "Name" });
    fireEvent.change(name, { target: { value: "회의" } });
    const enter = { key: "Enter", keyCode: 229 };
    // A key that nobody prevents submits the form.
    expect(fireEvent.keyDown(name, enter)).toBe(false);
    expect(fireEvent.keyDown(name, { key: "Enter", keyCode: 13 })).toBe(true);
  });

  it("keeps the search in sight when only one meeting is left", async () => {
    keep(
      meetingSummary({ id: "a", title: "Alpha", status: "completed" }),
      meetingSummary({ id: "b", title: "Beta", status: "completed" }),
    );
    renderPanel();
    await screen.findByRole("button", { name: "Alpha" });
    const field = screen.getByLabelText<HTMLInputElement>("Search meetings");
    await userEvent.type(field, "Beta");
    await menu("Beta", "Move to Trash…");
    await userEvent.click(
      screen.getByRole("button", { name: "Move to Trash" }),
    );
    await waitFor(() => expect(titles()).toEqual([]));
    expect(field.isConnected && field.value).toBe("Beta");
    await userEvent.clear(field);
    await waitFor(() => expect(titles()).toEqual(["Alpha"]));
  });

  it("moves one meeting after it asked and goes on at the next row", async () => {
    three();
    renderPanel();
    await menu("Beta", "Move to Trash…");
    expect(backend.trashMeetings).not.toHaveBeenCalled();
    expect(
      screen.getByRole("alertdialog", { name: "Move “Beta” to Trash?" }),
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "Move to Trash" }),
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(backend.trashMeetings).toHaveBeenCalledExactlyOnceWith(["b"]);
    expect(titles()).toEqual(["Alpha", "Gamma"]);
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe("Gamma"),
    );
  });

  it("closes the open meeting when it is moved", async () => {
    three();
    renderPanel();
    await userEvent.click(await screen.findByRole("button", { name: "Gamma" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "More actions" }),
    );
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Move to Trash…" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Move to Trash" }),
    );
    await waitFor(() => expect(titles()).toEqual(["Alpha", "Beta"]));
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe("Beta"),
    );
    expect(meetingsPlace.detail).toBeNull();
  });

  it("says why a meeting that is worked on has to stay", async () => {
    for (const [status, reason] of [
      ["pending", "It waits to be transcribed. Cancel that first."],
      ["processing", "It is being transcribed. Cancel that first."],
    ] as const) {
      cleanup();
      keep(meetingSummary({ id: "a", title: "Alpha", status }));
      renderPanel();
      await menu("Alpha", "Move to Trash…");
      expect(screen.getByRole("alertdialog").textContent).toContain(reason);
      expect(
        screen.queryByRole("button", { name: "Move to Trash" }),
      ).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: "Close" }));
    }
    expect(backend.trashMeetings).not.toHaveBeenCalled();
  });

  it("moves what it can of a selection and shows what stayed and why", async () => {
    const refuse = keep(
      meetingSummary({ id: "a", title: "Alpha", status: "processing" }),
      meetingSummary({ id: "b", title: "Beta" }),
      meetingSummary({ id: "c", title: "Gamma" }),
    );
    refuse.set("c", "The file is in use.");
    renderPanel();
    for (const title of ["Alpha", "Beta", "Gamma"]) await select(title);
    await userEvent.click(
      screen.getByRole("button", { name: "Move selected meetings to Trash" }),
    );
    const dialog = screen.getByRole("alertdialog", {
      name: "Move 2 meetings to Trash?",
    });
    expect(
      within(dialog)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["AlphaIt is being transcribed. Cancel that first."]);

    await userEvent.click(
      screen.getByRole("button", { name: "Move to Trash" }),
    );
    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toBe("GammaThe file is in use.");
    expect(document.activeElement?.textContent).toBe("Close");
    expect(checked()).toEqual([]);
    refuse.clear();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(backend.trashMeetings.mock.calls).toEqual([[["b", "c"]], [["c"]]]);
    expect(titles()).toEqual(["Alpha"]);
  });
});

describe("a search that leads here", () => {
  const meetings = ["First", "Second"].map((title) =>
    meetingSummary({ id: title, title, status: "completed" }),
  );
  beforeEach(() => {
    backend.listMeetings.mockResolvedValue(meetings);
    backend.meetingDetail.mockImplementation(async (id: string) =>
      meetingDetailOf(
        meetings.find((meeting) => meeting.id === id)!,
        ["One word and another word."],
      ),
    );
  });

  it("opens the meeting where the words were said, also during a recording", async () => {
    backend.loadManualMeetingRecordingStatus.mockImplementation(async () =>
      recording({ state: "recording" }),
    );
    await leadToMeetings("Second", "word");
    const view = renderPanel();
    expect(screen.getByRole("heading", { name: "Second" })).toBeTruthy();
    expect(await screen.findByText("1 of 2")).toBeTruthy();
    await waitFor(() =>
      expect(backend.loadManualMeetingRecordingStatus).toHaveBeenCalled(),
    );
    await act(async () => {});
    expect(screen.getByRole("heading", { name: "Second" })).toBeTruthy();
    view.unmount();

    // The words are for the first visit only.
    backend.loadManualMeetingRecordingStatus.mockImplementation(async () =>
      recording(),
    );
    renderPanel();
    expect(await screen.findByRole("heading", { name: "Second" })).toBeTruthy();
    expect(screen.queryByRole("search")).toBeNull();
  });

  it("shows the list of the meetings that have the words", async () => {
    backend.searchSavedMeetings.mockResolvedValue(
      foundMeetings({ Second: "One word and another word." }),
    );
    await leadToMeetings(null, "another");
    renderPanel();
    expect(await screen.findByText("another")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe(
      "another",
    );
  });

  it("opens a meeting found by its title during a recording", async () => {
    backend.loadManualMeetingRecordingStatus.mockImplementation(async () =>
      recording({ state: "recording" }),
    );
    await leadToMeetings("Second", "");
    renderPanel();
    await screen.findByRole("button", { name: "More actions" });
    await act(async () => {});
    expect(screen.getByRole("heading", { name: "Second" })).toBeTruthy();
    expect(screen.queryByRole("search")).toBeNull();
  });

  it("comes back with the rows it had, and looks again in the hidden ones", async () => {
    backend.loadListVisibility.mockResolvedValue({
      ...nothingHidden,
      meetings: ["First"],
    });
    backend.searchSavedMeetings.mockResolvedValue(
      foundMeetings({ Second: "One word and another word." }),
    );
    await leadToMeetings(null, "another");
    const view = renderPanel();
    await screen.findByText("another");
    view.unmount();
    renderPanel();
    await screen.findByRole("button", { name: "Second" });
    expect(screen.queryByText("Searching…")).toBeNull();

    backend.searchSavedMeetings.mockReturnValue(new Promise(() => {}));
    await userEvent.click(screen.getByRole("button", { name: /hidden/i }));
    expect(screen.getByText("Searching…")).toBeTruthy();
  });

  it("finds a name whose letters came apart in the Finder", async () => {
    backend.listMeetings.mockResolvedValue([
      meetingSummary({ id: "k", title: "회의록", status: "completed" }),
    ]);
    backend.searchSavedMeetings.mockResolvedValue(foundMeetings({}));
    await leadToMeetings(null, "회의록".normalize("NFD"));
    renderPanel();
    expect(await screen.findByRole("button", { name: "회의록" })).toBeTruthy();
    await waitFor(() =>
      expect(backend.searchSavedMeetings).toHaveBeenCalledWith("회의록", {}),
    );
  });
});

describe("coming back to the page", () => {
  const meetings = Array.from({ length: 12 }, (_, index) =>
    meetingSummary({
      id: `${index}`,
      title: `Sync ${index}`,
      status: "completed",
    }),
  );
  const body = () =>
    document.querySelector<HTMLElement>("[data-slot=page-body]")!;
  const openMeeting = async (title: string) => {
    await userEvent.click(await screen.findByRole("button", { name: title }));
    await screen.findByText("Text.");
  };
  beforeEach(() => {
    backend.listMeetings.mockResolvedValue(meetings);
    backend.meetingDetail.mockImplementation(async (id: string) =>
      meetingDetailOf(meetings[Number(id)], ["Text."]),
    );
  });

  it("shows the list as it was", async () => {
    const view = renderPanel({ listRequest: 1 });
    await userEvent.type(
      await screen.findByRole("searchbox", { name: "Search meetings" }),
      "sync 1",
    );
    body().scrollTop = 120;
    view.unmount();

    renderPanel({ listRequest: 3 });
    expect((await screen.findByRole<HTMLInputElement>("searchbox")).value).toBe(
      "sync 1",
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(body().scrollTop).toBe(120);
  });

  it("shows the open meeting at the same place, without the list first", async () => {
    const view = renderPanel({ listRequest: 1 });
    await screen.findByRole("button", { name: "Sync 3" });
    body().scrollTop = 40;
    await openMeeting("Sync 3");
    body().scrollTop = 700;
    view.unmount();

    let sendDetail: (detail: MeetingDetail) => void = () => {};
    backend.meetingDetail.mockReturnValue(
      new Promise((resolve) => {
        sendDetail = resolve;
      }),
    );
    const again = renderPanel({ listRequest: 3 });
    expect(screen.queryByRole("heading", { name: "Meetings" })).toBeNull();
    expect(await screen.findByText("Text.")).toBeTruthy();
    expect(body().scrollTop).toBe(700);
    await act(async () =>
      sendDetail(meetingDetailOf(meetings[3], ["Text.", "More."])),
    );
    expect(screen.getByText("More.")).toBeTruthy();
    expect(body().scrollTop).toBe(700);

    // Its own item in the sidebar still leads to the list.
    again.rerender(panel({ listRequest: 4 }));
    expect(
      await screen.findByRole("heading", { name: "Meetings" }),
    ).toBeTruthy();
    expect(body().scrollTop).toBe(40);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Sync 3" }),
    );

    again.unmount();
    renderPanel({ listRequest: 6 });
    expect(await screen.findByRole("button", { name: "Sync 3" })).toBeTruthy();
    expect(screen.queryByText("Text.")).toBeNull();
  });

  it("shows a recording, and why one ended, before the place it was left at", async () => {
    for (const status of [
      recording({ state: "recording" }),
      recording({ generation: ++generation, stop_reason: "maximum_duration" }),
    ]) {
      backend.loadManualMeetingRecordingStatus.mockImplementation(async () =>
        recording(),
      );
      const view = renderPanel();
      await screen.findByRole("button", { name: "Sync 3" });
      body().scrollTop = 300;
      view.unmount();

      backend.loadManualMeetingRecordingStatus.mockImplementation(
        async () => status,
      );
      const again = renderPanel();
      await screen.findByRole("button", { name: "Sync 3" });
      await waitFor(() => expect(body().scrollTop).toBe(0));
      again.unmount();
    }
  });

  it("keeps the place once a recording was seen, until the next one", async () => {
    backend.loadManualMeetingRecordingStatus.mockImplementation(async () =>
      recording({ state: "recording" }),
    );
    let view = renderPanel();
    await openMeeting("Sync 3");
    await userEvent.keyboard("{Escape}");
    const row = await screen.findByRole("button", { name: "Sync 3" });
    expect(document.activeElement).toBe(row);
    body().scrollTop = 300;
    await openMeeting("Sync 3");
    await userEvent.keyboard("{Escape}");
    await screen.findByRole("button", { name: "Sync 3" });
    expect(body().scrollTop).toBe(300);
    view.unmount();

    view = renderPanel();
    await screen.findByRole("button", { name: "Stop and save" });
    await screen.findByRole("button", { name: "Sync 3" });
    expect(body().scrollTop).toBe(300);
    // A page that opens shows the panel in place, without an entrance.
    expect(document.querySelector("[data-entering]")).toBeNull();
    view.unmount();

    generation += 1;
    renderPanel();
    await screen.findByRole("button", { name: "Sync 3" });
    await waitFor(() => expect(body().scrollTop).toBe(0));
  });

  it("goes to the top again when the same start fails again", async () => {
    backend.startManualMeetingRecording.mockRejectedValue("No microphone.");
    renderPanel();
    await screen.findByRole("button", { name: "Sync 3" });
    for (let round = 0; round < 2; round += 1) {
      body().scrollTop = 300;
      await userEvent.click(
        screen.getByRole("button", { name: "Record meeting" }),
      );
      await waitFor(() => expect(body().scrollTop).toBe(0));
    }
  });

  it("keeps the header in place when a recording starts, and the keyboard near it", async () => {
    backend.startManualMeetingRecording.mockImplementation(async () => {
      const started = recording({ state: "recording" });
      backend.loadManualMeetingRecordingStatus.mockResolvedValue(started);
      return started;
    });
    renderPanel();
    await screen.findByRole("button", { name: "Sync 3" });
    const record = screen.getByRole("button", { name: "Record meeting" });
    record.focus();
    await userEvent.keyboard("{Enter}");
    const stop = await screen.findByRole("button", { name: "Stop and save" });
    // It still takes its room, so that no other button comes under the pointer.
    expect(record.isConnected).toBe(true);
    expect(record.hasAttribute("inert")).toBe(true);
    expect(screen.queryByRole("button", { name: "Record meeting" })).toBeNull();
    expect(stop.closest("[data-entering]")).toBeTruthy();
    expect(document.activeElement).toBe(body());
    await userEvent.tab();
    expect(document.activeElement).toBe(stop);
  });

  it("shows what was added to a running meeting meanwhile", async () => {
    const running = meetingSummary({
      id: "3",
      title: "Sync 3",
      status: "processing",
    });
    backend.meetingDetail.mockResolvedValue(meetingDetailOf(running, ["One."]));
    backend.isTauriRuntime.mockReturnValue(true);
    const view = renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Sync 3" }),
    );
    await screen.findByText("One.");
    view.unmount();

    backend.meetingDetail.mockResolvedValue(
      meetingDetailOf(running, ["One.", "Two."]),
    );
    handlers.clear();
    renderPanel();
    expect(await screen.findByText("Two.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    backend.meetingDetail.mockResolvedValue(
      meetingDetailOf(meetings[3], ["Three."]),
    );
    emit("meeting-finished", { id: "3", status: "completed", error: null });
    expect(await screen.findByText("Three.")).toBeTruthy();
  });

  it("shows the list when the meeting is gone", async () => {
    const view = renderPanel();
    await openMeeting("Sync 3");
    view.unmount();

    backend.meetingDetail.mockRejectedValue(new Error("no such meeting"));
    backend.listMeetings.mockResolvedValue(meetings.slice(0, 3));
    renderPanel();
    expect(await screen.findByRole("button", { name: "Sync 2" })).toBeTruthy();
    expect(mocks.toast.error).not.toHaveBeenCalled();
  });

  it("shows a recording that started meanwhile", async () => {
    const view = renderPanel();
    await openMeeting("Sync 3");
    view.unmount();

    backend.loadManualMeetingRecordingStatus.mockImplementation(async () =>
      recording({ state: "recording" }),
    );
    const again = renderPanel();
    expect(
      await screen.findByRole("button", { name: "Stop and save" }),
    ).toBeTruthy();

    // Another meeting can still be read while it goes on.
    await openMeeting("Sync 3");
    again.rerender(panel());
    expect(screen.getByText("Text.")).toBeTruthy();
  });
});

describe("starting transcriptions", () => {
  it("asks for the settings after an import and starts nothing by itself", async () => {
    const summary = meetingSummary({ id: "new", title: "Imported meeting" });
    backend.importMeetingRecording.mockResolvedValue(summary);
    backend.meetingDetail.mockResolvedValue(meetingDetailOf(summary));
    renderPanel({ selectedModelId: "soniox-realtime-v5" });

    await userEvent.click(
      await screen.findByRole("button", { name: "Import meeting" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Transcribe meeting")).toBeTruthy();
    expect(within(dialog).getByText("Imported meeting")).toBeTruthy();
    expect(backend.meetingDetail).toHaveBeenCalledWith("new");
    expect(backend.startMeetingTranscription).not.toHaveBeenCalled();
  });

  it("configures one meeting with its own model and language", async () => {
    const failed = meetingSummary({
      id: "f",
      title: "Failed review",
      status: "failed",
      language: "en",
    });
    backend.listMeetings.mockResolvedValue([failed]);
    backend.meetingDetail.mockResolvedValue(
      meetingDetailOf(failed, [], {
        transcription_request: {
          model_id: "openai-gpt-4o-transcribe-diarize",
          language: "en",
          streaming_enabled: false,
          speaker_separation_enabled: false,
        },
      }),
    );
    renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Failed review" }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Start over" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "More options" }));
    expect(
      screen
        .getByRole("switch", { name: "Speaker labels" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    await userEvent.click(screen.getByRole("switch", { name: "Streaming" }));
    await userEvent.click(screen.getByRole("combobox", { name: "Language" }));
    await userEvent.click(screen.getByRole("option", { name: "Korean" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Start transcription" }),
    );
    expect(backend.startMeetingTranscription).toHaveBeenCalledWith("f", {
      model_id: "openai-gpt-4o-transcribe-diarize",
      language: "ko",
      streaming_enabled: true,
      speaker_separation_enabled: true,
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("starts over from the list with the meeting's own settings", async () => {
    const failed = meetingSummary({
      id: "f",
      title: "Failed review",
      status: "failed",
      model_id: "soniox-async-v5",
    });
    backend.listMeetings.mockResolvedValue([failed]);
    backend.meetingDetail.mockRejectedValueOnce(new Error("disk is gone"));
    renderPanel({ transcriptionLanguageHints: ["en"] });
    const startOver = async () => {
      await userEvent.click(
        await screen.findByRole("button", {
          name: "More actions for Failed review",
        }),
      );
      await userEvent.click(
        screen.getByRole("menuitem", { name: "Start over…" }),
      );
    };
    await startOver();
    await waitFor(() =>
      expect(mocks.toast.error).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ description: "disk is gone" }),
      ),
    );
    expect(screen.queryByRole("dialog")).toBeNull();

    backend.meetingDetail.mockResolvedValue(
      meetingDetailOf(failed, [], {
        transcription_request: {
          model_id: "soniox-async-v5",
          language: "auto",
          language_hints: ["ko", "ja"],
          streaming_enabled: false,
          speaker_separation_enabled: false,
        },
      }),
    );
    await startOver();
    await userEvent.click(
      await screen.findByRole("button", { name: "Start transcription" }),
    );
    expect(backend.startMeetingTranscription).toHaveBeenCalledWith(
      "f",
      expect.objectContaining({
        model_id: "soniox-async-v5",
        language_hints: ["ko", "ja"],
      }),
    );
  });

  it("starts every selected meeting that can start, with one request", async () => {
    backend.listMeetings.mockResolvedValue([
      meetingSummary({ id: "recorded", title: "Recorded sync" }),
      meetingSummary({
        id: "failed",
        title: "Failed review",
        status: "failed",
      }),
      meetingSummary({ id: "done", title: "Finished", status: "completed" }),
    ]);
    renderPanel();
    await select("Finished");
    expect(screen.getByText("Already transcribed or running")).toBeTruthy();
    await select("Recorded sync");
    await select("Failed review");
    await userEvent.click(
      screen.getByRole("button", { name: "Transcribe 2 meetings" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Start 2 transcriptions" }),
    );

    await waitFor(() =>
      expect(backend.startMeetingTranscription).toHaveBeenCalledTimes(2),
    );
    const request = {
      model_id: "whisper-medium",
      language: "auto",
      streaming_enabled: false,
      speaker_separation_enabled: false,
    };
    expect(
      Object.fromEntries(backend.startMeetingTranscription.mock.calls),
    ).toEqual({ recorded: request, failed: request });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(checked()).toEqual([]);
  });

  it("keeps only the meetings that did not start selected", async () => {
    backend.listMeetings.mockResolvedValue([
      meetingSummary({ id: "a", title: "Starts" }),
      meetingSummary({ id: "b", title: "Fails", status: "failed" }),
    ]);
    backend.startMeetingTranscription.mockImplementation(async (id: string) => {
      if (id === "b") throw new Error("provider unavailable");
    });
    renderPanel();
    await select("Starts");
    await select("Fails");
    await userEvent.click(
      screen.getByRole("button", { name: "Transcribe 2 meetings" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Start 2 transcriptions" }),
    );

    const dialog = screen.getByRole("dialog");
    expect(
      await within(dialog).findByText(
        "Could not start 1 of 2 meetings. provider unavailable",
      ),
    ).toBeTruthy();
    // Trying again covers only the one that is left.
    expect(within(dialog).getByText("Start transcription")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(checked()).toEqual(["Fails"]));
  });

  it("submits selected meetings one after another", async () => {
    let resolveFirst: () => void = () => {};
    backend.listMeetings.mockResolvedValue([
      meetingSummary({
        id: "first",
        title: "First",
        created_at: "2026-08-12T02:00:00Z",
      }),
      meetingSummary({ id: "second", title: "Second" }),
    ]);
    backend.startMeetingTranscription.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveFirst = resolve;
      }),
    );
    renderPanel();
    await select("First");
    await select("Second");
    await userEvent.click(
      screen.getByRole("button", { name: "Transcribe 2 meetings" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Start 2 transcriptions" }),
    );
    const started = () =>
      backend.startMeetingTranscription.mock.calls.map(([id]) => id);
    expect(started()).toEqual(["first"]);
    resolveFirst();
    await waitFor(() => expect(started()).toEqual(["first", "second"]));
  });
});

describe("running transcriptions", () => {
  const running = meetingSummary({
    id: "run",
    title: "In-flight planning",
    status: "processing",
    progress: {
      phase: "transcribing",
      segments_total: 10,
      segments_done: 1,
      processed_ms: 180_000,
      elapsed_ms: 60_000,
    },
  });
  const progress = (overrides = {}) => ({
    id: "run",
    status: "processing",
    phase: "transcribing",
    segments_total: 10,
    segments_done: 2,
    processed_ms: 360_000,
    duration_ms: 1_800_000,
    elapsed_ms: 120_000,
    eta_ms: 480_000,
    ...overrides,
  });

  beforeEach(() => {
    backend.isTauriRuntime.mockReturnValue(true);
    backend.listMeetings.mockResolvedValue([running]);
  });
  const ready = () =>
    waitFor(() => expect(handlers.has("meeting-finished")).toBe(true));

  it("shows live progress and the newest text in the list", async () => {
    renderPanel();
    await screen.findByRole("button", { name: "In-flight planning" });
    expect(screen.getByText(/part 2 of 10/)).toBeTruthy();
    emit("meeting-progress", progress());
    emit("meeting-segment-committed", {
      id: "run",
      index: 1,
      start_ms: 0,
      end_ms: 1,
      text: " We agreed on Thursday. ",
    });
    expect(
      screen.getByText("Transcribing · part 3 of 10 · about 8 min left"),
    ).toBeTruthy();
    expect(screen.getByText("20%")).toBeTruthy();
    expect(screen.getByText("We agreed on Thursday.")).toBeTruthy();
  });

  it("adds each finished part to the open meeting, then the final text", async () => {
    let saved = meetingDetailOf(running, ["Opening."]);
    backend.meetingDetail.mockImplementation(async () => saved);
    renderPanel();
    await ready();
    await userEvent.click(
      await screen.findByRole("button", { name: "In-flight planning" }),
    );
    expect(await screen.findByText("Opening.")).toBeTruthy();

    saved = meetingDetailOf(running, ["Opening.", "Second part."]);
    emit("meeting-segment-committed", {
      id: "run",
      index: 1,
      start_ms: 60_000,
      end_ms: 120_000,
      text: "Second part.",
    });
    expect(await screen.findAllByText("Second part.")).toHaveLength(1);

    saved = meetingDetailOf({ ...running, status: "completed" }, [
      "Opening.",
      "Second part.",
      "Closing.",
    ]);
    emit("meeting-finished", { id: "run", status: "completed", error: null });
    expect(await screen.findByText("Closing.")).toBeTruthy();
    expect(screen.queryByRole("log")).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  it("keeps the meeting opened last when an older one loads later", async () => {
    const slow = meetingSummary({
      id: "slow",
      title: "Slow",
      status: "completed",
    });
    const fast = meetingSummary({
      id: "fast",
      title: "Fast",
      status: "completed",
    });
    let resolveSlow: (detail: MeetingDetail) => void = () => {};
    backend.listMeetings.mockResolvedValue([slow, fast]);
    backend.meetingDetail.mockImplementation((id: string) =>
      id === "slow"
        ? new Promise((resolve) => {
            resolveSlow = resolve;
          })
        : Promise.resolve(meetingDetailOf(fast, ["Fast text."])),
    );
    renderPanel();
    await userEvent.click(await screen.findByRole("button", { name: "Slow" }));
    await userEvent.click(screen.getByRole("button", { name: "Fast" }));
    expect(await screen.findByText("Fast text.")).toBeTruthy();
    await act(async () => resolveSlow(meetingDetailOf(slow, ["Slow text."])));
    expect(screen.getByText("Fast text.")).toBeTruthy();
    expect(screen.queryByText("Slow text.")).toBeNull();
  });

  it("does not come back to a meeting that was closed while it reloaded", async () => {
    let resolveReload: (detail: MeetingDetail) => void = () => {};
    backend.meetingDetail
      .mockResolvedValueOnce(meetingDetailOf(running, ["Opening."]))
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveReload = resolve;
        }),
      );
    renderPanel();
    await ready();
    await userEvent.click(
      await screen.findByRole("button", { name: "In-flight planning" }),
    );
    await screen.findByText("Opening.");
    emit("meeting-finished", { id: "run", status: "completed", error: null });
    await userEvent.click(screen.getByRole("button", { name: "Meetings" }));
    await act(async () => resolveReload(meetingDetailOf(running, ["Late."])));
    expect(screen.getByRole("heading", { name: "Meetings" })).toBeTruthy();
    expect(screen.queryByText("Late.")).toBeNull();
  });

  it("says that it is canceling until the current part is done", async () => {
    renderPanel();
    await ready();
    const cancel = await screen.findByRole("button", {
      name: "Cancel In-flight planning",
    });
    await userEvent.click(cancel);
    expect(backend.cancelMeeting).toHaveBeenCalledWith("run");
    expect(screen.getByText(/^Canceling/)).toBeTruthy();

    backend.listMeetings.mockResolvedValue([
      { ...running, status: "canceled" },
    ]);
    emit("meeting-finished", { id: "run", status: "canceled", error: null });
    expect(await screen.findByText("Canceled")).toBeTruthy();
    expect(screen.queryByText("In progress")).toBeNull();
  });

  it("queues a resumed meeting at once and follows its progress", async () => {
    const failed = { ...running, status: "failed" as const, error: "Timeout" };
    backend.listMeetings.mockResolvedValue([failed]);
    backend.meetingDetail.mockResolvedValue(
      meetingDetailOf(failed, ["Saved."]),
    );
    // The worker has not written the new status yet.
    backend.resumeMeeting.mockResolvedValue(failed);
    renderPanel();
    await ready();
    await userEvent.click(
      await screen.findByRole("button", { name: "In-flight planning" }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Resume" }),
    );
    expect(await screen.findByText("Waiting")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
    emit("meeting-progress", progress());
    expect(screen.getByText("Transcribing")).toBeTruthy();
  });

  it("explains that only one meeting runs at a time", async () => {
    backend.listMeetings.mockResolvedValue([
      running,
      meetingSummary({ id: "f", title: "Failed", status: "failed" }),
    ]);
    renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Resume Failed" }),
    );
    expect(backend.resumeMeeting).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(
      "Another meeting is being transcribed",
      { description: "Resume this one when “In-flight planning” is done." },
    );
  });

  it("resumes next to a meeting that only waits", async () => {
    backend.listMeetings.mockResolvedValue([
      { ...running, status: "pending" },
      meetingSummary({ id: "f", title: "Failed", status: "failed" }),
    ]);
    backend.resumeMeeting.mockResolvedValue({ status: "pending" });
    renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Resume Failed" }),
    );
    expect(backend.resumeMeeting).toHaveBeenCalledWith("f");
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it("releases every listener, even one that arrives after it left", async () => {
    const view = renderPanel();
    await ready();
    await waitFor(() =>
      expect(handlers.has("manual-meeting-recording-state")).toBe(true),
    );
    view.unmount();
    expect(unlisten).toHaveBeenCalledTimes(4);

    const late: Array<() => void> = [];
    mocks.listen.mockImplementation(
      () => new Promise((resolve) => late.push(() => resolve(unlisten))),
    );
    unlisten.mockClear();
    const second = renderPanel();
    await waitFor(() => expect(late).toHaveLength(2));
    second.unmount();
    for (let index = 0; index < late.length; index += 1) {
      late[index]();
      await act(async () => {});
    }
    expect(unlisten).toHaveBeenCalledTimes(4);
  });
});

describe("reports on meetings", () => {
  const sync = meetingSummary({
    id: "sync",
    title: "Design sync",
    status: "completed",
  });
  const call = meetingSummary({
    id: "call",
    title: "Zoom",
    status: "recorded",
  });
  const report = (
    overrides: Partial<LlmReportRunSnapshot> = {},
  ): LlmReportRunSnapshot => ({
    run_id: "run-1",
    parent_run_id: null,
    revision: 1,
    status: "running",
    stage: "generating",
    kind: "summary",
    created_at: "2026-08-12T02:00:00Z",
    updated_at: "2026-08-12T02:00:00Z",
    started_at: "2026-08-12T02:00:00Z",
    finished_at: null,
    iteration: 1,
    max_iterations: 3,
    message: "Drafting report",
    detail: null,
    error: null,
    progress: [],
    model: "z-ai/glm-5.2",
    selected_count: 2,
    date_range: "2026-08-12",
    report_id: null,
    report_path: null,
    completion_reason: null,
    success_criteria_met: null,
    quality_feedback: null,
    usage: null,
    meeting: { id: "sync", title: "Design sync" },
    ...overrides,
  });
  const finished = (overrides: Partial<LlmReportRunSnapshot> = {}) =>
    report({
      revision: 9,
      status: "completed",
      finished_at: new Date().toISOString(),
      report_id: "r",
      ...overrides,
    });
  const longAgo = { run_id: "old", finished_at: "2026-08-12T02:05:00Z" };
  const reports = {
    blockers: { summary: null, detailed_report: null } as {
      summary: string | null;
      detailed_report: string | null;
    },
    onOpen: vi.fn(),
    onOpenSettings: vi.fn(),
  };
  const button = (name: string) => screen.getByRole("button", { name });
  const openSync = async () =>
    userEvent.click(await screen.findByRole("button", { name: "Design sync" }));
  const openMenu = async (name: string) =>
    userEvent.click(await screen.findByRole("button", { name }));

  beforeEach(() => {
    reports.onOpen.mockReset();
    reports.onOpenSettings.mockReset();
    backend.listMeetings.mockResolvedValue([sync, call]);
    backend.meetingDetail.mockImplementation(async (id: string) =>
      id === "sync"
        ? meetingDetailOf(sync, ["We ship on Monday.", "Agreed."])
        : meetingDetailOf(call),
    );
    backend.startLlmReport.mockImplementation(async ({ kind }) => {
      const run = report({ kind });
      publishRun(run);
      return run;
    });
  });

  it("summarizes the open meeting and leads to the result", async () => {
    renderPanel({ reports });
    await openSync();
    await userEvent.click(button("Summarize"));

    const [{ kind, transcripts }] = backend.startLlmReport.mock.calls[0];
    expect(kind).toBe("summary");
    expect(
      transcripts.map((entry: { text: string; source_label: string }) => [
        entry.source_label,
        entry.text,
      ]),
    ).toEqual([
      ["Design sync", "[0:00] We ship on Monday."],
      [null, "[1:00] Agreed."],
    ]);
    expect(screen.getByText("Summary in progress")).toBeTruthy();
    // A second press while it runs starts nothing, and keeps the focus.
    await userEvent.click(button("Summarize"));
    expect(backend.startLlmReport).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(button("Summarize"));

    publishRun(finished());
    expect(screen.getByText("Summary is ready")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Summarize" })).toBeNull();
    // One button for it, in the header.
    await userEvent.click(button("Open summary"));
    expect(reports.onOpen).toHaveBeenCalledWith("run-1");
    await userEvent.click(button("Dismiss: Summary is ready"));
    expect(screen.queryByText("Summary is ready")).toBeNull();
    expect(button("Open summary")).toBeTruthy();
  });

  it("opens the summary and the detailed report of an earlier day", async () => {
    backend.listLlmReportRuns.mockResolvedValue([
      finished({ ...longAgo, created_at: "2026-08-11T04:00:00Z" }),
      finished({
        ...longAgo,
        run_id: "older",
        created_at: "2026-08-11T03:00:00Z",
      }),
      finished({ ...longAgo, run_id: "detailed", kind: "detailed_report" }),
      finished({ run_id: "elsewhere", meeting: { id: "x", title: "X" } }),
      finished({ run_id: "days", meeting: null }),
    ]);
    renderPanel({ reports });
    const row = (await screen.findByText("Design sync")).closest("li");
    await waitFor(() => expect(row?.textContent).toMatch(/min · Summary$/));
    expect(screen.getByText("Zoom").closest("li")?.textContent).not.toContain(
      "Summary",
    );
    await openMenu("More actions for Design sync");
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Open summary" }),
    );
    expect(reports.onOpen).toHaveBeenLastCalledWith("old");

    await openSync();
    await userEvent.click(
      await screen.findByRole("button", { name: "Open summary" }),
    );
    expect(reports.onOpen).toHaveBeenCalledTimes(2);
    // It is no news any more.
    expect(screen.queryByText("Summary is ready")).toBeNull();
    await openMenu("More actions");
    expect(screen.queryByRole("menuitem", { name: "Open summary" })).toBeNull();
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Open detailed report" }),
    );
    expect(reports.onOpen).toHaveBeenLastCalledWith("detailed");
    await openMenu("More actions");
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Summarize again" }),
    );
    expect(backend.startLlmReport.mock.calls[0][0].kind).toBe("summary");
    // The one that exists can still be opened meanwhile.
    expect(await screen.findByText("Summary in progress")).toBeTruthy();
    await userEvent.click(button("Open summary"));
    expect(reports.onOpen).toHaveBeenLastCalledWith("old");
  });

  it("starts from a row, on the meeting that then shows its progress", async () => {
    renderPanel({ reports });
    await openMenu("More actions for Design sync");
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Create detailed report" }),
    );
    expect(await screen.findByText("Detailed report in progress")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Design sync" })).toBeTruthy();
    expect(backend.startLlmReport.mock.calls[0][0].kind).toBe(
      "detailed_report",
    );
  });

  it("offers reports only for a finished meeting with text", async () => {
    renderPanel({ reports });
    await openMenu("More actions for Zoom");
    expect(screen.queryByRole("menuitem", { name: "Summarize" })).toBeNull();
    await userEvent.keyboard("{Escape}");

    backend.meetingDetail.mockResolvedValue(meetingDetailOf(sync));
    await openSync();
    expect(await screen.findByText("No speech found")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Summarize" })).toBeNull();
  });

  it("says where to set up a provider before anything starts", async () => {
    const reason = "Add an OpenRouter API key in Settings › Integrations";
    renderPanel({
      reports: {
        ...reports,
        blockers: { summary: reason, detailed_report: null },
      },
    });
    await openSync();
    expect(screen.queryByText(`${reason}.`)).toBeNull();
    await userEvent.click(button("Summarize"));
    expect(screen.getByText(`${reason}.`)).toBeTruthy();
    expect(backend.startLlmReport).not.toHaveBeenCalled();
    await userEvent.click(button("Open settings"));
    expect(reports.onOpenSettings).toHaveBeenCalled();
  });

  it("waits in line behind another report, and can be canceled", async () => {
    backend.listLlmReportRuns.mockResolvedValue([
      report({ run_id: "other", meeting: null }),
    ]);
    backend.startLlmReport.mockImplementation(async ({ kind }) => {
      const run = report({ kind, status: "queued", stage: null });
      publishRun(run);
      return run;
    });
    backend.cancelLlmReport.mockResolvedValue({});
    renderPanel({ reports });
    await openSync();
    expect(screen.queryByText("Summary in progress")).toBeNull();
    await userEvent.click(button("Summarize"));
    expect(await screen.findByText("Summary is waiting")).toBeTruthy();
    await openMenu("More actions");
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Create detailed report" }),
    );
    expect(backend.startLlmReport).toHaveBeenCalledTimes(2);

    publishRun(report({ status: "queued", stage: null, revision: 2 }));
    await userEvent.click(button("Cancel"));
    expect(backend.cancelLlmReport).toHaveBeenCalledWith("run-1");
    publishRun(report({ status: "cancelled", revision: 3 }));
    expect(screen.queryByText(/^Summary/)).toBeNull();
    expect(button("Summarize").getAttribute("aria-disabled")).toBe("false");
  });

  it("summarizes the chosen meetings that have no summary yet", async () => {
    const more = ["a", "b", "c"].map((id) =>
      meetingSummary({ id, title: id.toUpperCase(), status: "completed" }),
    );
    backend.listMeetings.mockResolvedValue([...more, sync, call]);
    backend.listLlmReportRuns.mockResolvedValue([finished(longAgo)]);
    backend.meetingDetail.mockImplementation(async (id: string) => {
      if (id === "c") throw new Error("The disk is gone");
      return meetingDetailOf(
        more.find((meeting) => meeting.id === id) ?? sync,
        id === "b" ? [] : ["Text."],
      );
    });
    let number = 0;
    backend.startLlmReport.mockImplementation(async ({ meeting }) => {
      number += 1;
      const run = report({
        run_id: `run-${number}`,
        status: number === 1 ? "running" : "queued",
        meeting,
      });
      publishRun(run);
      return run;
    });
    renderPanel({ reports });
    await select("Zoom");
    expect(screen.queryByRole("button", { name: /^Summarize/ })).toBeNull();
    await select("Zoom");
    for (const title of ["Design sync", "C", "B", "A"]) await select(title);
    await userEvent.click(button("Summarize 3 meetings"));

    await waitFor(() => expect(mocks.toast).toHaveBeenCalledOnce());
    const [message, { description, action }] = mocks.toast.mock.calls[0];
    expect(message).toBe("1 summary started");
    expect(description).toBe(
      "1 meeting has no speech. 1 meeting could not be summarized. The disk is gone",
    );
    action.onClick();
    expect(reports.onOpen).toHaveBeenCalledWith();
    expect(checked()).toEqual(["C"]);
    expect(screen.getByText("A").closest("li")?.textContent).toContain(
      "Writing summary",
    );

    await select("C");
    await select("Design sync");
    // One that is being written is not asked for twice.
    await select("A");
    await userEvent.click(button("Summarize 1 meeting again"));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledTimes(2));
    expect(mocks.toast.mock.calls[1][0]).toBe("1 summary started");
    expect(checked()).toEqual([]);
    expect(
      screen.getByText("Design sync").closest("li")?.textContent,
    ).toContain("Summary waiting");
  });

  it("says that several summaries need a provider first", async () => {
    renderPanel({
      reports: {
        ...reports,
        blockers: { summary: "Add a key", detailed_report: null },
      },
    });
    await select("Design sync");
    await userEvent.click(button("Summarize 1 meeting"));
    const [message, { description, action }] = mocks.toast.error.mock.calls[0];
    expect([message, description]).toEqual([
      "No provider is set up for summaries",
      "Add a key.",
    ]);
    action.onClick();
    expect(reports.onOpenSettings).toHaveBeenCalled();
    expect(backend.startLlmReport).not.toHaveBeenCalled();
    expect(checked()).toEqual(["Design sync"]);
  });

  it("shows a failed start and a failed run until they are dismissed", async () => {
    backend.startLlmReport.mockRejectedValueOnce("The disk is full");
    renderPanel({ reports });
    await openSync();
    await userEvent.click(button("Summarize"));
    expect(screen.getByRole("alert").textContent).toBe(
      "Could not start the report",
    );
    expect(screen.getByText("The disk is full")).toBeTruthy();

    await userEvent.click(button("Summarize"));
    expect(screen.queryByText("The disk is full")).toBeNull();
    publishRun(finished({ status: "failed", error: "OpenRouter: HTTP 402" }));
    expect(screen.getByText("OpenRouter: HTTP 402")).toBeTruthy();
    await userEvent.click(button("Dismiss: Summary failed"));
    expect(screen.queryByText("Summary failed")).toBeNull();
  });

  it("still knows the report of a meeting after the page was left", async () => {
    renderPanel({ reports });
    await openSync();
    await userEvent.click(button("Summarize"));
    publishRun(finished());
    cleanup();
    backend.listLlmReportRuns.mockReturnValue(new Promise(() => {}));
    renderPanel({ reports });
    // Before the runs are listed, so that the button does not change its name.
    await screen.findByText("We ship on Monday.");
    expect(button("Open summary")).toBeTruthy();
  });
});
