import { describe, expect, it } from "vitest";
import {
  TRANSCRIPT_LOG_LIMIT,
  reduceTranscriptLog,
  type TranscriptEntry,
  type TranscriptEvent,
  withoutRecordings,
} from "./transcript-log";

function apply(events: TranscriptEvent[]): TranscriptEntry[] {
  return events.reduce<TranscriptEntry[]>(
    (entries, event) => reduceTranscriptLog(entries, event),
    [],
  );
}

describe("withoutRecordings", () => {
  it("drops a recording by any of its files, also when its audio is gone", () => {
    const entries = apply(
      ["1-mic", "2-mic", "3-mic"].map((name) => ({
        type: "final" as const,
        chunk_id: Number(name[0]),
        text: name,
        recorded_at: "2026-05-09T08:00:00Z",
        audio_path: `/notes/2026.05/${name}.m4a`,
      })),
    );
    const left = withoutRecordings(entries, [
      "/notes/2026.05/1-mic.txt",
      "/notes/2026.05/3-mic.m4a",
      "/notes/2026.txt",
    ]);
    expect(left.map((entry) => entry.text)).toEqual(["2-mic"]);
  });
});

describe("reduceTranscriptLog", () => {
  it("keeps one row for app audio when a preview arrives after the saved text", () => {
    const preview: TranscriptEvent = {
      type: "partial",
      source_key: "system",
      source_label: "System",
      chunk_id: 4,
      text: "Let us move",
    };
    const entries = apply([
      preview,
      {
        type: "final",
        source_key: "system:zoom",
        source_label: "zoom",
        chunk_id: 4,
        audio_path: "/notes/4-zoom.m4a",
        text: "Let us move on.",
      },
      preview,
    ]);

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      status: "final",
      source_label: "Zoom",
      text: "Let us move on.",
    });
  });

  it("keeps equal local chunk ids from distinct microphones", () => {
    const entries = apply([
      {
        type: "started",
        source_key: "microphone:wired",
        source_label: "Wired",
        microphone_slot: "primary",
        chunk_id: 1,
        started_at: "2026-05-09T08:00:00Z",
      },
      {
        type: "started",
        source_key: "microphone:wireless",
        source_label: "Wireless",
        microphone_slot: "secondary",
        chunk_id: 1,
        started_at: "2026-05-09T08:00:01Z",
      },
    ]);

    expect(entries).toHaveLength(2);
    expect(entries.map((entry) => entry.source_label)).toEqual([
      "Wired",
      "Wireless",
    ]);
  });

  it("names live microphones as their saved transcripts do", () => {
    const entries = apply(
      ["mic-merged", "mic-priority", "mic-secondary-Desk Mic"].map(
        (source_label, chunk_id) => ({
          type: "started",
          source_key: source_label,
          source_label,
          chunk_id,
          started_at: "2026-05-12T12:00:00+09:00",
        }),
      ),
    );
    expect(entries.map((entry) => entry.source_label)).toEqual([
      "Blend both",
      "Use the clearest",
      "Desk Mic",
    ]);
  });

  it("creates a listening entry on started and upgrades through partial -> queued -> final", () => {
    const entries = apply([
      { type: "started", chunk_id: 1, started_at: "2026-05-09T08:00:00Z" },
      { type: "partial", chunk_id: 1, text: "hello" },
      { type: "committed", chunk_id: 1, audio_path: "/tmp/1.m4a" },
      {
        type: "final",
        chunk_id: 1,
        audio_path: "/tmp/1.m4a",
        text: "hello world",
      },
    ]);

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      chunk_id: 1,
      status: "final",
      text: "hello world",
      audio_path: "/tmp/1.m4a",
    });
  });

  it("ignores partials that arrive after the chunk has already finalized", () => {
    const entries = apply([
      { type: "started", chunk_id: 1, started_at: "2026-05-09T08:00:00Z" },
      {
        type: "final",
        chunk_id: 1,
        audio_path: "/tmp/1.m4a",
        text: "final text",
      },
      { type: "partial", chunk_id: 1, text: "stale partial" },
    ]);

    expect(entries[0].status).toBe("final");
    expect(entries[0].text).toBe("final text");
  });

  it("creates a visible partial entry even if the started event was missed", () => {
    const entries = apply([
      { type: "partial", chunk_id: 42, text: "실시간 전사 미리보기" },
    ]);

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      chunk_id: 42,
      status: "partial",
      text: "실시간 전사 미리보기",
    });
  });

  it("keeps a late live partial visible after the chunk is committed", () => {
    const entries = apply([
      { type: "started", chunk_id: 3, started_at: "2026-05-09T08:00:00Z" },
      { type: "committed", chunk_id: 3, audio_path: "/tmp/3.m4a" },
      {
        type: "partial",
        chunk_id: 3,
        text: "한국어 회의 내용을 실시간으로 표시합니다.",
      },
    ]);

    expect(entries[0]).toMatchObject({
      chunk_id: 3,
      status: "queued",
      text: "한국어 회의 내용을 실시간으로 표시합니다.",
      audio_path: "/tmp/3.m4a",
    });
  });

  it("removes a VOR preview when Dictation suppresses its final transcription", () => {
    const entries = apply([
      { type: "started", chunk_id: 9, started_at: "2026-05-09T08:00:00Z" },
      { type: "partial", chunk_id: 9, text: "겹친 VOR 미리보기" },
      {
        type: "committed",
        chunk_id: 9,
        audio_path: "/tmp/9.m4a",
        will_transcribe: false,
      },
    ]);

    expect(entries).toEqual([]);
  });

  it("ignores late partials after failure and retains the last preview text", () => {
    const entries = apply([
      { type: "started", chunk_id: 4, started_at: "2026-05-09T08:00:00Z" },
      { type: "partial", chunk_id: 4, text: "last useful preview" },
      { type: "committed", chunk_id: 4, audio_path: "/tmp/4.m4a" },
      {
        type: "failed",
        chunk_id: 4,
        audio_path: "/tmp/4.m4a",
        error: "final pass failed",
      },
      { type: "partial", chunk_id: 4, text: "stale partial" },
    ]);

    expect(entries[0]).toMatchObject({
      status: "failed",
      text: "last useful preview",
      error: "final pass failed",
    });
  });

  it("matches finals to existing entries by audio_path when chunk_id is unknown", () => {
    const entries = apply([
      { type: "started", chunk_id: 7, started_at: "2026-05-09T08:00:00Z" },
      { type: "committed", chunk_id: 7, audio_path: "/tmp/7.m4a" },
      {
        type: "final",
        chunk_id: null,
        audio_path: "/tmp/7.m4a",
        text: "from backlog",
      },
    ]);

    expect(entries).toHaveLength(1);
    expect(entries[0].status).toBe("final");
    expect(entries[0].text).toBe("from backlog");
  });

  it("uses the recording timestamp from delayed final events when no live entry remains", () => {
    const recordedAt = "2026-05-09T08:00:00Z";
    const entries = apply([
      {
        type: "final",
        chunk_id: 42,
        audio_path: "/tmp/WakeNote/20260509/080000.m4a",
        text: "delayed queue result",
        recorded_at: recordedAt,
      },
    ]);

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      chunk_id: 42,
      status: "final",
      started_at: recordedAt,
      recorded_at: recordedAt,
      text: "delayed queue result",
    });
  });

  it("trims to at most TRANSCRIPT_LOG_LIMIT entries", () => {
    const events: TranscriptEvent[] = Array.from(
      { length: TRANSCRIPT_LOG_LIMIT + 5 },
      (_, index) => ({
        type: "started" as const,
        chunk_id: index + 1,
        started_at: "2026-05-09T08:00:00Z",
      }),
    );
    const entries = apply(events);

    expect(entries).toHaveLength(TRANSCRIPT_LOG_LIMIT);
    expect(entries[0].chunk_id).toBe(6);
    expect(entries.at(-1)?.chunk_id).toBe(TRANSCRIPT_LOG_LIMIT + 5);
  });
});
