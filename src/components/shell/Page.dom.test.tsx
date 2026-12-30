// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Page } from "./Page";

afterEach(cleanup);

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
});
