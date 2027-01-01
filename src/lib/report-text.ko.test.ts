// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "@/i18n";
import { describeReport, explainReportFailure } from "./report-text";
import {
  transcriptSource,
  transcriptSourceOptions,
} from "./transcript-reading";
import type { RecentTranscript } from "./types";

afterEach(() => setLanguage("en"));

const period = {
  startDay: "2026-12-24",
  endDay: "2026-12-30",
  start: null,
  end: null,
};
const dictation = {
  source_label: "dictation",
} as unknown as RecentTranscript;

describe("reports and sources in Korean", () => {
  it("puts the days before the kind of report", () => {
    setLanguage("ko");
    expect(describeReport("summary", period, "2027-01-05")).toBe(
      "2026년 12월 24일~30일 요약",
    );
    expect(describeReport("summary", period, "2026-12-31")).toBe(
      "12월 24일~30일 요약",
    );
  });

  it("explains a failure of the backend, whose English it matches", () => {
    setLanguage("ko");
    expect(explainReportFailure("OpenRouter returned 402").reason).toBe(
      "OpenRouter 계정의 크레딧이 다 떨어졌어요",
    );
  });

  it("shows a source in Korean and keeps its English label", () => {
    setLanguage("ko");
    expect(transcriptSource(dictation)).toMatchObject({
      label: "Dictation",
      title: "받아쓰기",
    });
    expect(transcriptSourceOptions([dictation])[1].label).toBe("받아쓰기");
  });
});
