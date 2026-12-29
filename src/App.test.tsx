import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import App from "./App";

describe("App information architecture", () => {
  it("opens on Capture inside the app frame", () => {
    const markup = renderToStaticMarkup(<App />);

    expect(markup).toContain('data-slot="app-frame"');
    expect(markup).toContain('data-slot="capture-page"');
  });

  it("separates Meetings and Transcripts in primary navigation", () => {
    const markup = renderToStaticMarkup(<App />);

    for (const route of [
      "capture",
      "meetings",
      "transcripts",
      "reports",
      "activity",
      "webhooks",
      "settings",
    ]) {
      expect(markup).toContain(`data-route="${route}"`);
    }
    expect(markup).toContain(">Meetings</span>");
    expect(markup).toContain(">Transcripts</span>");
    expect(markup).not.toContain("Library");
  });
});
