// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useFindShortcut } from "./use-find-shortcut";

afterEach(cleanup);

function Field({ dialog }: { dialog?: "open" | "closed" }) {
  const field = useRef<HTMLInputElement>(null);
  useFindShortcut(field);
  return (
    <>
      <input ref={field} defaultValue="standup" />
      {dialog ? <div role="dialog" data-state={dialog} /> : null}
    </>
  );
}

const press = (init: KeyboardEventInit) =>
  fireEvent.keyDown(document.body, { code: "KeyF", ...init });
const field = () => screen.getByRole<HTMLInputElement>("textbox");

describe("useFindShortcut", () => {
  it("selects the field's text with Command, in any layout", () => {
    render(<Field />);
    for (const key of ["ㄹ", "f"]) {
      field().blur();
      field().setSelectionRange(0, 0);
      // Not prevented would mean that the app left the key to the browser.
      expect(press({ metaKey: true, key })).toBe(false);
      expect(document.activeElement).toBe(field());
      expect(field().selectionEnd).toBe("standup".length);
    }
  });

  it("leaves Control to the cursor and Control+Command to full screen", () => {
    render(<Field />);
    expect(press({ ctrlKey: true, key: "f" })).toBe(true);
    expect(press({ ctrlKey: true, metaKey: true, key: "f" })).toBe(true);
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves other keys, words in progress, and dialogs alone", () => {
    const view = render(<Field />);
    press({ key: "f" });
    press({ metaKey: true, shiftKey: true });
    press({ metaKey: true, altKey: true });
    press({ metaKey: true, isComposing: true });
    press({ metaKey: true, code: "KeyG" });
    view.rerender(<Field dialog="open" />);
    press({ metaKey: true });
    expect(document.activeElement).toBe(document.body);

    view.rerender(<Field dialog="closed" />);
    press({ metaKey: true });
    expect(document.activeElement).toBe(field());
  });

  it("runs a callback instead, and stops with its component", () => {
    const show = vi.fn();
    const view = render(<Caller onFind={show} />);
    press({ metaKey: true });
    expect(show).toHaveBeenCalledOnce();
    view.rerender(<Caller onFind={null} />);
    expect(press({ metaKey: true })).toBe(true);
    view.rerender(<Caller onFind={show} />);
    view.unmount();
    press({ metaKey: true });
    expect(show).toHaveBeenCalledOnce();
  });
});

function Caller({ onFind }: { onFind: (() => void) | null }) {
  useFindShortcut(onFind);
  return null;
}
