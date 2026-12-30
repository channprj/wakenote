import { describe, expect, it } from "vitest";
import {
  type ActivityFilters,
  activityKindForJob,
  activitySections,
  activitySummary,
  canRetry,
  canSkip,
  DEFAULT_ACTIVITY_FILTERS,
  filterActivityJobs,
  groupActivityByDay,
  nearestDay,
  pageOf,
  preferredReprocessingModelId,
  processNextBlocker,
  recordingTime,
  reprocessingModels,
  sortActivityJobs,
  transcriptForJob,
} from "./activity-queue";
import type { ModelDescriptor, QueueJob, QueueJobStatus } from "./types";

const TODAY = "2026-08-04";

function job(
  id: number,
  status: QueueJobStatus,
  patch: Partial<QueueJob> = {},
): QueueJob {
  return {
    id,
    audio_path: `/recordings/20260804/${String(id).padStart(6, "0")}.wav`,
    model_id: "m",
    status,
    ...patch,
  };
}

const ids = (jobs: QueueJob[]) => jobs.map((item) => item.id);
const filter = (jobs: QueueJob[], patch: Partial<ActivityFilters>) =>
  ids(filterActivityJobs(jobs, { ...DEFAULT_ACTIVITY_FILTERS, ...patch }));

function model(
  id: string,
  status: ModelDescriptor["status"],
  contexts: ModelDescriptor["capabilities"]["selectable_contexts"] = ["file"],
): ModelDescriptor {
  return {
    id,
    display_name: id,
    engine: "test",
    provider_runtime: "test",
    size_mb: 1,
    languages: ["en"],
    speed_score: 1,
    accuracy_score: 1,
    offline: true,
    status,
    capabilities: {
      file_transcription: contexts.includes("file"),
      realtime: contexts.includes("realtime"),
      streaming: "unsupported",
      diarization: false,
      cost_reporting: "none",
      maximum_request_bytes: null,
      selectable_contexts: contexts,
    },
  };
}

const warning: QueueJob["issue"] = {
  severity: "warning",
  code: "low_confidence",
  message: "Low-confidence transcript",
};

describe("sections", () => {
  const jobs = [
    job(1, "completed"),
    job(2, "pending"),
    job(3, "failed"),
    job(4, "running"),
    job(5, "completed", { issue: warning }),
    job(6, "failed", { is_read: true }),
    job(7, "skipped"),
    job(8, "cancelled"),
    job(9, "pending"),
  ];

  it("puts every job in exactly one place, running before waiting", () => {
    const sections = activitySections(
      jobs,
      DEFAULT_ACTIVITY_FILTERS,
      "newest",
      TODAY,
    );
    expect(ids(sections.attention)).toEqual([5, 3]);
    expect(ids(sections.active)).toEqual([4, 2, 9]);
    expect(ids(sections.history)).toEqual([8, 7, 6, 1]);
  });

  it("keeps the processing order of waiting jobs when history is reversed", () => {
    const sections = activitySections(
      jobs,
      DEFAULT_ACTIVITY_FILTERS,
      "oldest",
      TODAY,
    );
    expect(ids(sections.active)).toEqual([4, 2, 9]);
    expect(ids(sections.history)).toEqual([1, 6, 7, 8]);
  });

  it("filters by status, outcome, type, and model together", () => {
    expect(filter(jobs, { status: "issues" })).toEqual([3, 5, 6, 7, 8]);
    expect(filter(jobs, { status: "resolved" })).toEqual([6]);
    expect(filter(jobs, { status: "hide_successful" })).not.toContain(1);
    expect(filter(jobs, { status: "failed" })).toEqual([3, 6]);
    const mixed = [
      job(1, "failed", { model_id: "openai", activity_kind: "dictation" }),
      job(2, "failed", {
        model_id: "openai",
        activity_kind: "live_transcription",
      }),
      job(3, "failed", { model_id: "local", activity_kind: "dictation" }),
    ];
    expect(
      filter(mixed, { modelId: "openai", kind: "dictation", status: "failed" }),
    ).toEqual([1]);
  });

  it("says in one line what waits and what needs the person", () => {
    const summary = (list: QueueJob[]) =>
      activitySummary({
        jobs: list,
        pending_count: list.filter((item) => item.status === "pending").length,
        running_count: list.filter((item) => item.status === "running").length,
      });
    expect(summary(jobs)).toBe("2 waiting · 2 need attention");
    expect(summary([job(1, "running")])).toBe("1 running");
    expect(summary([job(1, "failed")])).toBe("1 needs attention");
    expect(summary([job(1, "completed")])).toBe("");
  });
});

