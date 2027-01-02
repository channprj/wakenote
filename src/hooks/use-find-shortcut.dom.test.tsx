// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { primaryModifierEventInit, usesMetaModifier } from "@/lib/primary-modifier";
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
      expect(press({ ...primaryModifierEventInit(), key })).toBe(false);
      expect(document.activeElement).toBe(field());
      expect(field().selectionEnd).toBe("standup".length);
    }
  });

  it("leaves Control to the cursor and Control+Command to full screen", () => {
    render(<Field />);
    if (usesMetaModifier()) {
      expect(press({ ctrlKey: true, key: "f" })).toBe(true);
    } else {
      expect(press({ metaKey: true, key: "f" })).toBe(true);
    }
    expect(press({ ctrlKey: true, metaKey: true, key: "f" })).toBe(true);
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves other keys, words in progress, and dialogs alone", () => {
    const view = render(<Field />);
    press({ key: "f" });
    press({ ...primaryModifierEventInit(), shiftKey: true });
    press({ ...primaryModifierEventInit(), altKey: true });
    press({ ...primaryModifierEventInit(), isComposing: true });
    press({ ...primaryModifierEventInit(), code: "KeyG" });
    view.rerender(<Field dialog="open" />);
    press({ ...primaryModifierEventInit() });
    expect(document.activeElement).toBe(document.body);

    view.rerender(<Field dialog="closed" />);
    press({ ...primaryModifierEventInit() });
    expect(document.activeElement).toBe(field());
  });

  it("runs a callback instead, and stops with its component", () => {
    const show = vi.fn();
    const view = render(<Caller onFind={show} />);
    press({ ...primaryModifierEventInit() });
    expect(show).toHaveBeenCalledOnce();
    view.rerender(<Caller onFind={null} />);
    expect(press({ ...primaryModifierEventInit() })).toBe(true);
    view.rerender(<Caller onFind={show} />);
    view.unmount();
    press({ ...primaryModifierEventInit() });
    expect(show).toHaveBeenCalledOnce();
  });
});

function Caller({ onFind }: { onFind: (() => void) | null }) {
  useFindShortcut(onFind);
  return null;
}
