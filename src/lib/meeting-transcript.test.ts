import { describe, expect, it } from "vitest";
import {
  findInTranscript,
  lineIndexAt,
  meetingTranscriptBlocks,
  passageTimes,
  playbackStart,
  speakerName,
  transcriptText,
} from "./meeting-transcript";
import type { MeetingRecord, MeetingSegment, SpeakerTurn } from "./types";

function part(
  index: number,
  text: string,
  status: MeetingSegment["status"] = "completed",
): MeetingSegment {
  return {
    index,
    start_ms: index * 60_000,
    end_ms: (index + 1) * 60_000,
    status,
    text,
    no_speech: false,
  };
}

function turn(
  part_index: number,
  offset: number,
  speaker: string,
  text: string,
) {
  const start_ms = part_index * 60_000 + offset;
  return {
    part_index,
    start_ms,
    end_ms: start_ms + 1,
    speaker_id: speaker,
    text,
  };
}

function blocks(
  segments: MeetingSegment[],
  speaker_turns: SpeakerTurn[] = [],
  transcript = "",
  status: MeetingRecord["status"] = "completed",
) {
  return meetingTranscriptBlocks({
    record: { segments, speaker_turns, status } as MeetingRecord,
    transcript,
  });
}

describe("meetingTranscriptBlocks", () => {
  it("makes one timed paragraph of each finished part", () => {
    const result = blocks(
      [
        part(0, " One. "),
        part(1, "lost", "failed"),
        part(2, ""),
        part(3, "Two."),
      ],
      [],
      "One.\nTwo.",
    );
    expect(
      result.map(({ speaker, lines }) => [
        speaker,
        lines[0].startMs,
        lines[0].text,
      ]),
    ).toEqual([
      [null, 0, "One."],
      [null, 180_000, "Two."],
    ]);
  });

  it("joins the turns of one speaker, but never across parts", () => {
    const result = blocks(
      [part(0, "a b c"), part(1, "d")],
      [
        // Saved out of order.
        turn(0, 20, "A", "b"),
        turn(0, 10, "A", "a"),
        turn(0, 30, "B", "c"),
        turn(1, 0, "B", "d"),
      ],
    );
    expect(
      result.map((block) => [
        block.speaker,
        block.lettersRestart,
        block.lines.map((line) => line.text),
      ]),
    ).toEqual([
      ["A", false, ["a", "b"]],
      ["B", false, ["c"]],
      ["B", true, ["d"]],
    ]);
    expect(result.flatMap((block) => block.lines.map((l) => l.index))).toEqual([
      0, 1, 2, 3,
    ]);
  });

  it("shows the given name of a speaker, also when two have the same", () => {
    const named = meetingTranscriptBlocks({
      record: {
        segments: [part(0, "a b c")],
        speaker_turns: ["A", "B", "C"].map((id, at) => turn(0, at, id, id)),
        speaker_names: { A: "Minji", B: "Minji" },
        status: "completed",
      } as unknown as MeetingRecord,
      transcript: "",
    });
    expect(named.map(({ speaker, name }) => [speaker, name])).toEqual([
      ["A", "Minji"],
      ["B", "Minji"],
      ["C", "Speaker C"],
    ]);
    expect(transcriptText(named)).toBe("Minji: A\n\nMinji: B\n\nSpeaker C: C");
  });

  it("knows when each line ends", () => {
    const ends = blocks(
      [part(0, "a"), part(1, "nobody")],
      [turn(0, 40, "A", "a")],
    ).map(({ lines }) => lines[0].endMs);
    expect(ends).toEqual([41, 120_000]);
  });

  it("keeps a part whose speakers were not recognized", () => {
    const result = blocks(
      [part(0, "a"), part(1, "nobody")],
      [turn(0, 0, "A", "a")],
    );
    expect(result.map((block) => block.lines[0].text)).toEqual(["a", "nobody"]);
  });

  it("recognizes the speaker lines the backend writes", () => {
    const saved = "[00:00:00] Part 1 · A: a\n[00:01:00] Part 2 · B: d";
    const turns = [turn(0, 0, "A", "a"), turn(1, 0, "B", "d")];
    expect(blocks([part(0, "a"), part(1, "d")], turns, saved)).toMatchObject([
      { speaker: "A" },
      { speaker: "B" },
    ]);
  });

  it("keeps the times when one part has text but no speakers", () => {
    const parts = [part(0, "a"), part(1, "the budget"), part(2, "d")];
    const turns = [turn(0, 0, "A", "a"), turn(2, 0, "B", "d")];
    const first = "[00:00:00] Part 1 · A: a\n";
    const last = "[00:02:00] Part 3 · B: d";
    // Some transcripts were saved without the words of such a part.
    for (const saved of [
      `${first}[00:01:00] Part 2: the budget\n${last}`,
      first + last,
    ]) {
      expect(
        blocks(parts, turns, saved).map(({ part, speaker, lines }) => [
          part,
          speaker,
          lines[0].startMs,
        ]),
      ).toEqual([
        [1, "A", 0],
        [2, null, 60_000],
        [3, "B", 120_000],
      ]);
    }
  });

  it("shows the file as plain text once somebody edited it", () => {
    const result = blocks(
      [part(0, "Recieved.")],
      [],
      "Received.\n\nAnd a note.",
    );
    expect(
      result.map(({ lines }) => [lines[0].startMs, lines[0].text]),
    ).toEqual([
      [null, "Received."],
      [null, "And a note."],
    ]);
  });

  it("does not mistake a growing transcript for an edited one", () => {
    const result = blocks([part(0, "One.")], [], "One.\nTwo.", "processing");
    expect(result).toHaveLength(1);
    expect(result[0].lines[0].startMs).toBe(0);
  });

  it("is empty when nothing was said", () => {
    expect(blocks([part(0, "")])).toEqual([]);
  });
});

