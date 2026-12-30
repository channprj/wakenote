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

export const SETTINGS_SECTIONS = [
  { id: "general", label: "General" },
  { id: "audio", label: "Audio" },
  { id: "models", label: "Transcription" },
  { id: "dictation", label: "Dictation" },
  { id: "dictionary", label: "Dictionary" },
  { id: "subtitles", label: "Subtitles" },
  { id: "storage", label: "Storage" },
  { id: "integrations", label: "Integrations" },
] as const satisfies ReadonlyArray<{ id: SettingsSection; label: string }>;
