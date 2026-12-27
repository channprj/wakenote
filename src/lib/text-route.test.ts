import { describe, expect, it } from "vitest";
import { mockSnapshot } from "./app-state";
import { textRoute } from "./text-route";

describe("textRoute", () => {
  it("defaults every use to OpenRouter with the existing models", () => {
    const snapshot = mockSnapshot();
    snapshot.openrouter_key_configured = true;
    snapshot.settings.text_transform_model = "fast/model";

    expect(textRoute(snapshot, "text_transform")).toMatchObject({
      provider: "openrouter",
      model: "fast/model",
      blockedReason: null,
    });
    for (const use of ["summary", "detailed_report"] as const) {
      expect(textRoute(snapshot, use)).toMatchObject({
        provider: "openrouter",
        model: snapshot.settings.openrouter_model,
        blockedReason: null,
      });
    }
  });

  it("keeps the chat server selection blocked once the server is deleted", () => {
    const snapshot = mockSnapshot();
    snapshot.openrouter_key_configured = true;
    snapshot.settings.summary_provider = "custom";
    snapshot.chat_endpoint = {
      base_url: "https://chat.example.com/v1",
      model: "chat-model",
      api_key_configured: false,
    };

    expect(textRoute(snapshot, "summary")).toMatchObject({
      model: "chat-model",
      blockedReason: null,
    });
    expect(textRoute(snapshot, "detailed_report").provider).toBe("openrouter");

    snapshot.chat_endpoint = null;
    const deleted = textRoute(snapshot, "summary");
    expect(deleted).toMatchObject({ provider: "custom", model: "" });
    expect(deleted.blockedReason).toContain("chat server");
  });
});
