import { afterEach, describe, expect, it, vi } from "vitest";
import { meetingReportEntries } from "./meeting-report";
import { meetingDetailOf, meetingSummary } from "./test-meetings";

const summary = meetingSummary({
  id: "m",
  title: "Design sync",
  status: "completed",
  created_at: "2026-08-12T01:00:00.250Z",
});

afterEach(() => vi.unstubAllEnvs());

describe("meetingReportEntries", () => {
  it("dates each passage at the time it was said and names the meeting", () => {
    vi.stubEnv("TZ", "Asia/Seoul");
    const entries = meetingReportEntries(
      meetingDetailOf(summary, ["Hello.", "Second minute."]),
    );
    expect(entries).toEqual(
      [
        ["2026-08-12T10:00:00+09:00", "[0:00] Hello.", "Design sync"],
        // Repeated with every passage, it would double a long meeting.
        ["2026-08-12T10:01:00+09:00", "[1:00] Second minute.", null],
      ].map(([recorded_at, text, source_label]) => ({
        transcript_path: "",
        audio_path: null,
        recorded_at,
        text,
        source: "system",
        source_label,
      })),
    );
  });

  it("keeps the order of the times when the clocks go back", () => {
    vi.stubEnv("TZ", "America/New_York");
    // Daylight saving time ends at 2:00, an hour after this meeting starts.
    const times = meetingReportEntries(
      meetingDetailOf({ ...summary, created_at: "2026-11-01T05:59:00Z" }, [
        "Before.",
        "After.",
      ]),
    ).map((entry) => entry.recorded_at);
    expect(times).toEqual([
      "2026-11-01T01:59:00-04:00",
      "2026-11-01T02:00:00-04:00",
    ]);
  });

  it("tells speakers apart within a part and never across parts", () => {
    const turn = (
      part_index: number,
      speaker_id: string,
      start_ms: number,
    ) => ({
      part_index,
      speaker_id,
      start_ms,
      end_ms: start_ms + 1_000,
      text: `At ${start_ms}.`,
    });
    const detail = meetingDetailOf(summary, ["one", "", "two"], {
      speaker_turns: [
        turn(0, "A", 0),
        turn(0, "A", 2_000),
        turn(0, "speaker_1", 4_000),
        turn(2, "A", 60_000),
      ],
    });
    detail.transcript = "At 0.\nAt 2000.\nAt 4000.\nAt 60000.";
    expect(meetingReportEntries(detail).map((entry) => entry.text)).toEqual([
      "[0:00] Part 1 · Speaker A: At 0. At 2000.",
      "[0:04] Part 1 · Speaker 1: At 4000.",
      // Nothing was said in part 2, and the saved transcript counts it too.
      "[1:00] Part 3 · Speaker A: At 60000.",
    ]);
  });

  it("sends the names of speakers who are the same throughout", () => {
    const detail = meetingDetailOf(summary, ["a b"], {
      speaker_turns: ["A", "B"].map((speaker_id, index) => ({
        part_index: 0,
        speaker_id,
        start_ms: index * 1_000,
        end_ms: index * 1_000 + 900,
        text: `By ${speaker_id}.`,
      })),
      speaker_names: { A: "Minji" },
    });
    detail.transcript = "";
    expect(meetingReportEntries(detail).map((entry) => entry.text)).toEqual([
      "[0:00] Minji: By A.",
      "[0:01] Speaker B: By B.",
    ]);
  });

  it("sends a transcript edited by hand as one text without made-up times", () => {
    const detail = meetingDetailOf(summary, ["Hello.", "Second minute."]);
    detail.transcript = "Hello, all.\nSecond minute.\n";
    const entries = meetingReportEntries(detail);
    expect(entries.map((entry) => entry.text)).toEqual([
      "Hello, all.\nSecond minute.",
    ]);
  });

  it("has nothing to send when nothing was said", () => {
    expect(meetingReportEntries(meetingDetailOf(summary, []))).toEqual([]);
  });
});
