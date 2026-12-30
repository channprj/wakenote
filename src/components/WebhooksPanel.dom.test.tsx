// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "@/lib/app-state";
import {
  WEBHOOK_HISTORY_WINDOW_MS,
  type WebhookHistoryDetail,
  type WebhookHistoryEntry,
  type WebhookHistoryPage,
  type WebhookRetryResult,
} from "@/lib/webhook-history";
import { WebhooksPanel } from "./WebhooksPanel";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  retry: vi.fn(),
  detail: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@/lib/webhook-history", async (original) => ({
  ...(await original<typeof import("@/lib/webhook-history")>()),
  listWebhookHistory: api.list,
  retryWebhookHistory: api.retry,
  getWebhookHistoryDetail: api.detail,
}));
vi.mock("sonner", () => ({
  toast: { warning: api.warning, error: api.error },
}));

const settings = {
  ...defaultSettings().live_transcription_webhook,
  enabled: true,
  endpoint_url: "https://example.com/hook?key=private",
};

/** The id doubles as the transcript text, which names the row on screen. */
function entry(
  id: string,
  patch: Partial<WebhookHistoryEntry> = {},
): WebhookHistoryEntry {
  return {
    event_id: id,
    created_at_ms: Date.now() - 1_000,
    updated_at_ms: Date.now(),
    status: "failed",
    endpoint_origin: "https://example.com",
    payload_format: "text_only",
    body_bytes: 42,
    transcript_preview: `Text of ${id}`,
    attempt_count: 4,
    cycle_attempt: 4,
    manual_retries: 0,
    http_status: 503,
    error_kind: "http",
    elapsed_ms: 180,
    retry_blocked_reason: null,
    ...patch,
  };
}
const delivered = (id: string, patch: Partial<WebhookHistoryEntry> = {}) =>
  entry(id, {
    status: "succeeded",
    http_status: 204,
    error_kind: null,
    attempt_count: 1,
    retry_blocked_reason: "not_failed",
    ...patch,
  });

