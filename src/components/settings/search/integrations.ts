import type { SettingEntry } from ".";

export const integrationsEntries: readonly SettingEntry[] = [
  {
    label: "Text processing provider",
    keywords: "openrouter llm chat server 텍스트 처리",
  },
  {
    label: "Auto-process transcriptions",
    keywords: "edit clean up ai 자동 편집 교정",
  },
  {
    label: "Auto-process dictation",
    keywords: "edit clean up ai 자동 편집 교정",
  },
  {
    label: "Summary provider",
    keywords: "report 요약",
  },
  {
    label: "Detailed report provider",
    keywords: "report 보고서",
  },
  {
    label: "Maximum agent iterations",
    keywords: "report loop 반복",
  },
  {
    label: "Enable webhook",
    keywords: "http post slack 웹훅",
  },
  {
    label: "Payload format",
    keywords: "webhook json 웹훅 형식",
  },
  {
    label: "Automatically delete old webhook history",
    keywords: "retention 웹훅 기록 삭제",
  },
];
