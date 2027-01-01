import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppFrame } from "./AppFrame";
import { Page } from "./Page";

describe("AppFrame", () => {
  it("puts the page beside the sidebar in the main landmark", () => {
    const markup = renderToStaticMarkup(
      <AppFrame
        sidebar={<nav>Places</nav>}
        sidebarHidden={false}
        onToggleSidebar={() => {}}
        capsule={<p>Recording</p>}
      >
        <p>Archive</p>
      </AppFrame>,
    );

    expect(markup).toMatch(
      /<nav>Places<\/nav><main[^>]*><p>Archive<\/p><\/main>/,
    );
    expect(markup).not.toContain("Recording");
  });
});

describe("Page", () => {
  it("keeps the header, toolbar, and floating controls out of the scrolling body", () => {
    const markup = renderToStaticMarkup(
      <Page
        slot="transcripts"
        title="Transcripts"
        actions={<button type="button">Export</button>}
        toolbar={<span>Week</span>}
        floating={<span>Player</span>}
      >
        <p>Text</p>
      </Page>,
    );
    const body = markup.slice(markup.indexOf('data-slot="page-body"'));

    expect(markup).toContain('data-slot="transcripts-page"');
    expect(markup).toMatch(/<h1[^>]*>Transcripts<\/h1>/);
    expect(body).toContain("Text");
    for (const fixed of ["Export", "Week"]) expect(body).not.toContain(fixed);
    expect(body.indexOf("Player")).toBeGreaterThan(body.indexOf("Text"));
  });
});
