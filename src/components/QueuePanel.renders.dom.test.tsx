// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { QueueJob, QueueSnapshot } from "@/lib/types";
import { QueuePanel } from "./QueuePanel";

// Every row draws one labelled checkbox and the screen draws one page, so these
// two components count what React rendered again.
const renders = vi.hoisted(() => ({ page: 0, rows: [] as string[] }));
vi.mock("@/components/ui/checkbox", () => ({
  Checkbox: (props: { "aria-label"?: string }) => {
    if (props["aria-label"]) renders.rows.push(props["aria-label"]);
    return null;
  },
}));
vi.mock("@/components/shell/Page", async (original) => {
  const { Page } = await original<typeof import("@/components/shell/Page")>();
  return {
    Page: (props: Parameters<typeof Page>[0]) => {
      renders.page += 1;
      return <Page {...props} />;
    },
  };
});
vi.mock("@/lib/tauri-client", async (original) => ({
  ...(await original<typeof import("@/lib/tauri-client")>()),
  loadTranscriptsForDay: () => new Promise(() => {}),
}));

const NOW = new Date(2026, 7, 4, 12).getTime();
const jobs: QueueJob[] = Array.from({ length: 30 }, (_, index) => ({
  id: index + 1,
  audio_path: `/recordings/20260804/${String(index + 1).padStart(6, "0")}.wav`,
  model_id: "alpha",
  status: index < 3 ? "failed" : index < 6 ? "pending" : "completed",
}));
const queueOf = (list: QueueJob[]): QueueSnapshot => ({
  jobs: list,
  pending_count: 3,
  running_count: 0,
  failed_count: 3,
});
const MODELS: [] = [];
/** The app passes new callbacks on every render. */
const panel = (queue: QueueSnapshot, nowMs: number, onRetry = () => {}) => (
  <QueuePanel
    queue={queue}
    models={MODELS}
    selectedModelId="alpha"
    canProcessTranscription
    nowMs={nowMs}
    onImportAudioFiles={() => {}}
    onEnqueueBacklog={() => {}}
    onMarkAllRead={() => {}}
    onCancelCurrent={() => {}}
    onProcessNext={() => {}}
    onRetry={onRetry}
    onSkip={() => {}}
    onReprocess={async () => true}
  />
);

beforeEach(() => {
  renders.page = 0;
  renders.rows = [];
});
afterEach(cleanup);

it("renders nothing for 100 ms level ticks and unrelated status changes", () => {
  const queue = queueOf(jobs);
  const view = render(panel(queue, NOW));
  expect(renders.rows).toHaveLength(30);
  renders.page = 0;
  renders.rows = [];
  for (let tick = 1; tick <= 50; tick += 1) {
    view.rerender(panel(queue, NOW + tick * 100));
  }
  expect(renders).toEqual({ page: 0, rows: [] });
});

it("renders only the row whose job changed", () => {
  const view = render(panel(queueOf(jobs), NOW));
  renders.rows = [];
  view.rerender(
    panel(
      queueOf(
        jobs.map((job) => (job.id === 20 ? { ...job, model_id: "beta" } : job)),
      ),
      NOW,
    ),
  );
  expect(renders.rows).toEqual(["Select 000020.wav"]);
});

it("still calls the newest callback", () => {
  const queue = queueOf(jobs);
  const view = render(panel(queue, NOW));
  const latest = vi.fn();
  view.rerender(panel(queue, NOW, latest));
  screen.getByRole("button", { name: "Retry 000001.wav" }).click();
  expect(latest).toHaveBeenCalledExactlyOnceWith(1);
});