describe("transcriptText", () => {
  const withSpeakers = blocks(
    [part(0, "a b c"), part(1, "nobody"), part(2, "d")],
    [
      turn(0, 0, "A", "a"),
      turn(0, 8_000, "A", "b"),
      turn(0, 9_000, "B", "c"),
      turn(2, 136_000, "A", "d"),
    ],
  );

  it("reads like the page: names, paragraphs, and the dividers", () => {
    expect(transcriptText(withSpeakers)).toBe(
      "Speaker A: a b\n\nSpeaker B: c\n\n---\n\nnobody\n\n---\n\nSpeaker A: d",
    );
  });

  it("puts the time of each passage first when asked", () => {
    expect(transcriptText(withSpeakers, { times: true })).toBe(
      "[0:00] Speaker A: a b\n\n[0:09] Speaker B: c\n\n---\n\n" +
        "[1:00] nobody\n\n---\n\n[4:16] Speaker A: d",
    );
  });

  it("has no divider when letters mean the same person throughout", () => {
    const onePart = blocks(
      [part(0, "a b"), part(1, "nobody")],
      [turn(0, 0, "A", "a"), turn(0, 1, "B", "b")],
    );
    expect(transcriptText(onePart)).toBe(
      "Speaker A: a\n\nSpeaker B: b\n\nnobody",
    );
  });

  it("gives plain paragraphs without speakers or times", () => {
    const parts = [part(0, "One."), part(1, "Two.")];
    expect(transcriptText(blocks(parts))).toBe("One.\n\nTwo.");
    const edited = blocks(parts, [], "One, by hand.\nTwo.");
    expect(transcriptText(edited, { times: true })).toBe(
      "One, by hand.\n\nTwo.",
    );
  });
});

describe("playbackStart", () => {
  const line = {
    index: 0,
    startMs: 60_000,
    endMs: 120_000,
    text: "x".repeat(100),
  };

  it("is a little before the clicked place, never before the line", () => {
    expect([0, 2, 50, 100].map((at) => playbackStart(line, at))).toEqual([
      60_000, 60_000, 87_000, 117_000,
    ]);
  });

  it("is the start of a line whose length is unknown", () => {
    for (const endMs of [undefined, 0]) {
      expect(playbackStart({ ...line, endMs }, 50)).toBe(60_000);
    }
    expect(playbackStart({ ...line, text: "" }, 0)).toBe(60_000);
  });
});

describe("passageTimes", () => {
  it("finds each passage by the time shown beside it", () => {
    const parts = [part(0, "a b c"), part(75, "d")];
    const turns = [
      turn(0, 0, "A", "a"),
      // It has no time of its own on the page.
      turn(0, 5_000, "A", "b"),
      turn(0, 8_100, "B", "c"),
      // In the same second as the one before.
      turn(0, 8_900, "A", "c"),
    ];
    expect([...passageTimes(blocks(parts, turns))]).toEqual([
      ["0:00", 0],
      ["0:08", 8_100],
      ["1:15:00", 4_500_000],
    ]);
    expect(passageTimes(blocks(parts, [], "By hand.")).size).toBe(0);
  });
});

describe("lineIndexAt", () => {
  const lines = [0, 10, 20].map((startMs, index) => ({
    index,
    startMs,
    text: "",
  }));

  it("finds the last line that has started", () => {
    expect([-1, 0, 9, 10, 99].map((ms) => lineIndexAt(lines, ms))).toEqual([
      -1, 0, 0, 1, 2,
    ]);
  });

  it("finds nothing in text without times", () => {
    expect(lineIndexAt([{ index: 0, startMs: null, text: "" }], 5)).toBe(-1);
  });
});

describe("findInTranscript", () => {
  const lines = [
    { index: 0, startMs: 0, text: "Price (net) and price" },
    { index: 1, startMs: 1, text: "가격 price" },
  ];

  it("ignores case and reports positions in reading order", () => {
    expect(findInTranscript(lines, " PRICE ")).toEqual([
      { line: 0, start: 0, end: 5 },
      { line: 0, start: 16, end: 21 },
      { line: 1, start: 3, end: 8 },
    ]);
  });

  it("takes punctuation literally and finds nothing for a blank query", () => {
    expect(findInTranscript(lines, "(net)")).toHaveLength(1);
    expect(findInTranscript(lines, ".")).toEqual([]);
    expect(findInTranscript(lines, "  ")).toEqual([]);
  });
});

it("names speakers from either id style", () => {
  expect(speakerName("A")).toBe("Speaker A");
  expect(speakerName("speaker_1")).toBe("Speaker 1");
  expect(speakerName("speaker")).toBe("Speaker speaker");
});
