// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  meetingDetailOf,
  meetingSummary,
} from "@/components/meetings/test-meetings";
import type { PrimaryRoute } from "@/lib/navigation";
import type { LlmReportRunSnapshot, MeetingFinishedPayload } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  listen: vi.fn(),
  meetingDetail: vi.fn(),
  subscribe: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/tauri-client", () => ({
  isTauriRuntime: () => true,
  meetingDetail: mocks.meetingDetail,
  subscribeLlmReportRuns: mocks.subscribe,
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: mocks.listen }));
vi.mock("sonner", () => ({ toast: mocks.toast }));

import { meetingsPlace } from "@/components/MeetingTranscriptionPanel";
import { reportsPlace } from "@/components/ReportHistoryPanel";
import { useFinishedNotices } from "./use-finished-notices";

const sync = meetingSummary({ id: "sync", title: "Weekly design sync" });

let handlers: Map<string, (event: { payload: unknown }) => void>;
let publish: (run: LlmReportRunSnapshot) => void;
const unlisten = vi.fn();
const onOpenMeeting = vi.fn();
const onOpenReport = vi.fn();

const works = (id: string) =>
  handlers.get("meeting-progress")?.({ payload: { id, status: "processing" } });
const ends = async (id: string, status: MeetingFinishedPayload["status"]) => {
  handlers.get("meeting-finished")?.({ payload: { id, status, error: null } });
  await act(async () => {});
};

const run = (overrides: Partial<LlmReportRunSnapshot> = {}) =>
  ({
    run_id: "run-1",
    status: "running",
    kind: "summary",
    date_range: "2026-08-12",
    error: null,
    meeting: { id: "sync", title: "Weekly design sync" },
    ...overrides,
  }) as LlmReportRunSnapshot;

async function watch(route: PrimaryRoute = "capture") {
  const view = renderHook(
    (props: { route: PrimaryRoute; transcriptsKey?: number }) =>
      useFinishedNotices({ ...props, onOpenMeeting, onOpenReport }),
    {
      initialProps: { route } as {
        route: PrimaryRoute;
        transcriptsKey?: number;
      },
    },
  );
  await waitFor(() => expect(handlers.has("meeting-finished")).toBe(true));
  return view;
}

function show(html: string) {
  document.body.innerHTML = html;
}

const place = { ...meetingsPlace };
beforeEach(() => {
  // A period of another year has the year in its name.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T12:00:00") });
  handlers = new Map();
  for (const mock of [
    unlisten,
    onOpenMeeting,
    onOpenReport,
    mocks.toast.success,
    mocks.toast.error,
  ]) {
    mock.mockReset();
  }
  mocks.listen.mockImplementation(async (name, handler) => {
    handlers.set(name, handler);
    return unlisten;
  });
  mocks.subscribe.mockImplementation(async (onRun) => {
    publish = onRun;
    return unlisten;
  });
  mocks.meetingDetail.mockResolvedValue(meetingDetailOf(sync));
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  show("");
  Object.assign(meetingsPlace, place);
  Object.assign(reportsPlace, { openKey: null, entry: null });
});

describe("a meeting that is transcribed", () => {
  it("is announced once, with the way to it", async () => {
    await watch();
    works("sync");
    works("sync");
    await ends("sync", "completed");
    await ends("sync", "completed");

    expect(mocks.toast.success).toHaveBeenCalledOnce();
    const [title, { action }] = mocks.toast.success.mock.calls[0];
    expect(title).toBe("Weekly design sync is transcribed");
    action.onClick();
    expect(onOpenMeeting).toHaveBeenCalledWith("sync");

    // Transcribed again, it is news again.
    works("sync");
    await ends("sync", "failed");
    expect(mocks.toast.error.mock.calls[0][0]).toBe(
      "Weekly design sync could not be transcribed",
    );
  });

  it("is not announced when canceled or when it ended before the start", async () => {
    await watch();
    // What a quit interrupted is reported at the next start.
    await ends("sync", "failed");
    works("sync");
    await ends("sync", "canceled");
    expect(mocks.toast.success).not.toHaveBeenCalled();
    expect(mocks.toast.error).not.toHaveBeenCalled();
  });

  it("is not announced where it can be seen", async () => {
    const view = await watch("meetings");
    const finish = async () => {
      works("sync");
      await ends("sync", "completed");
      return mocks.toast.success.mock.calls.length;
    };
    show('<button data-meeting-open="sync"></button>');
    expect(await finish(), "its row").toBe(0);
    show('<button data-meeting-open="other"></button>');
    expect(await finish(), "a list without it").toBe(1);
    meetingsPlace.detail = meetingDetailOf(sync);
    expect(await finish(), "open").toBe(1);
    meetingsPlace.detail = meetingDetailOf({ ...sync, id: "other" });
    expect(await finish(), "another one open").toBe(2);
    // The page keeps its meeting while another page is shown.
    meetingsPlace.detail = meetingDetailOf(sync);
    view.rerender({ route: "reports" });
    expect(await finish(), "another page").toBe(3);
  });
});

