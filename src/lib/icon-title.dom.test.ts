// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { titleIconsOnly } from "./icon-title";

describe("titleIconsOnly", () => {
  it("titles a button only while its words are hidden", () => {
    document.body.innerHTML =
      '<button data-slot="button"><svg></svg>New report</button>';
    const button = document.querySelector("button")!;
    const hover = () => titleIconsOnly({ target: button.firstChild } as never);

    hover();
    expect(button.title).toBe("");
    button.style.fontSize = "0px";
    hover();
    expect(button.title).toBe("New report");
    button.style.fontSize = "";
    hover();
    expect(button.hasAttribute("title")).toBe(false);
  });
});
