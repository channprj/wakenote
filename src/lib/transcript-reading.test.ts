import { describe, expect, it } from "vitest";
import {
  extendPathSelection,
  filterTranscriptsBySource,
  findInText,
  findInTranscripts,
  layoutTranscripts,
  mergeTranscripts,
  nextPlayableTranscript,
  orderTranscripts,
  separateMicrophone,
  transcriptSource,
  transcriptSourceOptions,
  withMicrophoneSlots,
} from "./transcript-reading";
import type { RecentTranscript } from "./types";

function at(
  clock: string,
  overrides: Partial<RecentTranscript> = {},
): RecentTranscript {
  return {
    transcript_path: `/day/${clock}.txt`,
    audio_path: `/day/${clock}.m4a`,
    recorded_at: new Date(`2026-05-10T${clock}`).toISOString(),
    text: clock,
    source: "microphone",
    source_label: null,
    ...overrides,
  };
}
const meet = { source: "system", source_label: "meet" } as const;
const dictation = { source_label: "dictation" } as const;
const primary = (device_name: string) =>
  ({
    source_label: `mic-primary-${device_name}`,
    microphone_slot: "primary",
    device_name,
  }) as const;
const secondary = (device_name: string) =>
  ({
    source_label: `mic-secondary-${device_name}`,
    microphone_slot: "secondary",
    device_name,
  }) as const;

describe("ordering", () => {
  it("orders by time, then by path", () => {
    const entries = [at("09:00:00"), at("18:00:00"), at("12:00:00")];
    const texts = (order: "newest" | "oldest") =>
      orderTranscripts(entries, order).map((entry) => entry.text);
    expect(texts("newest")).toEqual(["18:00:00", "12:00:00", "09:00:00"]);
    expect(texts("oldest")).toEqual(["09:00:00", "12:00:00", "18:00:00"]);
  });
});

