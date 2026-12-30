import type { SettingEntry } from ".";

export const storageEntries: readonly SettingEntry[] = [
  {
    label: "Save folder",
    keywords:
      "save root location path directory finder where archive storage 저장 폴더 위치 경로",
  },
  {
    label: "Audio format",
    keywords:
      "wav m4a mp3 aac pcm file size 파일 형식 용량 disk space storage 디스크 공간",
  },
  {
    label: "Compressed bitrate",
    keywords: "quality kbps size 음질 용량 disk space storage 디스크 공간",
  },
  {
    label: "Don't keep audio files",
    keywords:
      "delete remove privacy retention 오디오 삭제 보관 old disk space storage 오래된 디스크 공간",
  },
  {
    label: "Diagnostic logs",
    keywords: "debug support error 로그 진단 오류",
  },
];