describe("order, days, and pages", () => {
  it("reads the day and clock from both file name styles", () => {
    const at = (audio_path: string) =>
      recordingTime(job(1, "completed", { audio_path }));
    expect(at("/save/20260803/010203.wav")).toEqual({
      day: "2026-08-03",
      time: "01:02:03",
    });
    expect(at("/save/20260803/260803-010203-meet.m4a").time).toBe("01:02:03");
    expect(at("/save/uploaded/20260803/interview.m4a")).toEqual({
      day: "2026-08-03",
      time: null,
    });
    expect(at("/interview.m4a")).toEqual({ day: null, time: null });
  });

  it("sorts across days and puts recordings without a clock last in a day", () => {
    const jobs = [
      job(1, "completed", { audio_path: "/s/20260803/120000.wav" }),
      job(2, "completed", { audio_path: "/s/uploaded/20260804/talk.m4a" }),
      job(3, "completed", { audio_path: "/s/20260804/180000.wav" }),
      job(4, "completed", { audio_path: "/s/20260804/090000.wav" }),
    ];
    const oldest = sortActivityJobs(jobs, "oldest", TODAY);
    expect(ids(oldest)).toEqual([1, 4, 3, 2]);
    expect(ids(sortActivityJobs(jobs, "newest", TODAY))).toEqual([2, 3, 4, 1]);
    expect(
      groupActivityByDay(oldest, TODAY).map((group) => [
        group.day,
        ids(group.jobs),
      ]),
    ).toEqual([
      ["2026-08-03", [1]],
      ["2026-08-04", [4, 3, 2]],
    ]);
  });

  it("caps a page at 50 and clamps a page that no longer exists", () => {
    const items = Array.from({ length: 51 }, (_, index) => index);
    expect(pageOf(items, 1)).toMatchObject({ start: 1, end: 50, pageCount: 2 });
    expect(pageOf(items, 9)).toMatchObject({
      items: [50],
      page: 2,
      start: 51,
      end: 51,
      total: 51,
    });
    expect(pageOf([], 7)).toMatchObject({ page: 1, start: 0, end: 0 });
  });

  it("offers the closest earlier day, then the latest one", () => {
    const days = new Set(["2026-08-01", "2026-08-03"]);
    expect(nearestDay(days, "2026-08-04")).toBe("2026-08-03");
    expect(nearestDay(days, "2026-08-03")).toBe("2026-08-01");
    expect(nearestDay(days, "2026-07-01")).toBe("2026-08-03");
    expect(nearestDay(new Set(), "2026-08-04")).toBeNull();
  });
});

describe("actions", () => {
  it("allows retry after a job ended and skip before it succeeded", () => {
    const cases: Array<[QueueJobStatus, boolean, boolean]> = [
      ["pending", false, true],
      ["running", false, false],
      ["completed", true, false],
      ["failed", true, true],
      ["cancelled", true, true],
      ["skipped", true, false],
    ];
    for (const [status, retry, skip] of cases) {
      expect(canRetry(job(1, status)), `retry ${status}`).toBe(retry);
      expect(canSkip(job(1, status)), `skip ${status}`).toBe(skip);
    }
    expect(canRetry(job(1, "failed", { audio_discarded: true }))).toBe(false);
  });

  it("names the first thing that keeps the next job from starting", () => {
    const blocker = (pending_count: number, running_count: number, on = true) =>
      processNextBlocker({ pending_count, running_count }, on);
    expect(blocker(1, 0)).toBeNull();
    expect(blocker(1, 1, false)).toBe("A transcription is already running");
    expect(blocker(0, 0, false)).toBe("Nothing is waiting");
    expect(blocker(1, 0, false)).toBe("Transcription is off or has no model");
  });

  it("offers runnable models and prefers Soniox Async, then the selected one", () => {
    const models = [
      model("ready", "ready"),
      model("installed", "installed"),
      model("unloaded", "unloaded"),
      model("missing", "missing"),
      model("realtime", "ready", ["realtime"]),
    ];
    expect(reprocessingModels(models).map(({ id }) => id)).toEqual([
      "ready",
      "installed",
      "unloaded",
    ]);
    expect(preferredReprocessingModelId(models, "installed")).toBe("installed");
    expect(preferredReprocessingModelId(models, "missing")).toBe("ready");
    expect(
      preferredReprocessingModelId(
        [...models, model("soniox-async-v5", "ready")],
        "installed",
      ),
    ).toBe("soniox-async-v5");
    expect(preferredReprocessingModelId([], "installed")).toBe("");
  });

  it("infers the type from the path only when the job does not say it", () => {
    const kind = (patch: Partial<QueueJob>) =>
      activityKindForJob(job(1, "completed", patch));
    expect(kind({ audio_path: "/s/uploaded/20260804/a.m4a" })).toBe(
      "imported_audio",
    );
    expect(kind({ audio_path: "/s/20260804/010203-dictation.wav" })).toBe(
      "dictation",
    );
    expect(kind({ audio_path: "/s/20260804/010203.wav" })).toBe("other");
    expect(
      kind({
        audio_path: "/s/uploaded/20260804/a.m4a",
        activity_kind: "live_transcription",
      }),
    ).toBe("live_transcription");
  });

  it("finds a transcript by its file, also when the audio was not kept", () => {
    const entry = {
      transcript_path: "/recordings/20260804/000001.txt",
      audio_path: null,
      recorded_at: "2026-08-04T00:00:01Z",
      text: "Hello",
    };
    expect(transcriptForJob(job(1, "completed"), [entry])).toBe(entry);
    expect(transcriptForJob(job(2, "completed"), [entry])).toBeUndefined();
  });
});
