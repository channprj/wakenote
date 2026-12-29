import { describe, expect, it } from "vitest";
import {
  captureWarning,
  modelStatusBadgeTone,
  queueJobStatusBadgeTone,
  queueStatsCellTone,
  trayStateBadgeTone,
  type StatusTone,
} from "./status-summary";
import { mockSnapshot } from "./app-state";
import type { TrayState } from "./types";

describe("captureWarning", () => {
  it("classifies runtime warnings by severity", () => {
    const snapshot = mockSnapshot();
    const cases: Array<[string, StatusTone]> = [
      ["Live input dropped 42 stale audio frames while processing was busy", "warning"],
      ["Live input stream error: default input stream disconnected", "danger"],
    ];

    for (const [runtimeWarning, tone] of cases) {
      expect(
        captureWarning({
          ...snapshot,
          status: { ...snapshot.status, runtime_warning: runtimeWarning },
        }),
        runtimeWarning,
      ).toEqual({
        key: `runtime:${runtimeWarning}`,
        message: runtimeWarning,
        tone,
      });
    }
  });

  it("prioritizes microphone warnings over runtime and queue warnings", () => {
    const snapshot = mockSnapshot();

    expect(
      captureWarning({
        ...snapshot,
        queue: { ...snapshot.queue, failed_count: 2 },
        status: {
          ...snapshot.status,
          microphone_warning: "Pinned microphone is unavailable",
          runtime_warning: "Live input dropped 42 stale audio frames while processing was busy",
        },
      }),
    ).toEqual({
      key: "microphone:Pinned microphone is unavailable",
      message: "Pinned microphone is unavailable",
      tone: "danger",
    });
  });

  it("falls back to failed queue warnings when device and runtime are healthy", () => {
    const snapshot = mockSnapshot();
    const jobs = [1, 2, 3].map((id) => ({
      id,
      audio_path: `/tmp/failed-${id}.wav`,
      model_id: "whisper-medium",
      status: "failed" as const,
    }));

    expect(
      captureWarning(
        {
          ...snapshot,
          queue: { ...snapshot.queue, jobs, failed_count: 3 },
          status: {
            ...snapshot.status,
            queue: { ...snapshot.queue, jobs, failed_count: 3 },
          },
        },
        {
          tone: "danger",
          count: 3,
          message: "3 transcription jobs need attention",
          nextExpiryAt: null,
        },
      ),
    ).toEqual({
      key: "queue-danger:3",
      message: "3 transcription jobs need attention",
      tone: "danger",
    });
  });

  it("shows recent transcription quality attention in yellow", () => {
    const snapshot = mockSnapshot();

    expect(
      captureWarning(snapshot, {
        tone: "warning",
        count: 1,
        message: "1 transcription warning needs review",
        nextExpiryAt: Date.parse("2026-08-04T00:10:00.000Z"),
      }),
    ).toEqual({
      key: "queue-warning:1",
      message: "1 transcription warning needs review",
      tone: "warning",
    });
  });

  it("prioritizes Activity errors over recoverable runtime warnings", () => {
    const snapshot = mockSnapshot();

    expect(
      captureWarning(
        {
          ...snapshot,
          status: {
            ...snapshot.status,
            runtime_warning: "Live input dropped stale frames",
          },
        },
        {
          tone: "danger",
          count: 1,
          message: "1 transcription job needs attention",
          nextExpiryAt: null,
        },
      ),
    ).toMatchObject({ key: "queue-danger:1", tone: "danger" });
  });

  it("clears the Capture warning after attention outcomes are resolved without deleting history", () => {
    const snapshot = mockSnapshot();
    const jobs = [
      {
        id: 1,
        audio_path: "/tmp/failed.wav",
        model_id: "whisper-medium",
        status: "failed" as const,
        is_read: true,
      },
      {
        id: 2,
        audio_path: "/tmp/cancelled.wav",
        model_id: "whisper-medium",
        status: "cancelled" as const,
        is_read: true,
      },
      {
        id: 3,
        audio_path: "/tmp/skipped.wav",
        model_id: "whisper-medium",
        status: "skipped" as const,
        is_read: true,
      },
    ];

    const warning = captureWarning({
      ...snapshot,
      queue: { ...snapshot.queue, jobs, failed_count: 1 },
      status: {
        ...snapshot.status,
        queue: { ...snapshot.queue, jobs, failed_count: 1 },
      },
    });

    expect(warning).toBeNull();
  });
});

