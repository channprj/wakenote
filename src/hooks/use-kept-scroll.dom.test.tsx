// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, expect, it } from "vitest";
import { forgetScroll, useKeptScroll } from "./use-kept-scroll";

afterEach(cleanup);

function Page({ name, ready }: { name: string; ready?: boolean }) {
  const body = useRef<HTMLDivElement>(null);
  useKeptScroll(body, name, ready);
  return <div ref={body} role="region" aria-label="body" />;
}

it("returns a page to its place once its content is there", () => {
  const body = () => screen.getByRole("region", { name: "body" });
  const first = render(<Page name="a" />);
  body().scrollTop = 420;
  first.unmount();

  const other = render(<Page name="b" />);
  expect(body().scrollTop).toBe(0);
  other.unmount();

  const again = render(<Page name="a" ready={false} />);
  expect(body().scrollTop).toBe(0);
  again.rerender(<Page name="a" ready />);
  expect(body().scrollTop).toBe(420);
  again.unmount();

  forgetScroll("a");
  render(<Page name="a" />);
  expect(body().scrollTop).toBe(0);
});
