import { describe, expect, it } from "vitest";
import {
  formatWebhookPayload,
  nextWebhookChange,
  WEBHOOK_HISTORY_WINDOW_MS,
  webhookResult,
} from "./webhook-history";

describe("webhookResult", () => {
  it("puts the outcome in words and keeps the code of a rejected request", () => {
    const failed = (http_status: number | null, error_kind: string | null) =>
      webhookResult({ status: "failed", http_status, error_kind });
    expect(failed(503, "http")).toBe("Service unavailable (503)");
    expect(failed(418, "http")).toBe("Request rejected (418)");
    expect(failed(302, null)).toBe("Redirected (302)");
    expect(failed(null, "timeout")).toBe("Timed out");
    // An earlier attempt's code must not hide why the last one failed.
    expect(failed(503, "interrupted")).toBe("Interrupted when WakeNote closed");
    expect(failed(null, null)).toBe("Failed");
    expect(
      webhookResult({
        status: "succeeded",
        http_status: 204,
        error_kind: null,
      }),
    ).toBe("Delivered");
    expect(
      webhookResult({
        status: "dropped",
        http_status: null,
        error_kind: "queue_full",
      }),
    ).toBe("Queue full");
  });
});

it("indents JSON payloads and leaves other text alone", () => {
  expect(formatWebhookPayload('{"a":1}')).toBe('{\n  "a": 1\n}');
  expect(formatWebhookPayload("plain text")).toBe("plain text");
});

it("wakes when the first row expires or a future row begins", () => {
  const now = 1_000_000_000;
  const old = { created_at_ms: now - WEBHOOK_HISTORY_WINDOW_MS + 500 };
  expect(nextWebhookChange([old, { created_at_ms: now - 5 }], now)).toBe(
    now + 500,
  );
  expect(nextWebhookChange([old, { created_at_ms: now + 90 }], now)).toBe(
    now + 90,
  );
  expect(nextWebhookChange([], now)).toBeNull();
});
