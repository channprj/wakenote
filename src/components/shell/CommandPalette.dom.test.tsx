// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MicIcon } from "lucide-react";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { useAppShortcuts } from "@/hooks/use-app-shortcuts";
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

function Harness({
  onNavigate,
  run,
  disabled = false,
}: {
  onNavigate: (route: string) => void;
  run: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  useAppShortcuts({
    onNavigate,
    onToggleCommands: () => setOpen((value) => !value),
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
    />
  );
}

describe("CommandPalette", () => {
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

  it("offers only what the words really name", async () => {
    const user = userEvent.setup();
    render(<Harness onNavigate={vi.fn()} run={vi.fn()} />);

    await user.keyboard("{Meta>}[KeyK]{/Meta}");
    await user.type(screen.getByRole("combobox"), "summarize");
    expect(screen.queryAllByRole("option")).toEqual([]);
    await user.clear(screen.getByRole("combobox"));
    await user.type(screen.getByRole("combobox"), "storage");
    expect(screen.getAllByRole("option")[0].textContent).toBe(
      "StorageSettings",
    );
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
