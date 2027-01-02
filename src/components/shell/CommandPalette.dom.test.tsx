// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MicIcon } from "lucide-react";
import { useState } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { primaryModifierKeyboard, shortcutHint, usesMetaModifier } from "@/lib/primary-modifier";
import { useAppShortcuts } from "@/hooks/use-app-shortcuts";
import { setLanguage } from "@/i18n";
import * as client from "@/lib/tauri-client";
import type { MeetingMatch, RecentTranscript } from "@/lib/types";
import { transcript } from "../transcripts/test-helpers";
import { CommandPalette } from "./CommandPalette";

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as typeof ResizeObserver;
  HTMLElement.prototype.scrollIntoView = () => {};
});
afterEach(cleanup);

vi.mock("@/lib/tauri-client", async (original) => ({
  ...(await original<typeof client>()),
  searchTranscripts: vi.fn(),
  searchSavedMeetings: vi.fn(),
}));
const searchMeetings = vi.mocked(client.searchSavedMeetings);
const searchTranscripts = vi.mocked(client.searchTranscripts);
const answer = (transcripts: RecentTranscript[] = [], in_icloud = 0) => ({
  transcripts: transcripts.slice(0, 12),
  total: transcripts.length,
  days: [],
  in_icloud,
});
beforeEach(() => {
  searchTranscripts.mockReset().mockResolvedValue(answer());
  searchMeetings.mockReset().mockResolvedValue(meetingAnswer());
});
const meetingAnswer = (meetings: MeetingMatch[] = [], in_icloud = 0) => ({
  meetings: meetings.slice(0, 5),
  total: meetings.length,
  in_icloud,
});
const meeting = (overrides: Partial<MeetingMatch> = {}): MeetingMatch => ({
  id: "20260509-090000-zoom",
  title: "Zoom",
  created_at: "2026-05-09T09:00:00Z",
  passage: "Two people move to the recording pipeline for six weeks.",
  ...overrides,
});

