import { describe, expect, it } from "vitest";
import type { QueueJob, QueueJobStatus, RecentTranscript } from "./types";
import {
  countUnreadActivityOutcomes,
  fileUrlFromPath,
  formatLocalTimestamp,
  formatTranscriptForCopy,
  formatTranscriptsForCopy,
  formatTranscriptsForTextExport,
  queueJobSidecarPath,
  transcriptDayFromAudioPath,
  transcriptDayFromRecordingReference,
  transcriptSourceLabel,
} from "./transcript-history";

describe("transcript history helpers", () => {
  it("formats transcript timestamps as YYYY-MM-DD HH:mm:SS", () => {
    const timestamp = new Date(2026, 4, 10, 7, 8, 9).toISOString();

    expect(formatLocalTimestamp(timestamp)).toBe("2026-05-10 07:08:09");
  });

  it("derives day labels and file links from stored recording paths", () => {
    expect(
      transcriptDayFromAudioPath("/tmp/WakeNote/20260510/010203.m4a"),
    ).toBe("2026-05-10");
    expect(fileUrlFromPath("/tmp/WakeNote/20260510/010203 voice.m4a")).toBe(
      "file:///tmp/WakeNote/20260510/010203%20voice.m4a",
    );
  });

  it("derives refresh days from recording timestamps before completion-time fallbacks", () => {
    expect(
      transcriptDayFromRecordingReference(
        "2026-05-09T08:00:00+09:00",
        "/tmp/WakeNote/20260615/235959.m4a",
        new Date("2026-06-15T12:00:00+09:00"),
      ),
    ).toBe("2026-05-09");
    expect(
      transcriptDayFromRecordingReference(
        undefined,
        "/tmp/WakeNote/20260509/080000.m4a",
        new Date("2026-06-15T12:00:00+09:00"),
      ),
    ).toBe("2026-05-09");
    expect(
      transcriptDayFromRecordingReference(
        "not-a-date",
        "/tmp/imported/meeting.wav",
        new Date("2026-06-15T12:00:00+09:00"),
      ),
    ).toBe("2026-06-15");
  });

  it("counts only unread failed, cancelled, and skipped Activity outcomes", () => {
    const jobs: QueueJob[] = [
      {
        id: 1,
        audio_path: "/failed.wav",
        model_id: "m",
        status: "failed",
        is_read: false,
      },
      {
        id: 2,
        audio_path: "/cancelled.wav",
        model_id: "m",
        status: "cancelled",
      },
      {
        id: 3,
        audio_path: "/skipped.wav",
        model_id: "m",
        status: "skipped",
        is_read: false,
      },
      {
        id: 4,
        audio_path: "/read.wav",
        model_id: "m",
        status: "failed",
        is_read: true,
      },
      {
        id: 5,
        audio_path: "/pending.wav",
        model_id: "m",
        status: "pending",
        is_read: false,
      },
      {
        id: 6,
        audio_path: "/completed.wav",
        model_id: "m",
        status: "completed",
      },
    ];

    expect(countUnreadActivityOutcomes(jobs)).toBe(3);
  });

  it("derives sidecar paths for completed and failed jobs only", () => {
    const audio = "/Users/me/Documents/WakeNote/20260510/010203.m4a";
    const cases: Array<[string, QueueJobStatus, string | null]> = [
      [audio, "completed", "/Users/me/Documents/WakeNote/20260510/010203.txt"],
      [
        audio,
        "failed",
        "/Users/me/Documents/WakeNote/20260510/010203.error.txt",
      ],
      [audio, "pending", null],
      [audio, "running", null],
      [audio, "cancelled", null],
      [audio, "skipped", null],
      // Swaps every recording extension and preserves collision suffixes.
      [
        "/tmp/WakeNote/20260510/010203-001.wav",
        "completed",
        "/tmp/WakeNote/20260510/010203-001.txt",
      ],
      [
        "/tmp/WakeNote/20260510/010203.WAV",
        "failed",
        "/tmp/WakeNote/20260510/010203.error.txt",
      ],
      [
        "/tmp/WakeNote/20260510/010203.mp3",
        "completed",
        "/tmp/WakeNote/20260510/010203.txt",
      ],
      // Unsupported or missing extensions have no sidecar.
      ["/tmp/import/notes.ogg", "completed", null],
      ["/tmp/import/recording", "failed", null],
      ["", "completed", null],
    ];

    for (const [audioPath, status, expected] of cases) {
      expect(
        queueJobSidecarPath(audioPath, status),
        `${audioPath} (${status})`,
      ).toBe(expected);
    }
  });
});

