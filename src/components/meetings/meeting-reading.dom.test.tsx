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

const panel = () => (
  <MeetingTranscriptionPanel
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
