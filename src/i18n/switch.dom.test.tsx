// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "@/App";
import { TooltipProvider } from "@/components/ui/tooltip";
import { devFixtures } from "@/lib/dev-fixtures";
import { SETTINGS_SECTIONS } from "@/lib/navigation";
import { saveSettingsPatch, seedBrowserFixtures } from "@/lib/tauri-client";
import { seedBrowserWebhookHistory } from "@/lib/webhook-history";
import { setLanguage, t, type Text, translate } from ".";

const PAGES = [
  "Capture",
  "Transcripts",
  "Meetings",
  "Reports",
  "Activity",
  "Webhooks",
] as const;

beforeEach(() => {
  // Elapsed times would differ between the two visits.
  vi.useFakeTimers({ toFake: ["Date"] });
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  seedBrowserFixtures(devFixtures());
  seedBrowserWebhookHistory();
});
afterEach(() => {
  cleanup();
  act(() => setLanguage("en"));
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** What a page shows and what it tells a screen reader, without the meters. */
function words() {
  const page = document.body.cloneNode(true) as HTMLElement;
  // Shows the saved choice, which differs between the two apps.
  page
    .querySelector(`[role=combobox][aria-label="${t("App language")}"]`)
    ?.remove();
  const names = [
    ...page.querySelectorAll("[aria-label], [placeholder], [title]"),
  ]
    .filter((element) => !element.closest("[role=meter], [role=progressbar]"))
    .flatMap((element) =>
      ["aria-label", "placeholder", "title"].map((name) =>
        element.getAttribute(name),
      ),
    );
  return [page.textContent, ...names].join("\n");
}

async function openApp(language: "en" | "ko") {
  await saveSettingsPatch({
    app_language: language,
    permission_onboarding_seen: true,
    pause_all: true,
  });
  render(
    <TooltipProvider>
      <App />
    </TooltipProvider>,
  );
  await screen.findByRole("button", { name: t("Settings") });
}

/** Until the page has what it loads. */
async function settled() {
  let before: string;
  do {
    before = words();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  } while (before !== words());
}

async function open(role: "button" | "tab", name: Text) {
  // The sidebar adds to a page how many of its items need attention.
  const target = screen.getAllByRole(role, {
    name: (shown) => shown.startsWith(translate(name)),
  })[0];
  // A tab opens when it gets the focus, a button when it is clicked.
  await act(async () => (role === "tab" ? target.focus() : target.click()));
  if (role === "tab") {
    expect(target.getAttribute("aria-selected")).toBe("true");
  }
}

async function visitEachPage(visit: (page: string) => Promise<void> | void) {
  for (const page of PAGES) {
    await open("button", page);
    await visit(page);
  }
  await open("button", "Settings");
  for (const { label } of SETTINGS_SECTIONS) {
    await open("tab", label);
    await visit(`Settings › ${label}`);
  }
}

it("reads the same after a switch as in an app that opened in Korean", async () => {
  await openApp("ko");
  const opened = new Map<string, string>();
  await visitEachPage(async (page) => {
    await settled();
    opened.set(page, words());
  });
  cleanup();

  act(() => setLanguage("en"));
  await openApp("en");
  await visitEachPage(async (page) => {
    await settled();
    expect(words(), page).not.toBe(opened.get(page));
    act(() => setLanguage("ko"));
    expect(words(), page).toBe(opened.get(page));
    act(() => setLanguage("en"));
  });
  // It opens every page twice, which takes longer than most tests may.
}, 30_000);