describe("sources", () => {
  const wired = {
    source_label: "mic-primary-wired",
    device_id: "wired",
    device_name: "Wired",
  };
  const entries = [
    at("09:00:00", { source: "system", source_label: "custom-source-2" }),
    at("09:01:00", wired),
    at("09:02:00", { ...wired, source_label: "dictation" }),
    at("09:03:00", {
      source_label: "mic-merged",
      device_id: "wired+usb",
      device_name: "Wired + USB",
    }),
    at("09:04:00", { source: "system", source_label: "youtube" }),
  ];

  it("offers dictations, then microphones, then app sounds", () => {
    expect(
      transcriptSourceOptions(entries, { "custom-source-2": "Spotify" }),
    ).toEqual([
      { id: "all", label: "All sources", count: 5 },
      { id: "dictation", label: "Dictations", count: 1 },
      { id: "microphone:Wired", label: "Wired", count: 1 },
      { id: "microphone:mic-merged", label: "Blend both", count: 1 },
      { id: "system:custom-source-2", label: "Spotify", count: 1 },
      { id: "system:youtube", label: "YouTube", count: 1 },
    ]);
    expect(transcriptSourceOptions([])).toEqual([
      { id: "all", label: "All sources", count: 0 },
      { id: "dictation", label: "Dictations", count: 0 },
    ]);
  });

  it("filters by option", () => {
    const texts = (source: string) =>
      filterTranscriptsBySource(entries, source).map((entry) => entry.text);
    expect(texts("all")).toHaveLength(5);
    expect(texts("dictation")).toEqual(["09:02:00"]);
    expect(texts("microphone:Wired")).toEqual(["09:01:00"]);
    expect(texts("system:youtube")).toEqual(["09:04:00"]);
  });

  it("names the devices behind merged microphones", () => {
    expect(transcriptSource(entries[3]).title).toBe("Blend both · Wired + USB");
    expect(transcriptSource(entries[2]).label).toBe("Dictation");
  });

  it("lists a microphone and a combined mode once when macOS renumbers them", () => {
    const renumbered = [
      at("09:00:00", { device_id: "input-1-desk", device_name: "Desk" }),
      at("09:01:00", { ...primary("Desk"), device_id: "input-3-desk" }),
      ...["input-1-desk+input-2-room", "input-3-desk+input-1-room"].flatMap(
        (device_id, index) =>
          ["mic-merged", "mic-priority"].map((source_label) =>
            at(`10:0${index}:00`, {
              source_label,
              device_id,
              device_name: "Desk + Room",
            }),
          ),
      ),
    ];
    const options = transcriptSourceOptions(renumbered).slice(2);
    expect(options.map(({ label, count }) => [label, count])).toEqual([
      ["Desk", 2],
      ["Blend both", 2],
      ["Use the clearest", 2],
    ]);
    for (const { id, count } of options) {
      expect(filterTranscriptsBySource(renumbered, id)).toHaveLength(count);
    }
  });

  it("tells a microphone in both slots apart by its slot", () => {
    const twice = [
      at("09:00:00", primary("Desk")),
      at("09:00:01", secondary("Desk")),
      at("09:01:00", primary("Room")),
    ];
    const labels = withMicrophoneSlots(twice);
    const options = transcriptSourceOptions(twice, labels).slice(2);
    expect(options.map(({ label }) => label)).toEqual([
      "Primary microphone · Desk",
      "Secondary microphone · Desk",
      "Room",
    ]);
    expect(
      options.map(({ id }) =>
        filterTranscriptsBySource(twice, id, labels).map(({ text }) => text),
      ),
    ).toEqual([["09:00:00"], ["09:00:01"], ["09:01:00"]]);
    expect(transcriptSource(twice[1], labels).title).toBe(
      "Secondary microphone · Desk",
    );
    expect(
      layoutTranscripts(twice, labels).map((line) => line.namesSource),
    ).toEqual([true, true, true]);
  });

  it("keeps one name for a microphone that moved to the other slot", () => {
    const swapped = [
      at("09:00:00", primary("Desk")),
      at("09:00:01", secondary("Room")),
      at("12:00:00", secondary("Desk")),
      at("12:00:01", primary("Room")),
    ];
    const labels = withMicrophoneSlots(swapped);
    expect(
      transcriptSourceOptions(swapped, labels)
        .slice(2)
        .map(({ label, count }) => [label, count]),
    ).toEqual([
      ["Desk", 2],
      ["Room", 2],
    ]);
    const heard = separateMicrophone(swapped[0], labels);
    expect(
      nextPlayableTranscript(
        swapped,
        swapped[0].transcript_path,
        heard,
        labels,
      )?.text,
    ).toBe("12:00:00");
  });

  it("leaves the names alone when each slot has a microphone of its own", () => {
    const labels = { "custom-source-2": "Spotify" };
    expect(
      withMicrophoneSlots(
        [at("09:00:00", primary("Desk")), at("09:00:01", secondary("Room"))],
        labels,
      ),
    ).toBe(labels);
  });
});

describe("layoutTranscripts", () => {
  const layout = (entries: RecentTranscript[]) =>
    layoutTranscripts(entries).map((line) =>
      [
        line.startsPassage ? "passage" : "",
        line.showsTime ? "time" : "",
        line.namesSource ? "source" : "",
      ]
        .filter(Boolean)
        .join(" "),
    );

  it("starts a passage after ten minutes and prints each minute once", () => {
    const entries = [
      at("09:00:00"),
      at("09:00:40"),
      at("09:09:59"),
      at("09:19:59"),
    ];
    expect(layout(entries)).toEqual([
      "passage time",
      "",
      "time",
      "passage time",
    ]);
    expect(layout(entries.reverse())).toEqual([
      "passage time",
      "passage time",
      "time",
      "",
    ]);
  });

  it("names a source where it starts and the microphone only after another", () => {
    expect(
      layout([
        at("09:00:00"),
        at("09:01:00", meet),
        at("09:02:00", meet),
        at("09:03:00"),
        at("09:30:00"),
        at("09:50:00", dictation),
      ]),
    ).toEqual([
      "passage time",
      "time source",
      "time",
      "time source",
      "passage time",
      "passage time source",
    ]);
  });

  it("names microphones when the page has more than one", () => {
    expect(
      layout([
        at("09:00:00", { device_name: "Desk" }),
        at("09:01:00", { device_name: "Room" }),
      ]),
    ).toEqual(["passage time source", "time source"]);
  });
});

