// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "@/lib/app-state";
import type { CustomSourceEntry } from "@/lib/types";
import { CustomSourceSettings } from "./CustomSourceSettings";

afterEach(cleanup);

describe("CustomSourceSettings", () => {
  it("preserves an in-progress edit across equivalent settings refreshes", () => {
    const onPatch = vi.fn();
    const settings = {
      ...defaultSettings(),
      custom_sources: [
        {
          id: "custom-source-1",
          label: "Google Meet",
          title_patterns: ["Google Meet", "Meet"],
          auto_prompt: true,
        },
      ],
    };
    const { rerender } = render(
      <CustomSourceSettings settings={settings} onPatch={onPatch} />,
    );
    const input = screen.getByRole("textbox", {
      name: "Window title words for Google Meet",
    }) as HTMLInputElement;

    fireEvent.change(input, {
      target: { value: "Product Call, Weekly Sync" },
    });
    rerender(
      <CustomSourceSettings
        settings={{
          ...settings,
          custom_sources: settings.custom_sources.map((source) => ({
            ...source,
          })),
        }}
        onPatch={onPatch}
      />,
    );

    expect(input.value).toBe("Product Call, Weekly Sync");
    fireEvent.blur(input);
    expect(onPatch).toHaveBeenCalledWith({
      custom_sources: [
        {
          id: "custom-source-1",
          label: "Product Call",
          title_patterns: ["Product Call", "Weekly Sync"],
          auto_prompt: true,
        },
      ],
    });
  });

  it("accepts a real external custom-source change", () => {
    const settings = {
      ...defaultSettings(),
      custom_sources: [
        {
          id: "custom-source-1",
          label: "Google Meet",
          title_patterns: ["Google Meet"],
          auto_prompt: true,
        },
      ],
    };
    const { rerender } = render(
      <CustomSourceSettings settings={settings} onPatch={vi.fn()} />,
    );

    rerender(
      <CustomSourceSettings
        settings={{
          ...settings,
          custom_sources: [
            {
              ...settings.custom_sources[0],
              label: "Zoom",
              title_patterns: ["Zoom", "Zoom Meeting"],
            },
          ],
        }}
        onPatch={vi.fn()}
      />,
    );

    expect(
      (
        screen.getByRole("textbox", {
          name: "Window title words for Zoom",
        }) as HTMLInputElement
      ).value,
    ).toBe("Zoom, Zoom Meeting");
  });

  const slack = {
    id: "custom-source-1",
    label: "Slack",
    title_patterns: ["Slack"],
    auto_prompt: true,
  };
  function renderSources(custom_sources: CustomSourceEntry[]) {
    const onPatch = vi.fn();
    render(
      <CustomSourceSettings
        settings={{ ...defaultSettings(), custom_sources }}
        onPatch={onPatch}
      />,
    );
    return onPatch;
  }

  it("lets a comma be typed and saves on Enter", async () => {
    const onPatch = renderSources([slack]);
    await userEvent.type(screen.getByRole("textbox"), ", Huddle{Enter}");
    expect(onPatch).toHaveBeenCalledExactlyOnceWith({
      custom_sources: [{ ...slack, title_patterns: ["Slack", "Huddle"] }],
    });
  });

  it("adds a source only once it has words", async () => {
    const user = userEvent.setup();
    const onPatch = renderSources([]);
    await user.click(screen.getByRole("button", { name: "Add source" }));
    await user.keyboard("{Escape}");
    expect(onPatch).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Add source" }));
    await user.keyboard("Discord{Enter}");
    expect(onPatch).toHaveBeenCalledExactlyOnceWith({
      custom_sources: [
        {
          id: "custom-source-1",
          label: "Discord",
          title_patterns: ["Discord"],
          auto_prompt: true,
        },
      ],
    });
  });

  it("keeps the saved words when the field is left empty", async () => {
    const user = userEvent.setup();
    const onPatch = renderSources([slack]);
    const input = screen.getByRole<HTMLInputElement>("textbox");
    await user.clear(input);
    await user.tab();
    expect(onPatch).not.toHaveBeenCalled();
    expect(input.value).toBe("Slack");
  });

  it("removes a source and puts it back with Undo", async () => {
    const user = userEvent.setup();
    const onPatch = renderSources([slack]);
    render(<Toaster />);
    await user.click(screen.getByRole("button", { name: "Remove Slack" }));
    expect(onPatch).toHaveBeenLastCalledWith({ custom_sources: [] });
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(onPatch).toHaveBeenLastCalledWith({ custom_sources: [slack] });
  });
});
