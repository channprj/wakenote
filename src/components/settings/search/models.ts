import type { SettingEntry } from ".";

export const modelsEntries: readonly SettingEntry[] = [
  {
    label: "Transcription Language",
    keywords: "korean english japanese chinese 언어 한국어 영어",
  },
  {
    label: "Translate transcripts",
    keywords: "translation 번역",
  },
  {
    label: "Transcripts translation language",
    keywords: "target 번역 언어",
  },
  {
    label: "Auto-process transcriptions",
    keywords: "edit clean up ai 자동 편집 교정",
  },
  {
    label: "Streaming",
    keywords: "realtime live partial 실시간",
  },
  {
    label: "Cost limit fallback",
    keywords: "budget money price 비용 한도 요금",
  },
  {
    label: "Fallback model",
    keywords: "budget backup 대체 모델",
  },
  {
    label: "Hide low-confidence transcripts",
    keywords: "noise hallucination filter 신뢰도 잡음",
  },
];
