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

export const SETTINGS_SECTIONS = [
  { id: "general", label: "General" },
  { id: "audio", label: "Audio" },
  { id: "models", label: "Transcription" },
  { id: "dictation", label: "Dictation" },
  { id: "subtitles", label: "Subtitles" },
  { id: "storage", label: "Storage" },
  { id: "integrations", label: "Integrations" },
] as const satisfies ReadonlyArray<{ id: SettingsSection; label: string }>;
