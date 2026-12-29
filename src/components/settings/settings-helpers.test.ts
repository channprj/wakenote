import { describe, expect, it } from "vitest";
import { defaultSettings } from "@/lib/app-state";
import {
  confirmSaveRootDisabledReason,
  formatChunkDuration,
} from "./settings-helpers";

describe("settings helpers", () => {
  const devices = [
    { id: "a", label: "Studio", available: true, fallback: false },
    { id: "b", label: "Laptop", available: true, fallback: true },
  ];

  it("keeps the save-root reason exact", () => {
    expect(
      confirmSaveRootDisabledReason({ ...defaultSettings(), save_root: "" }),
    ).toBe("Enter a save folder first");
    expect(
      confirmSaveRootDisabledReason({
        ...defaultSettings(),
        save_root: "/tmp",
      }),
    ).toBeNull();
  });

  it("formats chunk durations compactly", () => {
    expect(formatChunkDuration(60_000)).toBe("1 min");
    expect(formatChunkDuration(90_000)).toBe("90 sec");
  });
});