describe("find", () => {
  it("matches any case and treats the query as plain text", () => {
    expect(findInText("The cost (USD) is THE cost", "the")).toEqual([
      { start: 0, end: 3 },
      { start: 18, end: 21 },
    ]);
    expect(findInText("The cost (USD)", "(usd)")).toEqual([
      { start: 9, end: 14 },
    ]);
    expect(findInText("회의 기록", "회의")).toEqual([{ start: 0, end: 2 }]);
    expect(findInText("anything", "  ")).toEqual([]);
  });

  it("lists matches in reading order", () => {
    const entries = [
      at("09:00:00", { text: "a b a" }),
      at("09:01:00", { text: "b" }),
      at("09:02:00", { text: "a" }),
    ];
    expect(
      findInTranscripts(entries, "a").map(({ path, start }) => [path, start]),
    ).toEqual([
      ["/day/09:00:00.txt", 0],
      ["/day/09:00:00.txt", 4],
      ["/day/09:02:00.txt", 0],
    ]);
  });
});

describe("extendPathSelection", () => {
  const paths = ["a", "b", "c", "d"];
  it("adds the range in either direction and keeps the rest", () => {
    expect([...extendPathSelection(paths, new Set(["a"]), "b", "d")]).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
    expect([...extendPathSelection(paths, new Set(), "c", "b")]).toEqual([
      "b",
      "c",
    ]);
  });
  it("adds only the pressed row without a usable start", () => {
    expect([...extendPathSelection(paths, new Set(), null, "c")]).toEqual([
      "c",
    ]);
    expect([...extendPathSelection(paths, new Set(), "gone", "c")]).toEqual([
      "c",
    ]);
  });
});

describe("nextPlayableTranscript", () => {
  it("skips entries without audio and stops at the end of the list", () => {
    const silent = at("09:01:00", { audio_path: null });
    const entries = [at("09:00:00"), silent, at("09:02:00")];
    const next = (clock: string) =>
      nextPlayableTranscript(entries, `/day/${clock}.txt`)?.text ?? null;
    expect(next("09:00:00")).toBe("09:02:00");
    expect(next("09:02:00")).toBeNull();
    expect(next("10:00:00")).toBeNull();
  });

  it("stays with one of two microphones that are kept separate", () => {
    const entries = [
      at("09:00:00", primary("Desk")),
      at("09:00:01", secondary("Room")),
      at("09:01:00", meet),
      at("09:02:00", secondary("Room")),
      at("09:02:01", primary("Desk")),
    ];
    const [desk, room] = entries.map((entry) => separateMicrophone(entry));
    const next = (clock: string, heard: string | null) =>
      nextPlayableTranscript(entries, `/day/${clock}.txt`, heard)?.text ?? null;
    expect(next("09:00:00", desk)).toBe("09:01:00");
    expect(next("09:00:01", room)).toBe("09:01:00");
    expect(next("09:01:00", null)).toBe("09:02:00");
    expect(next("09:01:00", desk)).toBe("09:02:01");
    expect(next("09:02:00", room)).toBeNull();
  });
});

describe("mergeTranscripts", () => {
  it("keeps the identity of what did not change", () => {
    const previous = [at("09:00:00"), at("09:01:00")];
    expect(mergeTranscripts(previous, structuredClone(previous))).toBe(
      previous,
    );
    const merged = mergeTranscripts(previous, [
      at("09:02:00"),
      at("09:00:00"),
      at("09:01:00", { text: "edited" }),
    ]);
    expect(merged[1]).toBe(previous[0]);
    expect(merged[2]).not.toBe(previous[1]);
    expect(merged[2].text).toBe("edited");
  });
});
