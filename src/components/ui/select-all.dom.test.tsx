// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SelectAll } from "./select-all";

afterEach(cleanup);

describe("SelectAll", () => {
  const box = () => screen.getByRole("checkbox", { name: "Select all" });

  it("completes a partial selection first and clears a full one", () => {
    const onSelectAll = vi.fn();
    const onClear = vi.fn();
    const list = (selected: number) => (
      <SelectAll
        total={3}
        selected={selected}
        onSelectAll={onSelectAll}
        onClear={onClear}
      />
    );
    const { rerender } = render(list(0));
    expect(box().getAttribute("aria-checked")).toBe("false");

    rerender(list(1));
    expect(box().getAttribute("aria-checked")).toBe("mixed");
    fireEvent.click(box());
    expect(onSelectAll).toHaveBeenCalledOnce();
    expect(onClear).not.toHaveBeenCalled();

    rerender(list(3));
    expect(box().getAttribute("aria-checked")).toBe("true");
    fireEvent.click(box());
    expect(onClear).toHaveBeenCalledOnce();
    expect(onSelectAll).toHaveBeenCalledOnce();
  });

  it("stays away from a list with nothing to select together", () => {
    render(
      <SelectAll total={1} selected={0} onSelectAll={vi.fn()} onClear={vi.fn()} />,
    );
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});
