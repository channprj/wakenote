// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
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
import { useAppShortcuts } from "@/hooks/use-app-shortcuts";
import * as client from "@/lib/tauri-client";
import type { RecentTranscript } from "@/lib/types";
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
}));
const searchTranscripts = vi.mocked(client.searchTranscripts);
const answer = (transcripts: RecentTranscript[] = [], in_icloud = 0) => ({
  transcripts: transcripts.slice(0, 12),
  total: transcripts.length,
  days: [],
  in_icloud,
});
beforeEach(() => {
  searchTranscripts.mockReset().mockResolvedValue(answer());
});

function Harness({
  onNavigate,
  run,
  disabled = false,
  onOpenTranscript = () => {},
  onZoomIn = () => {},
}: {
  onNavigate: (route: string) => void;
  run: () => void;
  disabled?: boolean;
  onOpenTranscript?: (entry: RecentTranscript, query: string) => void;
  onZoomIn?: () => void;
}) {
  const [open, setOpen] = useState(false);
  useAppShortcuts({
    onNavigate,
    onToggleCommands: () => setOpen((value) => !value),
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
          keywords: "녹음",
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
      ]}
      onNavigate={onNavigate}
      onOpenSettings={() => {}}
      onOpenTranscript={onOpenTranscript}
    />
  );
}

describe("CommandPalette", () => {
  it("takes ⌘= and leaves ⌘+ to the View menu", async () => {
    const user = userEvent.setup();
    const onZoomIn = vi.fn();
    render(<Harness onNavigate={vi.fn()} run={vi.fn()} onZoomIn={onZoomIn} />);

    await user.keyboard("{Meta>}{Shift>}[Equal]{/Shift}{/Meta}");
    expect(onZoomIn).not.toHaveBeenCalled();
    await user.keyboard("{Meta>}[Equal]{/Meta}");
    expect(onZoomIn).toHaveBeenCalledTimes(1);
  });

  it("opens with ⌘K, finds an action by a Korean keyword, and closes after running it", async () => {
    const user = userEvent.setup();
    const run = vi.fn();
    render(<Harness onNavigate={vi.fn()} run={run} />);

    await user.keyboard("{Meta>}[KeyK]{/Meta}");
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

    await user.keyboard("{Meta>}[KeyK]{/Meta}");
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

    await user.keyboard("{Meta>}[KeyK]{/Meta}");
    await user.type(screen.getByRole("combobox"), `${word}{Enter}`);

    expect(onNavigate).toHaveBeenCalledWith(route);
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

    await user.keyboard("{Meta>}[KeyK]{/Meta}");
    await user.type(screen.getByRole("combobox"), "렌더링 마무리");
    const option = await screen.findByRole("option", { name: /렌더링/ });
    expect(option.querySelector("mark")?.textContent).toBe("렌더링 마무리");
    expect(searchTranscripts).toHaveBeenCalledOnce();
    await user.keyboard("{Enter}");

    expect(onOpenTranscript).toHaveBeenCalledWith(said, "렌더링 마무리");
  });

  it("says that nothing matches only after the transcripts were searched", async () => {
    const user = userEvent.setup();
    render(<Harness onNavigate={vi.fn()} run={vi.fn()} />);

    await user.keyboard("{Meta>}[KeyK]{/Meta}");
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
    await user.keyboard("{Meta>}[KeyK]{/Meta}");
    const field = screen.getByRole("combobox") as HTMLInputElement;
    const compose = (value: string) =>
      fireEvent.change(field, { target: { value } });
    const options = () =>
      screen.getAllByRole("option").map((option) => option.textContent);

    compose("회의");
    await screen.findByRole("option", { name: /회의록/ });
    const listed = options();
    expect(listed[0]).toBe("Meetings⌘3");

    compose("회읠");
    expect(field.value).toBe("회읠");
    expect(options()).toEqual(listed);
    await waitFor(() =>
      expect(searchTranscripts).toHaveBeenLastCalledWith("회읠", 12),
    );
    expect(options()).toEqual(listed);
    await user.keyboard("{Enter}");
    expect(onNavigate).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();

    compose("회의록");
    expect(options()).toEqual([expect.stringContaining("회의록")]);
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
    await user.keyboard("{Meta>}[KeyK]{/Meta}");
    await user.type(screen.getByRole("combobox"), "roadmap");
    const all = await screen.findByRole("option", {
      name: "Show all 30 transcripts",
    });
    expect(screen.getAllByRole("option")).toHaveLength(13);
    expect(screen.getAllByRole("option")[12]).toBe(all);
    await user.click(all);

    expect(onOpenTranscript).toHaveBeenCalledWith(said[0], "roadmap");
  });

  it("says that transcripts in iCloud were not searched", async () => {
    const user = userEvent.setup();
    searchTranscripts.mockResolvedValue(answer([], 120));
    render(<Harness onNavigate={vi.fn()} run={vi.fn()} />);

    await user.keyboard("{Meta>}[KeyK]{/Meta}");
    await user.type(screen.getByRole("combobox"), "roadmap");

    expect(await screen.findByText("Nothing matches on this Mac")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(
      "120 transcripts are in iCloud and were not searched",
    );
  });

  it("does not say that nothing matches when the search failed", async () => {
    const user = userEvent.setup();
    searchTranscripts.mockRejectedValue(new Error("no folder"));
    render(<Harness onNavigate={vi.fn()} run={vi.fn()} />);

    await user.keyboard("{Meta>}[KeyK]{/Meta}");
    await user.type(screen.getByRole("combobox"), "roadmap");

    expect(
      await screen.findByText("Could not search the transcripts"),
    ).toBeTruthy();
  });

  it("offers only what the words really name", async () => {
    const user = userEvent.setup();
    render(<Harness onNavigate={vi.fn()} run={vi.fn()} />);

    await user.keyboard("{Meta>}[KeyK]{/Meta}");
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
    await user.keyboard("{Meta>}[KeyK]{/Meta}");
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

    await user.keyboard("{Meta>}[KeyK]{/Meta}");
    await user.click(screen.getByText("Start input"));

    expect(run).not.toHaveBeenCalled();
  });
});

describe("useAppShortcuts", () => {
  it("opens pages by physical number key and settings with ⌘,", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    render(<Harness onNavigate={onNavigate} run={vi.fn()} />);

    await user.keyboard("{Meta>}[Digit2][Comma]{/Meta}");
    await user.keyboard("{Meta>}{Shift>}[Digit3]{/Shift}{/Meta}[Digit4]");

    expect(onNavigate.mock.calls).toEqual([["transcripts"], ["settings"]]);
  });
});
