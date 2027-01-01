// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { followPageZoom, useWidestZoom } from "./page-zoom";

const window = vi.hoisted(() => ({
  scaleFactor: vi.fn(async () => 2),
  innerSize: vi.fn(async () => ({ width: 2080, height: 1844 })),
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => window }));

afterEach(() => vi.unstubAllGlobals());

describe("followPageZoom", () => {
  it("keeps one point of the window and the room for text up to date", async () => {
    const point = () => document.documentElement.style.getPropertyValue("--pt");
    const { result } = renderHook(() => useWidestZoom());

    vi.stubGlobal("devicePixelRatio", 2);
    await followPageZoom();
    expect(point()).toBe("1px");
    await waitFor(() => expect(result.current).toBe(300));

    vi.stubGlobal("devicePixelRatio", 4);
    window.innerSize.mockResolvedValue({ width: 1520, height: 1200 });
    dispatchEvent(new Event("resize"));
    await waitFor(() => expect(point()).toBe("0.5px"));
    await waitFor(() => expect(result.current).toBe(223));
  });
});