describe("trayStateBadgeTone", () => {
  it("maps every tray_state to its Badge tone", () => {
    const cases: Array<[string, StatusTone]> = [
      ["idle", "neutral"],
      ["listening", "primary"],
      ["recording", "success"],
      ["transcribing", "warning"],
      ["paused", "warning"],
      ["error", "danger"],
      // Unknown strings fall back to neutral so the Badge contract stays total.
      ["unknown", "neutral"],
      ["", "neutral"],
    ];

    for (const [state, tone] of cases) {
      expect(trayStateBadgeTone(state), state).toBe(tone);
    }
  });
});

describe("modelStatusBadgeTone", () => {
  it("maps every model status to its Badge tone", () => {
    const cases: Array<[string, StatusTone]> = [
      ["ready", "success"],
      ["installed", "success"],
      ["downloading", "primary"],
      ["verifying", "primary"],
      ["extracting", "primary"],
      ["error", "danger"],
      ["missing", "neutral"],
      ["unloaded", "neutral"],
      // Unknown strings fall back to neutral so the Badge contract stays total.
      ["unknown", "neutral"],
      ["", "neutral"],
    ];

    for (const [status, tone] of cases) {
      expect(modelStatusBadgeTone(status), status).toBe(tone);
    }
  });
});

describe("queueJobStatusBadgeTone", () => {
  it("maps every queue job status to its Badge tone", () => {
    const cases: Array<[string, StatusTone]> = [
      ["running", "primary"],
      ["completed", "success"],
      ["failed", "danger"],
      ["cancelled", "warning"],
      ["skipped", "warning"],
      ["pending", "neutral"],
      // Unknown strings fall back to neutral so the Badge contract stays total.
      ["unknown", "neutral"],
      ["", "neutral"],
    ];

    for (const [status, tone] of cases) {
      expect(queueJobStatusBadgeTone(status), status).toBe(tone);
    }
  });
});

describe("queueStatsCellTone", () => {
  it("maps every queue stats bucket to its cell tone", () => {
    const cases: Array<[string, StatusTone]> = [
      // Per iter-73: the aggregate-bucket tone encodes "backlog → attention" while the
      // per-row Badge tone encodes "this single job is waiting → no signal" (pending → neutral
      // in queueJobStatusBadgeTone). Pinning the divergence here protects against a refactor
      // that accidentally unifies them.
      ["pending", "warning"],
      ["skipped", "warning"],
      ["running", "primary"],
      ["failed", "danger"],
      ["cancelled", "warning"],
      ["warning", "warning"],
      ["error", "danger"],
      ["completed", "success"],
      // Unknown strings fall back to neutral so the call site stays total.
      ["unknown", "neutral"],
      ["", "neutral"],
    ];

    for (const [status, tone] of cases) {
      expect(queueStatsCellTone(status), status).toBe(tone);
    }
  });
});

describe("captureWarning with silence_warning", () => {
  it("emits a warning banner when silence_warning is present", () => {
    const snapshot = mockSnapshot();
    const warning = captureWarning({
      ...snapshot,
      status: {
        ...snapshot.status,
        silence_warning: { device_label: "Mic A", seconds: 14 },
      },
    });
    expect(warning).toEqual({
      key: "silence:Mic A:14",
      message: "No input detected from microphone 'Mic A' for 14s. Check your microphone settings.",
      tone: "warning",
    });
  });

  it("prefers microphone_warning over silence_warning when both are set", () => {
    const snapshot = mockSnapshot();
    const warning = captureWarning({
      ...snapshot,
      status: {
        ...snapshot.status,
        microphone_warning: "Mic fallback in use",
        silence_warning: { device_label: "Mic A", seconds: 14 },
      },
    });
    expect(warning?.key).toMatch(/^microphone:/);
  });

  it("clears the silence warning when silence_warning is null", () => {
    const snapshot = mockSnapshot();
    const warning = captureWarning({
      ...snapshot,
      status: { ...snapshot.status, silence_warning: null },
    });
    expect(warning).toBeNull();
  });
});
