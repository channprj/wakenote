// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  leadToMeetings,
  MeetingTranscriptionPanel,
} from "@/components/MeetingTranscriptionPanel";
import { mockModels } from "@/lib/app-state";
import { devFixtures } from "@/lib/dev-fixtures";
import { seedBrowserFixtures } from "@/lib/tauri-client";

vi.mock("@/components/audio/AudioPlayer", () => ({ AudioPlayer: () => null }));

const PILOT = "fixture-meeting-named";

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "scrollTo", {
    configurable: true,
    value: () => {},
  });
  seedBrowserFixtures(devFixtures(new Date("2026-08-24T12:00:00+09:00")));
});
afterEach(cleanup);

const panel = (onBackToReport?: () => void) => (
  <MeetingTranscriptionPanel
    onBackToReport={onBackToReport}
    onPermissionRequired={async () => true}
    models={mockModels()}
    meetingModelId=""
    selectedModelId="whisper-medium"
    onMeetingModelChange={() => {}}
    onOpenModelSettings={() => {}}
  />
);

describe("a meeting with speakers", () => {
  it("shows a new name at once and still has it later", async () => {
    await leadToMeetings(PILOT, "");
    const view = render(panel());
    const named = (name: string) => screen.getAllByRole("button", { name });
    await userEvent.click(named("Speaker B")[0]);
    await screen.findByRole("dialog");
    await userEvent.keyboard("Minji{Enter}");
    await waitFor(() => expect(named("Minji")).toHaveLength(3));
    expect(screen.queryByRole("button", { name: "Speaker B" })).toBeNull();
    view.unmount();

    await leadToMeetings(PILOT, "");
    render(panel());
    expect(named("Minji")).toHaveLength(3);
  });
});

describe("a passage that a report leads to", () => {
  it("is marked, has the keyboard, and leads back to the report", async () => {
    await leadToMeetings(PILOT, "", 256_000);
    const back = vi.fn();
    const view = render(panel(back));
    const passage = document.activeElement as HTMLElement;
    expect(passage.textContent).toContain("I will be the one who collects");
    expect(passage.dataset.flash).toBe("true");
    await userEvent.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Play from 4:16" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Report" }));
    await userEvent.keyboard("{Escape}");
    expect(back).toHaveBeenCalledTimes(2);
    view.unmount();

    // Coming back later is an ordinary visit.
    render(panel(back));
    expect(document.querySelector("[data-flash]")).toBeNull();
    await userEvent.click(
      await screen.findByRole("button", { name: "Meetings" }),
    );
    expect(back).toHaveBeenCalledTimes(2);
    expect(
      await screen.findByRole("button", { name: /^Pilot call/ }),
    ).toBeTruthy();
  });

  it("opens the meeting as usual when the passage is gone", async () => {
    await leadToMeetings(PILOT, "", 255_000);
    render(panel());
    expect(screen.getAllByText(/^Speaker/).length).toBeGreaterThan(0);
    expect(document.querySelector("[data-flash]")).toBeNull();
  });
});
