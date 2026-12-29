// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useFocusKeeper } from "./use-focus-keeper";

afterEach(cleanup);

function Harness() {
  useFocusKeeper();
  const [rows, setRows] = useState(["one", "two", "three"]);
  const [page, setPage] = useState("list");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <main>
      {page === "list" ? (
        <section>
          <p>Some text</p>
          <ul>
            {rows.map((row) => (
              <li key={row}>
                <button type="button">Open {row}</button>
                <button
                  type="button"
                  onClick={() => setRows(rows.filter((name) => name !== row))}
                >
                  Hide {row}
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setTimeout(() => setBusy(false), 10);
            }}
          >
            Refresh
          </button>
          <button type="button" onClick={() => setOpen(true)}>
            Edit
          </button>
          <button type="button" onClick={() => setPage("reader")}>
            Read
          </button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent>
              <DialogTitle>Edit</DialogTitle>
              <DialogDescription>Edit it</DialogDescription>
            </DialogContent>
          </Dialog>
        </section>
      ) : (
        <article>
          <div data-slot="page-body" tabIndex={-1}>
            Words
          </div>
        </article>
      )}
    </main>
  );
}

const focused = () => document.activeElement?.textContent;
const focus = (name: string) => screen.getByRole("button", { name }).focus();

describe("useFocusKeeper", () => {
  it("moves to the same action of the next row, or of the last one", async () => {
    render(<Harness />);
    focus("Hide two");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(focused()).toBe("Hide three"));
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(focused()).toBe("Hide one"));
  });

  it("returns to the control that opened a dialog", async () => {
    render(<Harness />);
    focus("Edit");
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(
      true,
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(focused()).toBe("Edit"));
  });

  it("returns to a control that was disabled while it worked", async () => {
    render(<Harness />);
    focus("Refresh");
    await userEvent.keyboard("{Enter}");
    screen.getByRole("button", { name: "Refresh" }).blur();
    await waitFor(() => expect(focused()).toBe("Refresh"));
  });

  it("starts on the new page's text when a page is replaced", async () => {
    render(<Harness />);
    focus("Read");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(focused()).toBe("Words"));
  });

  it("leaves focus alone after a click on text", async () => {
    render(<Harness />);
    focus("Open one");
    await userEvent.click(screen.getByText("Some text"));
    focus("Hide three");
    screen.getByRole("button", { name: "Hide three" }).blur();
    await Promise.resolve();
    document.querySelector("li")?.remove();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(document.activeElement).toBe(document.body);
  });
});