function page(
  entries: WebhookHistoryEntry[],
  patch: Partial<WebhookHistoryPage> = {},
): WebhookHistoryPage {
  const counts = {
    queued: 0,
    sending: 0,
    retrying: 0,
    succeeded: 0,
    failed: 0,
    cancelled: 0,
    dropped: 0,
  };
  for (const item of entries) counts[item.status] += 1;
  return {
    entries,
    counts,
    page: 1,
    page_size: 50,
    page_count: 1,
    total: entries.length,
    now_ms: Date.now(),
    storage_warning: false,
    ...patch,
  };
}
const detail = (
  id: string,
  patch: Partial<WebhookHistoryDetail> = {},
): WebhookHistoryDetail => ({
  event_id: id,
  created_at_ms: Date.now() - 1_000,
  transcript_text: `Full text of ${id}`,
  payload: `Full text of ${id}`,
  ...patch,
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function mount(patch: Partial<typeof settings> = {}) {
  const onOpenSettings = vi.fn();
  const view = render(
    <WebhooksPanel
      settings={{ ...settings, ...patch }}
      onOpenSettings={onOpenSettings}
    />,
  );
  return { ...view, onOpenSettings };
}
const row = (id: string) =>
  document.querySelector<HTMLElement>(`[data-event-id="${id}"]`);
const toggle = (id: string) =>
  fireEvent.click(row(id)!.querySelector("button[aria-expanded]")!);
const inRow = (id: string) => within(row(id)!);
const shown = (id: string) => waitFor(() => expect(row(id)).toBeTruthy());
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
const openTab = (name: RegExp) =>
  fireEvent.mouseDown(screen.getByRole("tab", { name }));
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

let visibility: DocumentVisibilityState = "visible";
const setVisibility = (next: DocumentVisibilityState) =>
  act(async () => {
    visibility = next;
    document.dispatchEvent(new Event("visibilitychange"));
  });

beforeEach(() => {
  for (const mock of Object.values(api)) mock.mockReset();
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visibility,
  );
});
afterEach(() => {
  // The page keeps its filter for the next visit.
  if (screen.queryByRole("tab", { name: /^All/ })) openTab(/^All/);
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("setup", () => {
  it("explains webhooks and leads to their settings while off", async () => {
    api.list.mockResolvedValue(page([]));
    const { onOpenSettings } = mount({ enabled: false });
    expect(
      await screen.findByText("Send transcripts to another app"),
    ).toBeTruthy();
    click("Set up webhook");
    expect(onOpenSettings).toHaveBeenCalledOnce();
  });

  it("shows where transcripts go without the private part of the address", async () => {
    api.list.mockResolvedValue(page([]));
    const { onOpenSettings } = mount();
    expect(screen.getByText("On · example.com")).toBeTruthy();
    expect(document.body.textContent).not.toContain("private");
    expect(
      await screen.findByText("No deliveries in the last 24 hours"),
    ).toBeTruthy();
    click("Webhook settings");
    expect(onOpenSettings).toHaveBeenCalledOnce();
  });

  it("keeps history readable after it was turned off, without retries", async () => {
    api.list.mockResolvedValue(page([entry("one")]));
    mount({ enabled: false });
    await shown("one");
    expect(screen.getByText(/The webhook is off/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Retry/ })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("rows", () => {
  it("says what was sent, how it ended, and how often it was tried", async () => {
    api.list.mockResolvedValue(
      page([
        delivered("ok"),
        entry("bad"),
        entry("lost", {
          status: "dropped",
          http_status: null,
          error_kind: "queue_full",
          attempt_count: 0,
        }),
        delivered("empty", { transcript_preview: null }),
      ]),
    );
    mount();
    await shown("ok");
    expect(inRow("ok").getByText("Delivered")).toBeTruthy();
    expect(inRow("ok").queryByText(/attempts/)).toBeNull();
    expect(inRow("ok").queryByRole("button", { name: /^Retry/ })).toBeNull();
    expect(inRow("bad").getByText("Service unavailable (503)")).toBeTruthy();
    expect(inRow("bad").getByText("4 attempts")).toBeTruthy();
    expect(inRow("bad").getByRole("button", { name: /^Retry/ })).toBeTruthy();
    expect(inRow("lost").getByText("Queue full")).toBeTruthy();
    expect(inRow("empty").getByText("No transcript text")).toBeTruthy();
  });

  it("opens the full text, formatted request, and response in place", async () => {
    const transcript =
      "First line.\n한글과 이모지 🙂\n<script>literal</script>";
    api.list.mockResolvedValue(
      page([entry("one", { payload_format: "json", manual_retries: 1 })]),
    );
    api.detail.mockResolvedValue(
      detail("one", {
        transcript_text: transcript,
        payload: JSON.stringify({ source: "microphone" }),
      }),
    );
    mount();
    await shown("one");
    expect(api.detail).not.toHaveBeenCalled();
    toggle("one");
    const text = await screen.findByText(/^First line/);
    expect(text.textContent).toBe(transcript);
    expect(text.querySelector("script")).toBeNull();
    expect(row("one")?.querySelector("pre")?.textContent).toBe(
      '{\n  "source": "microphone"\n}',
    );
    expect(
      screen.getByText("Service unavailable (503) after 180 ms"),
    ).toBeTruthy();
    expect(screen.getByText("4, 1 manual retry")).toBeTruthy();
    toggle("one");
    await waitFor(() => expect(screen.queryByText(/^First line/)).toBeNull());
    expect(api.detail).toHaveBeenCalledExactlyOnceWith("one");
  });

  it("follows a row while it opens, and ignores the second click of a double click", async () => {
    const observe = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe = observe;
        disconnect() {}
      },
    );
    api.list.mockResolvedValue(page([delivered("one")]));
    api.detail.mockResolvedValue(detail("one"));
    mount();
    await shown("one");
    const button = row("one")!.querySelector("button[aria-expanded]")!;
    fireEvent.click(button, { detail: 1 });
    expect(observe).toHaveBeenCalledWith(row("one"));
    fireEvent.click(button, { detail: 2 });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    vi.unstubAllGlobals();
  });

  it("explains why a failed request cannot be sent again", async () => {
    api.list.mockResolvedValue(
      page([
        entry("one", { retry_blocked_reason: "settings_changed" }),
        entry("two"),
        delivered("ok"),
      ]),
    );
    api.detail.mockResolvedValue(detail("one"));
    mount();
    await shown("one");
    expect(inRow("one").queryByRole("button", { name: /^Retry/ })).toBeNull();
    // Part of the row's own button, which opens the full reason.
    expect(
      inRow("one").getByRole("button", { name: /Can't retry$/ }),
    ).toBeTruthy();
    expect(inRow("one").getByText("Can't retry").title).toMatch(
      /^Restore the original endpoint/,
    );
    expect(inRow("two").queryByText("Can't retry")).toBeNull();
    expect(inRow("ok").queryByText("Can't retry")).toBeNull();
    toggle("one");
    expect(
      await screen.findByText(/Restore the original endpoint/),
    ).toBeTruthy();
  });

  it.each([
    ["the webhook is off", { enabled: false }, {}],
    ["the history cannot be saved", {}, { storage_warning: true }],
  ])("leaves the reason to the notice while %s", async (_, off, warned) => {
    api.list.mockResolvedValue(
      page(
        [entry("one", { retry_blocked_reason: "settings_changed" })],
        warned,
      ),
    );
    mount(off);
    await shown("one");
    expect(screen.getByText(/cannot be retried/)).toBeTruthy();
    expect(screen.queryByText("Can't retry")).toBeNull();
  });

  it("drops the content of a row that is no longer open", async () => {
    const slow = deferred<WebhookHistoryDetail>();
    api.list.mockResolvedValue(page([entry("one"), entry("two")]));
    api.detail
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue(detail("two"));
    mount();
    await shown("one");
    toggle("one");
    toggle("two");
    await screen.findByText("Full text of two");
    await waitFor(() =>
      expect(screen.queryByText("Loading the request…")).toBeNull(),
    );
    await act(async () => slow.resolve(detail("one")));
    expect(screen.queryByText("Full text of one")).toBeNull();
  });

  it("retries a failed content load without showing internal errors", async () => {
    api.list.mockResolvedValue(
      page([entry("one", { transcript_preview: null })]),
    );
    api.detail
      .mockRejectedValueOnce(new Error("/private/history.sqlite3"))
      .mockResolvedValue(detail("one", { transcript_text: null }));
    mount();
    await shown("one");
    toggle("one");
    expect((await screen.findByRole("alert")).textContent).toContain(
      "The request content could not be loaded.",
    );
    expect(document.body.textContent).not.toContain("sqlite3");
    click("Try again");
    expect(
      await screen.findByText("This request did not include transcript text."),
    ).toBeTruthy();
  });
});

describe("refreshing", () => {
  it("keeps the same rows and the open details while it polls", async () => {
    vi.useFakeTimers();
    const first = page([entry("one"), entry("two")]);
    api.list.mockImplementation(async () => ({
      ...structuredClone(first),
      now_ms: Date.now(),
    }));
    api.detail.mockResolvedValue(detail("one"));
    mount();
    await advance(0);
    toggle("one");
    await advance(300);
    const content = screen.getByText("Full text of one");
    const mutations: MutationRecord[] = [];
    const observer = new MutationObserver((list) => mutations.push(...list));
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });
    await advance(15_000);
    mutations.push(...observer.takeRecords());
    observer.disconnect();
    expect(api.list).toHaveBeenCalledTimes(4);
    expect(api.detail).toHaveBeenCalledOnce();
    expect(mutations).toEqual([]);
    expect(screen.getByText("Full text of one")).toBe(content);
  });

  it("stops while hidden, catches up when shown, and stops for good on leave", async () => {
    vi.useFakeTimers();
    api.list.mockResolvedValue(page([delivered("one")]));
    const { unmount } = mount();
    await advance(5_000);
    expect(api.list).toHaveBeenCalledTimes(2);
    await setVisibility("hidden");
    await advance(60_000);
    expect(api.list).toHaveBeenCalledTimes(2);
    await setVisibility("visible");
    expect(api.list).toHaveBeenCalledTimes(3);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    await setVisibility("visible");
    expect(api.list).toHaveBeenCalledTimes(3);
  });

  it("waits for a slow query instead of starting another", async () => {
    vi.useFakeTimers();
    const slow = deferred<WebhookHistoryPage>();
    api.list.mockReturnValue(slow.promise);
    mount();
    await advance(15_000);
    expect(api.list).toHaveBeenCalledOnce();
    await act(async () => slow.resolve(page([entry("late")])));
    expect(row("late")).toBeTruthy();
  });

  it("ignores a slow answer for the previous filter", async () => {
    const slow = deferred<WebhookHistoryPage>();
    api.list.mockResolvedValueOnce(page([entry("start")]));
    mount();
    await shown("start");
    api.list
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue(page([entry("current")]));
    openTab(/^Delivered/);
    openTab(/^Failed/);
    await shown("current");
    await act(async () => slow.resolve(page([entry("stale")])));
    expect(row("stale")).toBeNull();
    expect(row("current")).toBeTruthy();
    expect(api.list).toHaveBeenLastCalledWith(1, "needs_retry");
  });

  it("hides rows outside the last 24 hours", async () => {
    api.list.mockResolvedValue(
      page([
        entry("recent"),
        entry("old", { created_at_ms: Date.now() - WEBHOOK_HISTORY_WINDOW_MS }),
        entry("future", { created_at_ms: Date.now() + 60_000 }),
      ]),
    );
    mount({ auto_delete_history: false });
    await shown("recent");
    expect(row("old")).toBeNull();
    expect(row("future")).toBeNull();
    expect(screen.getByRole("tab", { name: /^All/ }).textContent).toBe("All1");
  });

  it("drops an open, selected row on time even when refreshing fails", async () => {
    vi.useFakeTimers();
    const created_at_ms = Date.now() - WEBHOOK_HISTORY_WINDOW_MS + 1_000;
    api.list
      .mockResolvedValueOnce(page([entry("expiring", { created_at_ms })]))
      .mockRejectedValue(new Error("offline"));
    api.detail.mockResolvedValue(detail("expiring", { created_at_ms }));
    mount();
    await advance(0);
    toggle("expiring");
    fireEvent.click(screen.getByRole("checkbox"));
    await advance(100);
    expect(screen.getByText("Full text of expiring")).toBeTruthy();
    expect(screen.getByRole("toolbar")).toBeTruthy();
    await advance(1_000);
    expect(row("expiring")).toBeNull();
    expect(screen.queryByRole("toolbar")).toBeNull();
    await advance(4_000);
    expect(screen.getByRole("alert").textContent).toContain(
      "could not be refreshed",
    );
  });

  it("offers another try when the first load fails, without internal details", async () => {
    api.list
      .mockRejectedValueOnce(new Error("https://secret.test/?token=secret"))
      .mockResolvedValue(page([entry("one")]));
    mount();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "The history could not be loaded",
    );
    expect(document.body.textContent).not.toContain("secret");
    click("Try again");
    await shown("one");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("retrying", () => {
  it("sends one failed request again from its row", async () => {
    api.list.mockResolvedValue(page([entry("one"), delivered("ok")]));
    api.retry.mockResolvedValue({ queued_ids: ["one"], skipped: [] });
    mount();
    await shown("one");
    fireEvent.click(inRow("one").getByRole("button", { name: /^Retry/ }));
    await waitFor(() =>
      expect(screen.getByText("1 request queued for retry.")).toBeTruthy(),
    );
    expect(api.retry).toHaveBeenCalledExactlyOnceWith(["one"]);
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
  });

  it("selects failed requests only and sends them once", async () => {
    const pending = deferred<WebhookRetryResult>();
    api.list.mockResolvedValue(
      page([
        entry("one"),
        entry("two"),
        delivered("ok"),
        entry("changed", { retry_blocked_reason: "settings_changed" }),
      ]),
    );
    api.retry.mockReturnValue(pending.promise);
    mount();
    await shown("one");
    // Two rows and "Select all" above them.
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    fireEvent.click(inRow("one").getByRole("checkbox"));
    click("Select all 2 that can be retried");
    click("Retry 2");
    click("Retrying…");
    expect(api.retry).toHaveBeenCalledExactlyOnceWith(["one", "two"]);
    await act(async () =>
      pending.resolve({
        queued_ids: ["one"],
        skipped: [{ event_id: "two", reason: "queue_full" }],
      }),
    );
    expect(api.warning).toHaveBeenCalledExactlyOnceWith(
      "1 request queued for retry.",
      { description: expect.stringMatching(/^1 skipped\. .*queue is full/) },
    );
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("selects and clears every retryable request from above the list", async () => {
    api.list.mockResolvedValue(
      page([
        entry("one"),
        entry("two"),
        delivered("ok"),
        entry("changed", { retry_blocked_reason: "settings_changed" }),
      ]),
    );
    mount();
    await shown("one");
    const all = screen.getByRole("checkbox", { name: "Select all" });
    expect(all.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(all);
    expect(screen.getByText("2 selected")).toBeTruthy();
    expect(all.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(inRow("one").getByRole("checkbox"));
    expect(all.getAttribute("aria-checked")).toBe("mixed");
    fireEvent.click(all);
    expect(screen.getByText("2 selected")).toBeTruthy();

    fireEvent.click(all);
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("sends every failed request of the Failed view again", async () => {
    api.list.mockResolvedValue(page([entry("one"), entry("two")]));
    api.retry.mockResolvedValue({ queued_ids: ["one", "two"], skipped: [] });
    mount();
    await shown("one");
    openTab(/^Failed/);
    fireEvent.click(await screen.findByRole("button", { name: "Retry all 2" }));
    await waitFor(() =>
      expect(api.retry).toHaveBeenCalledExactlyOnceWith(["one", "two"]),
    );
  });

  it("keeps the selection and hides internals when sending fails", async () => {
    api.list.mockResolvedValue(page([entry("one")]));
    api.retry.mockRejectedValue(new Error("/private/history.sqlite3"));
    mount();
    await shown("one");
    fireEvent.click(screen.getByRole("checkbox"));
    click("Retry 1");
    await waitFor(() =>
      expect(api.error).toHaveBeenCalledExactlyOnceWith(
        "The requests could not be sent again",
        { description: "Try again in a moment." },
      ),
    );
    expect(await screen.findByRole("button", { name: "Retry 1" })).toBeTruthy();
  });

  it("blocks retries when history could not be saved", async () => {
    api.list.mockResolvedValue(page([entry("one")], { storage_warning: true }));
    mount();
    await shown("one");
    expect(screen.getByRole("alert").textContent).toContain(
      "Some history could not be saved",
    );
    expect(screen.queryByRole("button", { name: /^Retry/ })).toBeNull();
  });
});

it("pages through history and starts a filter at its first page", async () => {
  const first = Array.from({ length: 50 }, (_, index) => entry(`r${index}`));
  api.list.mockImplementation(async (requested, filter) =>
    filter === "needs_retry"
      ? page([entry("filtered")])
      : requested === 1
        ? page(first, { total: 51, page_count: 2 })
        : page([entry("last")], { page: 2, total: 51, page_count: 2 }),
  );
  mount();
  await screen.findByText("Page 1 of 2");
  fireEvent.click(inRow("r0").getByRole("checkbox"));
  click("Next Webhooks page");
  await screen.findByText("Page 2 of 2");
  expect(row("r0")).toBeNull();
  expect(screen.queryByRole("toolbar")).toBeNull();
  expect(screen.getByText("51–51 of 51")).toBeTruthy();
  openTab(/^Failed/);
  await shown("filtered");
  expect(api.list).toHaveBeenLastCalledWith(1, "needs_retry");
});

it("opens again with the filter it was left with", async () => {
  api.list.mockResolvedValue(page([entry("one"), delivered("two")]));
  const { unmount } = mount();
  await shown("one");
  openTab(/^Failed/);
  await waitFor(() =>
    expect(api.list).toHaveBeenLastCalledWith(1, "needs_retry"),
  );
  unmount();
  api.list.mockClear();

  mount();
  await shown("one");
  expect(api.list).toHaveBeenCalledWith(1, "needs_retry");
  expect(
    screen.getByRole("tab", { name: /^Failed/ }).getAttribute("aria-selected"),
  ).toBe("true");
});

it("goes on from what is in view when it comes back scrolled", async () => {
  const body = () => document.querySelector('[data-slot="page-body"]')!;
  api.list.mockResolvedValue(page([entry("one"), delivered("two")]));
  const { unmount } = mount();
  await shown("one");
  expect(document.activeElement).toBe(body());
  body().scrollTop = 120;
  unmount();

  mount();
  await shown("one");
  expect(body().scrollTop).toBe(120);
  expect(document.activeElement?.tagName).toBe("LI");
});
