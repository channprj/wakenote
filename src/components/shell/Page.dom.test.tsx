// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Page } from "./Page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const body = () => document.querySelector('[data-slot="page-body"]');

describe("Page", () => {
  it("takes the keys that scroll when nothing else has focus", () => {
    const { rerender } = render(
      <Page slot="meetings" title="Meetings">
        <button type="button">Open</button>
      </Page>,
    );
    expect(document.activeElement).toBe(body());

    screen.getByRole("button", { name: "Open" }).focus();
    rerender(
      <Page slot="meeting" title="Weekly sync">
        Text
      </Page>,
    );
    expect(document.activeElement).toBe(body());
  });

  it("leaves focus with a field that is already in use", () => {
    const { rerender } = render(
      <>
        <input aria-label="Search" />
        <p>Loading</p>
      </>,
    );
    const field = screen.getByLabelText("Search");
    field.focus();
    rerender(
      <>
        <input aria-label="Search" />
        <Page slot="settings" title="Settings">
          Rows
        </Page>
      </>,
    );
    expect(document.activeElement).toBe(field);
  });

  it("lets the toolbar scroll away when the page is short", () => {
    const page = (
      <Page slot="meetings" title="Meetings" toolbar={<p>Filters</p>}>
        Rows
      </Page>
    );
    const { unmount } = render(page);
    expect(body()?.contains(screen.getByText("Filters"))).toBe(false);
    unmount();

    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }));
    render(page);
    expect(body()?.contains(screen.getByText("Filters"))).toBe(true);
  });
});
