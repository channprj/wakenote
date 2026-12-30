// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import type { RecentTranscript } from "@/lib/types";
import { RecentDictations } from "./RecentDictations";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
const mocks = vi.hoisted(() => ({ loadRecentDictations: vi.fn() }));
vi.mock("@/lib/tauri-client", () => ({
  loadRecentDictations: mocks.loadRecentDictations,
}));
const entry: RecentTranscript = {
  transcript_path: "/tmp/20260906/090000-dictation.txt",
  audio_path: null,
  recorded_at: "2026-09-06T09:00:00+09:00",
  text: "Please send the revised notes.",
  source: "microphone",
  source_label: "dictation",
  device_name: "Primary microphone",
};
afterEach(cleanup);
beforeEach(() => {
  mocks.loadRecentDictations.mockReset();
});

describe("Recent Dictations", () => {
  it("expands a saved result, copies its text, and opens its day in history", async () => {
    const user = userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue();
    mocks.loadRecentDictations.mockResolvedValue([entry]);
    const onOpenHistory = vi.fn();
    render(
      <RecentDictations
        snapshot={mockSnapshot()}
        onOpenHistory={onOpenHistory}
      />,
    );
    await screen.findByRole("list", { name: "Recent dictations" });
    expect(mocks.loadRecentDictations).toHaveBeenCalledWith(5);
    const row = screen.getByRole("button", {
      name: new RegExp(entry.text),
    });
    expect(row.textContent).toContain("Primary microphone");
    expect(row.getAttribute("aria-expanded")).toBe("false");
    await user.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByText("You said")).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Copy text from/ }));
    expect(writeText).toHaveBeenCalledWith(entry.text);
    expect(screen.getByRole("status").textContent).toBe("Copied");
    await user.click(
      screen.getByRole("button", { name: /^View .* in Transcripts/ }),
    );
    expect(onOpenHistory).toHaveBeenLastCalledWith(entry);
    await user.click(
      screen.getByRole("button", { name: "View all dictations" }),
    );
    expect(onOpenHistory).toHaveBeenLastCalledWith(entry);
  });

  it("shows and copies what was typed, and keeps the spoken words with it", async () => {
    const user = userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue();
    const typed = "Bitte senden Sie die Notizen.";
    mocks.loadRecentDictations.mockResolvedValue([
      {
        ...entry,
        typed: { text: typed, mode: "Business", language: "German" },
      },
      {
        ...entry,
        transcript_path: "/tmp/20260906/080000-dictation.txt",
        text: "first spoken",
        typed: { text: "First typed.", mode: "Clean up" },
      },
      {
        ...entry,
        transcript_path: "/tmp/20260906/070000-dictation.txt",
        text: "second spoken",
        typed: { text: "Second typed.", language: "German" },
      },
    ]);
    render(<RecentDictations snapshot={mockSnapshot()} />);
    const row = await screen.findByRole("button", { name: new RegExp(typed) });
    expect(row.textContent).toContain(
      " · Business, to German · Primary microphone",
    );
    expect(screen.getByText(/· Clean up · Primary/)).toBeTruthy();
    expect(screen.getByText(/· To German · Primary/)).toBeTruthy();
    await user.click(
      screen.getAllByRole("button", { name: /^Copy text from/ })[0],
    );
    expect(writeText).toHaveBeenLastCalledWith(typed);

    expect(screen.queryByText(entry.text)).toBeNull();
    await user.click(row);
    expect(screen.getByText("You said")).toBeTruthy();
    expect(screen.getByText(entry.text)).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: /^Copy what you said at/ }),
    );
    expect(writeText).toHaveBeenLastCalledWith(entry.text);
    await user.click(row);
    expect(screen.queryByText(entry.text)).toBeNull();
  });

  it("shows an empty state and retries a failed history read", async () => {
    const user = userEvent.setup();
    mocks.loadRecentDictations
      .mockRejectedValueOnce(new Error("Disk unavailable"))
      .mockResolvedValue([]);
    render(
      <RecentDictations snapshot={mockSnapshot()} onOpenHistory={() => {}} />,
    );
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "Could not load recent dictations: Disk unavailable",
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No recent dictations/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("refreshes after a completed transcript and ignores a stale storage-root response", async () => {
    let resolveOld!: (entries: RecentTranscript[]) => void;
    mocks.loadRecentDictations.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveOld = resolve;
      }),
    );
    const snapshot = mockSnapshot();
    const view = render(<RecentDictations snapshot={snapshot} />);
    const next = {
      ...snapshot,
      settings: { ...snapshot.settings, save_root: "/new-root" },
    };
    mocks.loadRecentDictations.mockResolvedValue([]);
    view.rerender(<RecentDictations snapshot={next} />);
    await screen.findByText(/No recent dictations/);
    await act(async () => {
      resolveOld([entry]);
    });
    expect(screen.queryByRole("list")).toBeNull();
    mocks.loadRecentDictations.mockResolvedValue([entry]);
    view.rerender(
      <RecentDictations snapshot={{ ...next, recent_transcripts: [entry] }} />,
    );
    await waitFor(() => expect(screen.getByRole("list")).toBeTruthy());
  });

  it("adds the typed text to an opened row without closing it", async () => {
    const user = userEvent.setup();
    const snapshot = mockSnapshot();
    mocks.loadRecentDictations.mockResolvedValueOnce([entry]);
    const view = render(<RecentDictations snapshot={snapshot} />);
    await user.click(
      await screen.findByRole("button", { name: new RegExp(entry.text) }),
    );
    let resolve!: (entries: RecentTranscript[]) => void;
    mocks.loadRecentDictations.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const refreshed = {
      ...snapshot,
      recent_transcripts: [...snapshot.recent_transcripts],
    };
    view.rerender(<RecentDictations snapshot={refreshed} />);
    expect(screen.getByText(entry.text)).toBeTruthy();
    await act(async () =>
      resolve([{ ...entry, typed: { text: "Typed words.", mode: "Business" } }]),
    );
    expect(
      screen
        .getByRole("button", { name: /Typed words/ })
        .getAttribute("aria-expanded"),
    ).toBe("true");
    expect(screen.getByText("You said")).toBeTruthy();
  });

  it("keeps the empty state while it looks again", async () => {
    const snapshot = mockSnapshot();
    mocks.loadRecentDictations.mockResolvedValueOnce([]);
    const view = render(<RecentDictations snapshot={snapshot} />);
    expect(screen.getByRole("status").textContent).toContain("Loading");
    await screen.findByText(/No recent dictations/);
    mocks.loadRecentDictations.mockReturnValueOnce(new Promise(() => {}));
    view.rerender(
      <RecentDictations snapshot={{ ...snapshot, recent_transcripts: [] }} />,
    );
    expect(screen.getByText(/No recent dictations/)).toBeTruthy();
    expect(screen.queryByText(/Loading/)).toBeNull();
  });

  it("reports clipboard errors without claiming a copy succeeded", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(
      new Error("Clipboard unavailable"),
    );
    mocks.loadRecentDictations.mockResolvedValue([entry]);
    render(<RecentDictations snapshot={mockSnapshot()} />);
    await screen.findByRole("list");
    await user.click(screen.getByRole("button", { name: /^Copy text from/ }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Could not copy to the clipboard",
      ),
    );
    expect(screen.getByRole("status").textContent).toBe("");
  });
});
