// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { primaryModifierEventInit } from "@/lib/primary-modifier";
import { devFixtures } from "@/lib/dev-fixtures";
import {
  loadListVisibility,
  seedBrowserFixtures,
  setListVisibility,
  trashMeetings,
} from "@/lib/tauri-client";
import { OpenPassageContext } from "./PassageTime";
import { ReportReader } from "./ReportReader";

// The meeting is read after the report is on screen.
vi.mock("@/lib/tauri-client", async (original) => {
  const client = await original<typeof import("@/lib/tauri-client")>();
  return {
    ...client,
    loadListVisibility: () =>
      new Promise((resolve) => setTimeout(resolve, 10)).then(
        client.loadListVisibility,
      ),
  };
});

const PILOT = "fixture-meeting-named";

Object.defineProperty(HTMLElement.prototype, "scrollTo", {
  configurable: true,
  value: () => {},
});
Range.prototype.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
afterEach(cleanup);

function openReport(content: string, meeting = true) {
  const fixtures = devFixtures(new Date("2026-08-24T12:00:00+09:00"));
  const [{ item }] = fixtures.reports;
  const report = {
    ...item,
    meeting: meeting ? { id: PILOT, title: "Pilot call" } : null,
  };
  seedBrowserFixtures({ ...fixtures, reports: [{ item: report, content }] });
  const onOpen = vi.fn();
  const show = () =>
    render(
      <OpenPassageContext value={onOpen}>
        <ReportReader
          entry={{
            key: "report:pilot",
            kind: "summary",
            createdAt: item.created_at,
            report,
            run: null,
            sourceRun: null,
          }}
          hidden={false}
          blockers={{ summary: null, detailed_report: null }}
          actions={{
            open: () => {},
            cancel: () => {},
            runAgain: () => {},
            download: async () => {},
            setHidden: async () => true,
            openIntegrations: () => {},
          }}
          onBack={() => {}}
        />
      </OpenPassageContext>,
    );
  return { onOpen, show };
}
const times = () => screen.queryAllByRole("button", { name: /^Open \d/ });

describe("times in the report of a meeting", () => {
  it("open the passage that starts there, and stay text otherwise", async () => {
    const { onOpen, show } = openReport(
      "# Pilot\n\n- Starts on Monday. [3:12]\n- **Two weeks [4:16]** [9:59]\n\n" +
        "| Who | When |\n| --- | --- |\n| B | [4:16] |\n\n" +
        "`[4:16]` and [4:16](https://example.com) and 4:16\n",
    );
    show();
    await waitFor(() =>
      expect(times().map((time) => time.ariaLabel)).toEqual([
        "Open 3:12 in the meeting",
        "Open 4:16 in the meeting",
        "Open 4:16 in the meeting",
      ]),
    );
    const article = screen.getByRole("article");
    expect(article.textContent).toContain("Two weeks [4:16] [9:59]");
    await userEvent.click(times()[1]);
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(PILOT, 256_000);
  });

  it("are copied as text", async () => {
    const user = userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue();
    openReport("# Pilot\n\nStarts on Monday. [3:12]").show();
    await waitFor(() => expect(times()).toHaveLength(1));
    await user.click(
      screen.getByRole("button", { name: "Copy report Markdown" }),
    );
    expect(writeText).toHaveBeenCalledWith(
      "# Pilot\n\nStarts on Monday. [3:12]",
    );
  });

  it("can still be found with the text around them", async () => {
    openReport("# Pilot\n\nMonday [3:12] and Tuesday [4:16].").show();
    await waitFor(() => expect(times()).toHaveLength(2));
    // jsdom has no highlights, so the step selects what was found.
    fireEvent.keyDown(window, { code: "KeyF", ...primaryModifierEventInit() });
    await userEvent.keyboard("[[3:12] and");
    await waitFor(() => expect(screen.getByText("1 of 1")).toBeTruthy());
    await userEvent.keyboard("{Enter}");
    expect(getSelection()?.toString()).toBe("[3:12] and");
    const start = getSelection()!.getRangeAt(0).startContainer;
    expect(times()[0].contains(start)).toBe(true);
  });

  it("stay text when the meeting is hidden, gone, or not the source", async () => {
    const content = "# Pilot\n\nMonday. [3:12]";
    const settled = async (view: ReturnType<typeof render>) => {
      await screen.findByText(/Monday\./);
      await loadListVisibility();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(screen.getByRole("article").textContent).toContain(
        "Monday. [3:12]",
      );
      expect(times()).toHaveLength(0);
      view.unmount();
    };
    const hidden = openReport(content);
    await setListVisibility({
      targets: [{ kind: "meeting", id: PILOT }],
      hidden: true,
    });
    await settled(hidden.show());

    const gone = openReport(content);
    await trashMeetings([PILOT]);
    await settled(gone.show());

    await settled(openReport(content, false).show());
  });
});
