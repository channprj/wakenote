// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLayoutEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useFocusKeeper } from "./use-focus-keeper";

afterEach(cleanup);

/** Ends the work that a button started. */
let finish = () => {};

function Harness() {
  useFocusKeeper();
  const [rows, setRows] = useState(["one", "two", "three"]);
  const [page, setPage] = useState("list");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const work = () => {
    setBusy(true);
    finish = () => setBusy(false);
  };
  return (
    <main>
      <button
        type="button"
        data-active="true"
        onClick={() => setPage("reader")}
      >
        Sidebar
      </button>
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
          <button type="button" disabled={busy} onClick={work}>
            Refresh
          </button>
          <button type="button" onClick={() => setOpen(true)}>
            Edit
          </button>
          <button type="button" onClick={() => setPage("reader")}>
            Read
          </button>
          <div data-slot="page-body" tabIndex={-1}>
            <button type="button" onClick={() => setPage("loading")}>
              Load
            </button>
          </div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent>
              <DialogTitle>Edit</DialogTitle>
              <DialogDescription>Edit it</DialogDescription>
              <button type="button" disabled={busy} onClick={work}>
                Save
              </button>
            </DialogContent>
          </Dialog>
        </section>
      ) : page === "loading" ? null : (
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

/** Browsers drop focus from a control that becomes disabled. jsdom keeps it,
 * and does not let a disabled control blur either. */
function dropFocus() {
  const button = document.activeElement as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  button.disabled = false;
  button.blur();
  button.disabled = true;
  expect(document.activeElement).toBe(document.body);
}

describe("useFocusKeeper", () => {
  it("moves to the same action of the next row, or of the last one", async () => {
    render(<Harness />);
    focus("Hide two");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(focused()).toBe("Hide three"));
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(focused()).toBe("Hide one"));
  });

  it("keeps the place of a control that had the focus before", async () => {
    function First() {
      useLayoutEffect(() => focus("Edit"), []);
      return null;
    }
    render(
      <>
        <Harness />
        <First />
      </>,
    );
    act(() => screen.getByRole("button", { name: "Edit" }).click());
    await screen.findByRole("dialog");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(focused()).toBe("Edit"));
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
    dropFocus();
    act(() => finish());
    await waitFor(() => expect(focused()).toBe("Refresh"));
  });

  it("stays in the dialog while its button is disabled", async () => {
    render(<Harness />);
    focus("Edit");
    await userEvent.keyboard("{Enter}");
    focus("Save");
    await userEvent.keyboard("{Enter}");
    dropFocus();
    const behind = vi.fn();
    screen.getByText("Edit", { selector: "main button" }).onfocus = behind;
    document.body.append(document.createElement("i"));
    await new Promise((resolve) => setTimeout(resolve, 5));
    act(() => finish());
    await waitFor(() => expect(focused()).toBe("Save"));
    expect(behind).not.toHaveBeenCalled();
  });

  it("returns to the dialog that ⌘K opened over", async () => {
    let openPalette = () => {};
    function OverDialog() {
      useFocusKeeper();
      const [open, setOpen] = useState(false);
      openPalette = () => setOpen(true);
      return (
        <>
          <Dialog open>
            <DialogContent aria-describedby={undefined}>
              <DialogTitle>Correct a word</DialogTitle>
              <input aria-label="Correct spelling" />
            </DialogContent>
          </Dialog>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent aria-describedby={undefined}>
              <DialogTitle>Search</DialogTitle>
              <input aria-label="Command" />
            </DialogContent>
          </Dialog>
        </>
      );
    }
    render(<OverDialog />);
    screen.getByLabelText("Correct spelling").focus();
    act(() => openPalette());
    expect(document.activeElement).toBe(screen.getByLabelText("Command"));
    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByLabelText("Correct spelling"),
      ),
    );
  });

  it("starts on the new page's text when a page is replaced", async () => {
    render(<Harness />);
    focus("Read");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(focused()).toBe("Words"));
  });

  it("waits for a page that is still loading instead of the sidebar", async () => {
    render(<Harness />);
    focus("Load");
    await userEvent.keyboard("{Enter}");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(screen.getByText("Sidebar"));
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
