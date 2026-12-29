import type {
  MeetingDetail,
  MeetingRecord,
  MeetingSegment,
  MeetingSummary,
} from "@/lib/types";

/** Builders shared by the meeting tests. */
export function meetingSummary(
  overrides: Pick<MeetingSummary, "id" | "title"> & Partial<MeetingSummary>,
): MeetingSummary {
  return {
    source_filename: `${overrides.id}.m4a`,
    status: "recorded",
    duration_ms: 1_800_000,
    created_at: "2026-08-12T01:00:00Z",
    updated_at: "2026-08-12T01:00:00Z",
    progress: {
      segments_total: 0,
      segments_done: 0,
      processed_ms: 0,
      elapsed_ms: 0,
    },
    model_id: "whisper-medium",
    language: "auto",
    error: null,
    capture_warning: null,
    ...overrides,
  };
}

/** A saved meeting whose finished parts are `texts`, one minute each. */
export function meetingDetailOf(
  summary: MeetingSummary,
  texts: string[] = [],
  record: Partial<MeetingRecord> = {},
): MeetingDetail {
  const segments = texts.map<MeetingSegment>((text, index) => ({
    index,
    start_ms: index * 60_000,
    end_ms: (index + 1) * 60_000,
    status: "completed",
    text,
    no_speech: false,
  }));
  return {
    record: {
      ...summary,
      audio_file: "audio.m4a",
      audio_format: "m4a",
      app_version: "0.0.0",
      segments,
      transcription_request: null,
      speaker_turns: [],
      api_audio_duration_ms: 0,
      api_cost_microusd: 0,
      api_request_count: 0,
      api_unpriced_request_count: 0,
      ...record,
    },
    transcript: texts.join("\n"),
    audio_path: `/tmp/${summary.id}/audio.m4a`,
  };
}
