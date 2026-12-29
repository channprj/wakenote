import type { SettingEntry } from ".";

export const audioEntries: readonly SettingEntry[] = [
  {
    label: "Capture system audio",
    keywords: "app sound zoom browser 시스템 소리 앱 오디오",
  },
  {
    label: "Voice-aware auto level",
    keywords: "agc gain volume leveling 자동 음량",
  },
  {
    label: "Mic input volume",
    keywords: "gain 마이크 음량 볼륨",
  },
  {
    label: "Microphone processing",
    keywords: "merge priority primary secondary 마이크 합치기 우선순위",
  },
  {
    label: "Monitor input audio",
    keywords: "hear listen headphones 모니터링 듣기",
  },
  {
    label: "Threshold",
    keywords: "sensitivity dbfs noise 감도 임계값",
  },
  {
    label: "Attack",
    keywords: "timing 시작 시간",
  },
  {
    label: "Release",
    keywords: "timing silence 무음 종료",
  },
  {
    label: "Pre-roll",
    keywords: "before start 앞부분",
  },
  {
    label: "Lead-in",
    keywords: "padding 앞 여백",
  },
  {
    label: "Post-roll",
    keywords: "after end 뒷부분",
  },
  {
    label: "Min chunk",
    keywords: "minimum length 최소 길이",
  },
  {
    label: "Max chunk",
    keywords: "maximum length 최대 길이",
  },
];
