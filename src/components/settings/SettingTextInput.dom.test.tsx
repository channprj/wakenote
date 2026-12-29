// @vitest-environment jsdom

import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { installSettingsDom } from "@/test-fixtures/settings-harness";
import { SettingTextInput } from "./SettingTextInput";

installSettingsDom();

const input = () => screen.getByRole("textbox") as HTMLInputElement;

describe("SettingTextInput", () => {
  it("keeps text typed while an earlier save is running", async () => {
    let finish = () => {};
    const onSave = vi.fn(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const user = userEvent.setup();
    const { rerender } = render(
      <SettingTextInput label="Model" value="old" onSave={onSave} />,
    );
    await user.clear(input());
    await user.type(input(), "new{Enter}er");
    rerender(<SettingTextInput label="Model" value="new" onSave={onSave} />);
    await act(async () => finish());
    expect(input().value).toBe("newer");
    await user.tab();
    expect(onSave.mock.calls).toEqual([["new"], ["newer"]]);
  });

  it("reverts on Escape, and does not save an empty required value", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    render(<SettingTextInput label="Model" value="old" onSave={onSave} />);
    await user.type(input(), "er{Escape}");
    expect(input().value).toBe("old");
    await user.clear(input());
    await user.tab();
    expect(input().value).toBe("old");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("saves an empty value where blank has a meaning", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    render(
      <SettingTextInput label="Model" value="old" allowEmpty onSave={onSave} />,
    );
    await user.clear(input());
    await user.keyboard("{Enter}");
    expect(onSave).toHaveBeenCalledExactlyOnceWith("");
  });

  it("offers a reset only while another value is saved", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    const field = (value: string) => (
      <SettingTextInput
        label="Model"
        value={value}
        defaultValue="standard"
        onSave={onSave}
      />
    );
    const { rerender } = render(field("mine"));
    await user.click(
      screen.getByRole("button", { name: "Reset Model to default" }),
    );
    expect(onSave).toHaveBeenCalledExactlyOnceWith("standard");
    rerender(field("standard"));
    expect(screen.queryByRole("button")).toBeNull();
  });
});