describe("a report that ends", () => {
  const end = (overrides: Partial<LlmReportRunSnapshot> = {}) => {
    publish(run(overrides));
    publish(run({ status: "completed", ...overrides }));
  };

  it("is announced once, with the way to it", async () => {
    await watch();
    publish(run({ status: "queued" }));
    end();
    publish(run({ status: "completed" }));

    expect(mocks.toast.success).toHaveBeenCalledOnce();
    const [title, { action }] = mocks.toast.success.mock.calls[0];
    expect(title).toBe("Summary of Weekly design sync is ready");
    action.onClick();
    expect(onOpenReport).toHaveBeenCalledWith("run-1");

    publish(run({ kind: "detailed_report", meeting: null }));
    publish(
      run({
        kind: "detailed_report",
        meeting: null,
        status: "failed",
        error: "OpenRouter returned HTTP 402",
      }),
    );
    expect(mocks.toast.error).toHaveBeenCalledWith(
      "Detailed report of Aug 12 could not be written",
      expect.objectContaining({
        description: "The OpenRouter account is out of credits.",
      }),
    );
  });

  it("is not announced when canceled or when it ended before the start", async () => {
    await watch();
    publish(run({ status: "failed" }));
    publish(run());
    publish(run({ status: "cancelled" }));
    expect(mocks.toast.success).not.toHaveBeenCalled();
    expect(mocks.toast.error).not.toHaveBeenCalled();
  });

  it("is not announced where it can be seen", async () => {
    const view = await watch("reports");
    const count = () => mocks.toast.success.mock.calls.length;
    show('<li data-slot="report-row" data-key="run:run-1"></li>');
    end();
    expect(count(), "its row").toBe(0);
    show("");
    end();
    expect(count(), "a list without it").toBe(1);
    const open = run();
    reportsPlace.entry = {
      key: "run:run-1",
      kind: "summary",
      createdAt: "",
      run: open,
      report: null,
      sourceRun: open,
    };
    end();
    expect(count(), "open").toBe(1);
    end({ run_id: "run-2" });
    expect(count(), "another one open").toBe(2);

    view.rerender({ route: "meetings" });
    end();
    expect(count(), "the list of meetings").toBe(3);
    meetingsPlace.detail = meetingDetailOf(sync);
    end();
    expect(count(), "its meeting open").toBe(3);
    end({ meeting: null });
    expect(count(), "a meeting open that it is not about").toBe(4);
  });

  it("leaves a report that Transcripts started to that page", async () => {
    const view = await watch("transcripts");
    const count = () => mocks.toast.success.mock.calls.length;
    const about = { meeting: null };
    end(about);
    expect(count()).toBe(0);

    publish(run(about));
    view.rerender({ route: "capture" });
    view.rerender({ route: "transcripts" });
    publish(run({ ...about, status: "completed" }));
    expect(count(), "the page was left").toBe(1);

    publish(run(about));
    view.rerender({ route: "transcripts", transcriptsKey: 2 });
    publish(run({ ...about, status: "completed" }));
    expect(count(), "the page was opened anew").toBe(2);
  });
});

it("releases every listener, even one that arrives after it left", async () => {
  const view = await watch();
  view.unmount();
  expect(unlisten).toHaveBeenCalledTimes(4);

  unlisten.mockClear();
  const late: Array<() => void> = [];
  mocks.listen.mockImplementation(
    () => new Promise((resolve) => late.push(() => resolve(unlisten))),
  );
  const second = renderHook(() =>
    useFinishedNotices({ route: "capture", onOpenMeeting, onOpenReport }),
  );
  await waitFor(() => expect(late).toHaveLength(1));
  second.unmount();
  for (let index = 0; index < late.length; index += 1) {
    late[index]();
    await act(async () => {});
  }
  expect(unlisten).toHaveBeenCalledTimes(4);
});
