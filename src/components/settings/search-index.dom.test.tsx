// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import { SETTINGS_SECTIONS } from "@/lib/navigation";
import { SETTINGS_SEARCH } from "./search";
import { SettingsSectionContent } from "./SettingsPage";
import { settingId } from "./setting-id";
import type { SettingsActions } from "./types";

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as typeof ResizeObserver;
});
afterEach(cleanup);

const actions = new Proxy({} as SettingsActions, {
  get: () => vi.fn().mockResolvedValue(null),
});

describe("settings search index", () => {
  it.each(SETTINGS_SECTIONS.map(({ id }) => id))(
    "finds every row on the %s page",
    (section) => {
      const { container } = render(
        <SettingsSectionContent
          section={section}
          snapshot={mockSnapshot()}
          actions={actions}
        />,
      );
      const indexed = new Set(
        SETTINGS_SEARCH.filter((entry) => entry.section === section).map(
          ({ label }) => settingId(label),
        ),
      );
      const missing = [...container.querySelectorAll("[data-setting]")]
        .map((row) => row.getAttribute("data-setting")!)
        .filter((id) => !indexed.has(id));

      expect(missing).toEqual([]);
    },
  );

  it("uses each label once per page, so a jump reaches the right row", () => {
    const ids = SETTINGS_SEARCH.map(
      ({ section, label }) => `${section}/${settingId(label)}`,
    );
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  });
});
