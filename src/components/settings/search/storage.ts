import type { SettingEntry } from ".";

export const storageEntries: readonly SettingEntry[] = [
  {
    label: "Audio format",
    keywords: "wav m4a mp3 opus file 파일 형식",
  },
  {
    label: "Compressed bitrate",
    keywords: "quality kbps 음질",
  },
  {
    label: "Don't keep audio files",
    keywords: "delete privacy 오디오 삭제 보관",
  },
  {
    label: "Diagnostic logs",
    keywords: "debug support 로그 진단",
  },
];