function Harness({
  onNavigate,
  run,
  disabled = false,
  onOpenTranscript = () => {},
  onZoomIn = () => {},
  onOpenMeeting = () => {},
  onOpenSettings = () => {},
}: {
  onNavigate: (route: string) => void;
  run: () => void;
  disabled?: boolean;
  onOpenTranscript?: (entry: RecentTranscript, query: string) => void;
  onZoomIn?: () => void;
  onOpenMeeting?: (id: string | null, words: string) => void;
  onOpenSettings?: (section: string, label?: string, fallback?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  useAppShortcuts({
    onNavigate,
    onToggleCommands: () => setOpen((value) => !value),
    onToggleSidebar: () => {},
    onZoomIn,
  });
  return (
    <CommandPalette
      open={open}
      onOpenChange={setOpen}
      actions={[
        {
          id: "start",
          label: "Start input",
          icon: MicIcon,
          keywords: "녹음 microphone",
          disabled,
          run,
        },
        {
          id: "record-meeting",
          label: "Record meeting",
          icon: MicIcon,
          keywords: "회의 녹음",
          run,
        },
        {
          id: "copy-latest",
          label: "Copy latest transcript",
          icon: MicIcon,
          keywords: "복사 전사",
          run,
        },
        {
          id: "copy-last-dictation",
          label: "Copy last dictation",
          icon: MicIcon,
          keywords: "복사 받아쓰기",
          behindSettings: true,
          run,
        },
      ]}
      onNavigate={onNavigate}
      onOpenSettings={onOpenSettings}
      onOpenTranscript={onOpenTranscript}
      onOpenMeeting={onOpenMeeting}
    />
  );
}

describe("CommandPalette", () => {
  it("takes ⌘= and leaves ⌘+ to the View menu", async () => {
    const user = userEvent.setup();
    const onZoomIn = vi.fn();
    render(<Harness onNavigate={vi.fn()} run={vi.fn()} onZoomIn={onZoomIn} />);

    await user.keyboard(usesMetaModifier() ? "{Meta>}{Shift>}[Equal]{/Shift}{/Meta}" : "{Control>}{Shift>}[Equal]{/Shift}{/Control}");
    expect(onZoomIn).not.toHaveBeenCalled();
    await user.keyboard(primaryModifierKeyboard("[Equal]"));
    expect(onZoomIn).toHaveBeenCalledTimes(1);
  });

  it("opens with ⌘K, finds an action by a Korean keyword, and closes after running it", async () => {
    const user = userEvent.setup();
    const run = vi.fn();
    render(<Harness onNavigate={vi.fn()} run={run} />);

    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.type(screen.getByRole("combobox"), "녹음");
    expect(screen.getAllByRole("option")[0].textContent).toBe("Start input");
    await user.keyboard("{Enter}");

    expect(run).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("goes to a page by name", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    render(<Harness onNavigate={onNavigate} run={vi.fn()} />);

    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.type(screen.getByRole("combobox"), "meet");
    await user.keyboard("{Enter}");

    expect(onNavigate).toHaveBeenCalledWith("meetings");
  });

  it.each([
    ["meeting", "meetings"],
    ["회의", "meetings"],
    ["전사", "transcripts"],
    ["보고서", "reports"],
    ["활동", "activity"],
    ["실패", "activity"],
    ["웹훅", "webhooks"],
    ["캡처", "capture"],
    ["비용", "costs"],
    ["cost", "costs"],
    ["설정", "settings"],
  ])("opens the page that %s names before any action", async (word, route) => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    const run = vi.fn();
    render(<Harness onNavigate={onNavigate} run={run} />);

    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.type(screen.getByRole("combobox"), `${word}{Enter}`);

    expect(onNavigate).toHaveBeenCalledWith(route);
    expect(run).not.toHaveBeenCalled();
  });

  it("puts a setting with that name before an action that only knows the word", async () => {
    const user = userEvent.setup();
    const run = vi.fn();
    render(<Harness onNavigate={vi.fn()} run={run} />);
    const first = () => screen.getAllByRole("option")[0];

    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    const field = screen.getByRole("combobox");
    await user.type(field, "micro");
    expect(first().textContent).toBe("Primary microphoneAudio");
    expect(first().getAttribute("aria-selected")).toBe("true");
    screen.getByRole("option", { name: /Start input/ });

    await user.clear(field);
    await user.type(field, "녹음");
    expect(first().textContent).toBe("Start input");
    await user.type(field, "{Enter}");
    expect(run).toHaveBeenCalledOnce();
  });

  it("opens the setting, not an action known by the same word", async () => {
    const user = userEvent.setup();
    const run = vi.fn();
    const onOpenSettings = vi.fn();
    render(
      <Harness
        onNavigate={vi.fn()}
        run={run}
        onOpenSettings={onOpenSettings}
      />,
    );
    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    const field = screen.getByRole("combobox");
    await user.type(field, "받아쓰기");
    screen.getByRole("option", { name: "Copy last dictation" });
    await user.type(field, "{Enter}");
    expect(onOpenSettings.mock.calls[0][0]).toBe("dictation");
    expect(run).not.toHaveBeenCalled();
  });

  it("finds what was said and opens it with the words", async () => {
    const user = userEvent.setup();
    const onOpenTranscript = vi.fn();
    const said = transcript({
      text: "어제 회의에서 렌더링 마무리를 이야기했다",
      transcript_path: "/WakeNote/20260509/090000.txt",
    });
    searchTranscripts.mockResolvedValue(answer([said]));
    render(
      <Harness
        onNavigate={vi.fn()}
        run={vi.fn()}
        onOpenTranscript={onOpenTranscript}
      />,
    );

    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.click(screen.getByRole("combobox"));
    await user.paste("렌더링 마무리");
    const option = await screen.findByRole("option", { name: /렌더링/ });
    expect(option.querySelector("mark")?.textContent).toBe("렌더링 마무리");
    expect(searchTranscripts).toHaveBeenCalledOnce();
    await user.keyboard("{Enter}");

    expect(onOpenTranscript).toHaveBeenCalledWith(said, "렌더링 마무리");
  });

  it("drops words like change only when nothing that was said has them", async () => {
    const user = userEvent.setup();
    const onOpenSettings = vi.fn();
    searchTranscripts.mockImplementation(async (words) =>
      answer(
        words === "change the model"
          ? [transcript({ text: "We change the model on Friday" })]
          : [],
      ),
    );
    render(
      <Harness
        onNavigate={vi.fn()}
        run={vi.fn()}
        onOpenSettings={onOpenSettings}
      />,
    );
    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.click(screen.getByRole("combobox"));
    await user.paste("change the model");
    const said = await screen.findByRole("option", { name: /on Friday/ });
    expect(screen.getAllByRole("option")).toEqual([said]);

    await user.clear(screen.getByRole("combobox"));
    await user.paste("change microphone");
    await user.keyboard("{Enter}");
    expect(onOpenSettings).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(onOpenSettings).toHaveBeenCalledExactlyOnceWith(
        "audio",
        "Primary microphone",
        undefined,
      ),
    );
  });

  it("says that nothing matches only after the transcripts were searched", async () => {
    const user = userEvent.setup();
    render(<Harness onNavigate={vi.fn()} run={vi.fn()} />);

    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.type(screen.getByRole("combobox"), "zzqq");
    expect(screen.queryByText("Nothing matches")).toBeNull();
    expect(await screen.findByText("Nothing matches")).toBeTruthy();
  });

  it("keeps the list, but not Enter, while a Korean syllable is built", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    const said = transcript({ text: "지난주 회의록 정리" });
    searchTranscripts.mockImplementation(async (words) =>
      answer(said.text.includes(words) ? [said] : []),
    );
    render(<Harness onNavigate={onNavigate} run={vi.fn()} />);
    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    const field = screen.getByRole("combobox") as HTMLInputElement;
    const compose = (value: string) =>
      fireEvent.change(field, { target: { value } });
    const options = () =>
      screen.getAllByRole("option").map((option) => option.textContent);

    compose("회의");
    await screen.findByRole("option", { name: /회의록/ });
    const listed = options();
    expect(listed[0]).toBe(`Meetings${shortcutHint("3")}`);

    compose("회읠");
    expect(field.value).toBe("회읠");
    expect(options()).toEqual(listed);
    await waitFor(() =>
      expect(searchTranscripts).toHaveBeenLastCalledWith("회읠", 12),
    );
    expect(options()).toEqual(listed);
    await user.keyboard("{Enter}");

    // That Enter was for the unfinished word.
    compose("회의록");
    expect(options()).toEqual([expect.stringContaining("회의록")]);
    expect(onNavigate).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
    compose("회의롣");
    expect(options()).toHaveLength(1);
    expect(await screen.findByText("Nothing matches")).toBeTruthy();
    expect(screen.queryAllByRole("option")).toEqual([]);
  });

  it("leads to every match when there are more than it lists", async () => {
    const user = userEvent.setup();
    const onOpenTranscript = vi.fn();
    const said = Array.from({ length: 30 }, (_, index) =>
      transcript({ text: `roadmap ${index}` }),
    );
    searchTranscripts.mockResolvedValue(answer(said));
    render(
      <Harness
        onNavigate={vi.fn()}
        run={vi.fn()}
        onOpenTranscript={onOpenTranscript}
      />,
    );
    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.type(screen.getByRole("combobox"), "roadmap");
    const all = await screen.findByRole("option", {
      name: "Show all 30 transcripts",
    });
    expect(screen.getAllByRole("option")).toHaveLength(13);
    expect(screen.getAllByRole("option")[12]).toBe(all);
    await user.click(all);

    expect(onOpenTranscript).toHaveBeenCalledWith(said[0], "roadmap");
  });

  it("finds a meeting by what was said and opens it there", async () => {
    const user = userEvent.setup();
    const onOpenMeeting = vi.fn();
    searchMeetings.mockResolvedValue(meetingAnswer([meeting()]));
    searchTranscripts.mockResolvedValue(
      answer([transcript({ text: "the recording pipeline" })]),
    );
    render(
      <Harness
        onNavigate={vi.fn()}
        run={vi.fn()}
        onOpenMeeting={onOpenMeeting}
      />,
    );

    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.type(screen.getByRole("combobox"), "recording pipeline");
    const group = await screen.findByRole("group", { name: "Meetings" });
    const [option] = within(group).getAllByRole("option");
    expect(option.textContent).toContain("Zoom");
    expect(option.textContent).toContain("May 9");
    expect(option.querySelector("mark")?.textContent).toBe(
      "recording pipeline",
    );
    expect(screen.getAllByRole("option")).toHaveLength(2);
    await user.keyboard("{Enter}");

    expect(onOpenMeeting).toHaveBeenCalledWith(
      "20260509-090000-zoom",
      "recording pipeline",
    );
  });

  it("opens a meeting found by its title without searching inside it", async () => {
    const user = userEvent.setup();
    const onOpenMeeting = vi.fn();
    searchMeetings.mockResolvedValue(
      meetingAnswer([meeting({ title: "Quarterly planning", passage: null })]),
    );
    render(
      <Harness
        onNavigate={vi.fn()}
        run={vi.fn()}
        onOpenMeeting={onOpenMeeting}
      />,
    );
    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.type(screen.getByRole("combobox"), "quarterly");
    await user.click(
      await screen.findByRole("option", { name: /Quarterly planning/ }),
    );
    expect(onOpenMeeting).toHaveBeenCalledWith("20260509-090000-zoom", "");
  });

  it("leads to every meeting when there are more than it lists", async () => {
    const user = userEvent.setup();
    const onOpenMeeting = vi.fn();
    searchMeetings.mockResolvedValue(
      meetingAnswer(
        Array.from({ length: 9 }, (_, index) => meeting({ id: `m-${index}` })),
      ),
    );
    render(
      <Harness
        onNavigate={vi.fn()}
        run={vi.fn()}
        onOpenMeeting={onOpenMeeting}
      />,
    );
    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.type(screen.getByRole("combobox"), "pipeline");
    await user.click(
      await screen.findByRole("option", { name: "Show all 9 meetings" }),
    );
    expect(onOpenMeeting).toHaveBeenCalledWith(null, "pipeline");
  });

  it("runs an Enter that came before the results, once they are there", async () => {
    const user = userEvent.setup();
    const onOpenTranscript = vi.fn();
    const said = transcript({ text: "See you on Thursday" });
    searchTranscripts.mockResolvedValue(answer([said]));
    render(
      <Harness
        onNavigate={vi.fn()}
        run={vi.fn()}
        onOpenTranscript={onOpenTranscript}
      />,
    );
    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.type(screen.getByRole("combobox"), "Thursday{Enter}");
    expect(onOpenTranscript).not.toHaveBeenCalled();

    await waitFor(() =>
      expect(onOpenTranscript).toHaveBeenCalledWith(said, "Thursday"),
    );
    expect(onOpenTranscript).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("forgets an early Enter when another key follows", async () => {
    const user = userEvent.setup();
    const onOpenTranscript = vi.fn();
    searchTranscripts.mockResolvedValue(
      answer([transcript({ text: "See you on Thursday" })]),
    );
    render(
      <Harness
        onNavigate={vi.fn()}
        run={vi.fn()}
        onOpenTranscript={onOpenTranscript}
      />,
    );
    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.type(screen.getByRole("combobox"), "Thursday{Enter}{ArrowLeft}");
    await screen.findByRole("option", { name: /Thursday/ });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(onOpenTranscript).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("says that recordings in iCloud were not searched", async () => {
    const user = userEvent.setup();
    searchTranscripts.mockResolvedValue(answer([], 120));
    searchMeetings.mockResolvedValue(meetingAnswer([], 1));
    render(<Harness onNavigate={vi.fn()} run={vi.fn()} />);

    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.type(screen.getByRole("combobox"), "roadmap");

    expect(await screen.findByText("Nothing matches on this Mac")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(
      "1 meeting and 120 transcripts are in iCloud and were not searched",
    );
  });

  it("does not say that nothing matches when the search failed", async () => {
    const user = userEvent.setup();
    searchTranscripts.mockRejectedValue(new Error("no folder"));
    render(<Harness onNavigate={vi.fn()} run={vi.fn()} />);

    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.type(screen.getByRole("combobox"), "roadmap");

    expect(
      await screen.findByText("Could not search meetings and transcripts"),
    ).toBeTruthy();
  });

  it("offers only what the words really name", async () => {
    const user = userEvent.setup();
    render(<Harness onNavigate={vi.fn()} run={vi.fn()} />);

    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.type(screen.getByRole("combobox"), "summarize");
    await waitFor(() => expect(screen.queryAllByRole("option")).toEqual([]));
    await user.clear(screen.getByRole("combobox"));
    await user.type(screen.getByRole("combobox"), "storage");
    expect(screen.getAllByRole("option")[0].textContent).toBe(
      "StorageSettings",
    );
  });

  it("keeps the highlighted entry when the list moves under the pointer", async () => {
    const user = userEvent.setup();
    render(<Harness onNavigate={vi.fn()} run={vi.fn()} />);
    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    const [first, second] = screen.getAllByRole("option");
    const move = (movementX: number) =>
      fireEvent(
        second,
        new MouseEvent("pointermove", { bubbles: true, movementX }),
      );

    move(0);
    expect(first.getAttribute("aria-selected")).toBe("true");
    move(1);
    expect(second.getAttribute("aria-selected")).toBe("true");
  });

  it("does not run a disabled action", async () => {
    const user = userEvent.setup();
    const run = vi.fn();
    render(<Harness onNavigate={vi.fn()} run={run} disabled />);

    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    await user.click(screen.getByText("Start input"));

    expect(run).not.toHaveBeenCalled();
  });

  it("shows Korean names that either language finds", async () => {
    setLanguage("ko");
    const user = userEvent.setup();
    render(<Harness onNavigate={vi.fn()} run={vi.fn()} />);

    await user.keyboard(primaryModifierKeyboard("[KeyK]"));
    for (const words of ["Copy latest", "최근 전사문"]) {
      await user.clear(screen.getByRole("combobox"));
      await user.type(screen.getByRole("combobox"), words);
      expect(
        await screen.findByRole("option", { name: "최근 전사문 복사" }),
      ).toBeTruthy();
    }
    setLanguage("en");
  });
});

describe("useAppShortcuts", () => {
  it("opens pages by physical number key and settings with ⌘,", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    render(<Harness onNavigate={onNavigate} run={vi.fn()} />);

    await user.keyboard(primaryModifierKeyboard("[Digit2][Comma]"));
    await user.keyboard(usesMetaModifier() ? "{Meta>}{Shift>}[Digit3]{/Shift}{/Meta}[Digit4]" : "{Control>}{Shift>}[Digit3]{/Shift}{/Control}[Digit4]");

    expect(onNavigate.mock.calls).toEqual([["transcripts"], ["settings"]]);
  });
});
