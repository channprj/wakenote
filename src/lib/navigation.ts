export type PrimaryRoute =
  | "capture"
  | "meetings"
  | "transcripts"
  | "reports"
  | "activity"
  | "webhooks"
  | "costs"
  | "settings";

export type SettingsSection =
  | "general"
  | "audio"
  | "dictation"
  | "dictionary"
  | "subtitles"
  | "models"
  | "storage"
  | "integrations";

export const PRIMARY_NAV = [
  { id: "capture", label: "Capture" },
  { id: "transcripts", label: "Transcripts" },
  { id: "meetings", label: "Meetings" },
  { id: "reports", label: "Reports" },
  { id: "activity", label: "Activity" },
  { id: "webhooks", label: "Webhooks" },
] as const satisfies ReadonlyArray<{
  id: Exclude<PrimaryRoute, "settings">;
  label: string;
}>;

/**
 * Other words for a page in ⌘K. Pages come before actions and settings there,
 * so a word that rather names one of those does not belong here.
 */
export const PAGE_KEYWORDS: Record<PrimaryRoute, string> = {
  capture: "home 캡처 캡쳐 홈",
  transcripts: "history 전사 기록 내역",
  meetings: "calls notes 회의 미팅 통화",
  reports: "summary summaries 보고서 리포트 요약",
  activity: "queue jobs failed retry 활동 작업 대기열 실패 재시도",
  webhooks: "deliveries 웹훅 웹후크",
  costs: "costs prices spending money billing 비용 요금 가격 사용량",
  settings: "preferences options 설정",
};

/**
 * `keywords` find the section in both searches. A word for one of its settings
 * does not belong there: the section would come before that setting.
 */
export const SETTINGS_SECTIONS = [
  { id: "general", label: "General", keywords: "settings 설정 일반" },
  { id: "audio", label: "Audio", keywords: "settings 설정 오디오" },
  { id: "models", label: "Transcription", keywords: "settings 설정 전사" },
  { id: "dictation", label: "Dictation", keywords: "settings 설정 받아쓰기" },
  { id: "dictionary", label: "Dictionary", keywords: "settings 설정 사전" },
  { id: "subtitles", label: "Subtitles", keywords: "settings 설정 자막" },
  { id: "storage", label: "Storage", keywords: "settings 설정 저장공간" },
  { id: "integrations", label: "Integrations", keywords: "settings 설정 연동" },
] as const satisfies ReadonlyArray<{
  id: SettingsSection;
  label: string;
  keywords: string;
}>;
