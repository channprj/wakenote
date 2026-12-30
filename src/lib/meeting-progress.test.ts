import { describe, expect, it } from "vitest";
import {
  canStartMeetingTranscription,
  canResumeMeeting,
  formatClock,
  formatDuration,
  formatEta,
  isMeetingActive,
  meetingStatusLabel,
  meetingPhaseLabel,
  meetingRunState,
  progressPercent,
} from "./meeting-progress";
import type { MeetingSummary } from "./types";

describe("progressPercent", () => {
  it("returns a clamped integer percent by audio time", () => {
    const cases: Array<[number, number, number]> = [
      [0, 1000, 0],
      [500, 1000, 50],
      [1000, 1000, 100],
      // Guards a zero duration and clamps overshoot.
      [100, 0, 0],
      [2000, 1000, 100],
    ];

    for (const [done, total, expected] of cases) {
      expect(progressPercent(done, total), `${done}/${total}`).toBe(expected);
    }
  });
});

describe("formatClock", () => {
  it("formats a clamped m:ss or h:mm:ss clock", () => {
    const cases: Array<[number, string]> = [
      // m:ss under an hour and h:mm:ss above.
      [0, "0:00"],
      [65_000, "1:05"],
      [3_725_000, "1:02:05"],
      // Invalid input clamps to zero.
      [-100, "0:00"],
      [Number.NaN, "0:00"],
    ];

    for (const [ms, expected] of cases) {
      expect(formatClock(ms), String(ms)).toBe(expected);
    }
  });
});

describe("formatDuration", () => {
  it("names hours, minutes, or seconds", () => {
    const cases: Array<[number, string]> = [
      [0, "0 sec"],
      [Number.NaN, "0 sec"],
      [42_000, "42 sec"],
      [3_480_000, "58 min"],
      [3_600_000, "1 hr"],
      [4_080_000, "1 hr 8 min"],
    ];
    for (const [ms, expected] of cases) {
      expect(formatDuration(ms), String(ms)).toBe(expected);
    }
  });
});

describe("formatEta", () => {
  it("rounds the remaining time and is null when unknown", () => {
    const cases: Array<[number, string | null]> = [
      [0, null],
      [-1, null],
      [45_000, "less than a minute left"],
      [680_000, "about 11 min left"],
      [3_660_000, "about 1 hr 1 min left"],
    ];
    for (const [ms, expected] of cases) {
      expect(formatEta(ms), String(ms)).toBe(expected);
    }
  });
});

describe("meetingRunState", () => {
  const meeting: MeetingSummary = {
    id: "m",
    title: "Planning",
    source_filename: "planning.m4a",
    status: "processing",
    duration_ms: 1_000_000,
    created_at: "2026-08-12T01:00:00Z",
    updated_at: "2026-08-12T01:10:00Z",
    progress: {
      phase: "transcribing",
      segments_total: 10,
      segments_done: 2,
      processed_ms: 200_000,
      elapsed_ms: 60_000,
    },
    model_id: "whisper-medium",
    language: "auto",
    error: null,
    capture_warning: null,
  };
  const now = Date.parse(meeting.updated_at) + 5_000;

  it("counts elapsed time on from the last saved progress", () => {
    expect(meetingRunState(meeting, undefined, now)).toEqual({
      queued: false,
      stage: "Transcribing",
      percent: 20,
      part: "part 3 of 10",
      time: "1:05 elapsed",
    });
  });

  it("prefers live progress and its remaining time", () => {
    const live = {
      receivedAtMs: now - 30_000,
      payload: {
        id: "m",
        status: "processing" as const,
        phase: "finalizing" as const,
        segments_total: 10,
        segments_done: 10,
        processed_ms: 1_000_000,
        duration_ms: 1_000_000,
        elapsed_ms: 90_000,
        eta_ms: 150_000,
      },
    };
    expect(meetingRunState(meeting, live, now)).toEqual({
      queued: false,
      stage: "Finalizing transcript",
      percent: 100,
      part: "part 10 of 10",
      time: "about 2 min left",
    });
  });

  it("shows a waiting meeting as queued until its first progress", () => {
    const queued = { ...meeting, status: "pending" as const };
    expect(meetingRunState(queued, undefined, now)).toMatchObject({
      queued: true,
      stage: "Waiting",
      percent: 0,
    });
  });
});

describe("status presentation", () => {
  it("labels every long-running meeting phase", () => {
    expect(meetingPhaseLabel("preparing_audio")).toBe("Preparing audio");
    expect(meetingPhaseLabel("splitting_audio")).toBe("Splitting audio");
    expect(meetingPhaseLabel("transcribing")).toBe("Transcribing");
    expect(meetingPhaseLabel("finalizing")).toBe("Finalizing transcript");
  });

  it("labels every status", () => {
    expect(meetingStatusLabel("recorded")).toBe("Not transcribed");
    expect(meetingStatusLabel("pending")).toBe("Waiting");
    expect(meetingStatusLabel("processing")).toBe("Transcribing");
  });

  it("classifies active and resumable states", () => {
    expect(isMeetingActive("recorded")).toBe(false);
    expect(isMeetingActive("pending")).toBe(true);
    expect(isMeetingActive("processing")).toBe(true);
    expect(isMeetingActive("completed")).toBe(false);
    // It is already waiting for its turn.
    expect(canResumeMeeting("pending")).toBe(false);
    expect(canResumeMeeting("recorded")).toBe(false);
    expect(canResumeMeeting("failed")).toBe(true);
    expect(canResumeMeeting("canceled")).toBe(true);
    expect(canResumeMeeting("completed")).toBe(false);
  });

  it("starts a new transcription only from terminal retryable states", () => {
    expect(canStartMeetingTranscription("recorded")).toBe(true);
    expect(canStartMeetingTranscription("failed")).toBe(true);
    expect(canStartMeetingTranscription("canceled")).toBe(true);
    expect(canStartMeetingTranscription("pending")).toBe(false);
    expect(canStartMeetingTranscription("processing")).toBe(false);
    expect(canStartMeetingTranscription("completed")).toBe(false);
  });
});