describe("formatTranscriptForCopy", () => {
  it("labels each capture source and formats it for copy", () => {
    const youtube: RecentTranscript = {
      transcript_path: "/tmp/WakeNote/20260519/155323-youtube.txt",
      audio_path: "/tmp/WakeNote/20260519/155323-youtube.m4a",
      recorded_at: "2026-05-19T15:53:23+09:00",
      text: "youtube text",
      source: "system",
      source_label: "youtube",
    };
    // Each row checks transcriptSourceLabel (`label`) and/or the
    // `YYYY-MM-DD HH:mm:SS [source] - text` copy line (`copy`).
    const cases: Array<{
      name: string;
      entry: RecentTranscript;
      sourceLabels?: Record<string, string>;
      label?: string;
      copy?: string;
    }> = [
      {
        // The physical microphone name wins when identity metadata is present.
        name: "wired microphone",
        entry: {
          transcript_path: "",
          audio_path: "",
          recorded_at: "",
          text: "",
          source: "microphone",
          source_label: "mic-primary-wired",
          device_name: "Wired",
        },
        label: "Wired",
      },
      {
        // Merged captures keep their device metadata but are labeled as merged.
        name: "merged microphone",
        entry: {
          transcript_path: "/tmp/WakeNote/20260729/162908-mic-merged.txt",
          audio_path: "/tmp/WakeNote/20260729/162908-mic-merged.m4a",
          recorded_at: "2026-07-29T16:29:08+09:00",
          text: "merged transcript",
          source: "microphone",
          source_label: "mic-merged",
          device_id: "input-1-boya-cm40+input-2-by-v",
          device_name: "BOYA CM40 + BY-V",
          microphone_slot: null,
        },
        label: "Merged Mic",
        copy: "2026-07-29 16:29:08 [Merged Mic] - merged transcript",
      },
      {
        // Priority Audio captures are labeled separately from merged captures.
        name: "priority microphone",
        entry: {
          transcript_path: "/tmp/WakeNote/20260729/162909-mic-priority.txt",
          audio_path: "/tmp/WakeNote/20260729/162909-mic-priority.m4a",
          recorded_at: "2026-07-29T16:29:09+09:00",
          text: "priority transcript",
          source: "microphone",
          source_label: "mic-priority",
          device_id: "input-1-boya-cm40+input-2-by-v",
          device_name: "BOYA CM40 + BY-V",
          microphone_slot: null,
        },
        label: "Priority Mic",
        copy: "2026-07-29 16:29:09 [Priority Mic] - priority transcript",
      },
      {
        // Dictation captures are labeled from their persisted source label.
        name: "dictation",
        entry: {
          transcript_path: "/tmp/WakeNote/20260731/031500-dictation.txt",
          audio_path: "/tmp/WakeNote/20260731/031500-dictation.m4a",
          recorded_at: "2026-07-31T03:15:00+09:00",
          text: "dictated text",
          source: "microphone",
          source_label: "dictation",
          device_id: "input-0-boya-cm40",
          device_name: "BOYA CM40",
          microphone_slot: null,
        },
        label: "Dict",
        copy: "2026-07-31 03:15:00 [Dict] - dictated text",
      },
      {
        name: "default microphone",
        entry: {
          transcript_path: "/tmp/WakeNote/20260519/155323.txt",
          audio_path: "/tmp/WakeNote/20260519/155323.m4a",
          recorded_at: "2026-05-19T15:53:23+09:00",
          text: "슬립~",
        },
        copy: "2026-05-19 15:53:23 [Mic] - 슬립~",
      },
      // System-audio source labels.
      {
        name: "youtube",
        entry: youtube,
        copy: "2026-05-19 15:53:23 [YouTube] - youtube text",
      },
      {
        name: "meet",
        entry: {
          ...youtube,
          transcript_path: "/tmp/WakeNote/20260519/155324-meet.txt",
          recorded_at: "2026-05-19T15:53:24+09:00",
          text: "meet text",
          source_label: "meet",
        },
        copy: "2026-05-19 15:53:24 [Meet] - meet text",
      },
      {
        name: "custom source with an override",
        entry: {
          ...youtube,
          transcript_path: "/tmp/WakeNote/20260519/155325-custom-source-2.txt",
          recorded_at: "2026-05-19T15:53:25+09:00",
          text: "custom text",
          source_label: "custom-source-2",
        },
        sourceLabels: { "custom-source-2": "Spotify" },
        copy: "2026-05-19 15:53:25 [Spotify] - custom text",
      },
    ];

    for (const { name, entry, sourceLabels, label, copy } of cases) {
      if (label !== undefined) {
        expect(transcriptSourceLabel(entry, sourceLabels), name).toBe(label);
      }
      if (copy !== undefined) {
        expect(formatTranscriptForCopy(entry, sourceLabels), name).toBe(copy);
      }
    }
  });
});

describe("formatTranscriptsForCopy", () => {
  it("joins trimmed entries with single newlines", () => {
    const entries: RecentTranscript[] = [
      {
        transcript_path: "/tmp/WakeNote/20260519/155323.txt",
        audio_path: "/tmp/WakeNote/20260519/155323.m4a",
        recorded_at: "2026-05-19T15:53:23+09:00",
        text: "슬립~\n\n",
      },
      {
        transcript_path: "/tmp/WakeNote/20260519/155330.txt",
        audio_path: "/tmp/WakeNote/20260519/155330.m4a",
        recorded_at: "2026-05-19T15:53:30+09:00",
        text: "\r\n여보세요?\r\n",
      },
    ];

    expect(formatTranscriptsForCopy(entries)).toBe(
      "2026-05-19 15:53:23 [Mic] - 슬립~\n2026-05-19 15:53:30 [Mic] - 여보세요?",
    );
    expect(formatTranscriptsForCopy([])).toBe("");
  });
});

describe("formatTranscriptsForTextExport", () => {
  it("exports entries newline-separated with one trailing newline and nothing for an empty day", () => {
    const entries: RecentTranscript[] = [
      {
        transcript_path: "/tmp/WakeNote/20260824/090000.txt",
        audio_path: "/tmp/WakeNote/20260824/090000.m4a",
        recorded_at: "2026-08-24T09:00:00+09:00",
        text: "First thought\n\n",
      },
      {
        transcript_path: "/tmp/WakeNote/20260824/100000-youtube.txt",
        audio_path: "/tmp/WakeNote/20260824/100000-youtube.m4a",
        recorded_at: "2026-08-24T10:00:00+09:00",
        text: "\r\nSecond thought\r\n",
        source: "system",
        source_label: "youtube",
      },
    ];

    expect(formatTranscriptsForTextExport(entries)).toBe(
      "2026-08-24 09:00:00 [Mic] - First thought\n" +
        "2026-08-24 10:00:00 [YouTube] - Second thought\n",
    );
    expect(formatTranscriptsForTextExport([])).toBe("");
  });
});
