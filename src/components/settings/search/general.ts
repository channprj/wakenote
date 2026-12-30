import type { SettingEntry } from ".";

export const generalEntries: readonly SettingEntry[] = [
  {
    label: "Recording",
    keywords: "capture microphone 녹음",
  },
  {
    label: "Transcription",
    keywords: "speech to text 전사 받아쓰기",
  },
  {
    label: "Pause all",
    keywords: "stop suspend 일시정지 멈춤",
  },
  {
    label: "Start input on launch",
    keywords: "auto start 자동 시작 실행",
  },
  {
    label: "Autoplay next transcript",
    keywords: "playback continue 자동 재생",
  },
  {
    label: "Launch at login",
    keywords: "startup boot 로그인 자동 실행",
  },
  {
    label: "Theme",
    keywords: "appearance dark light system 테마 다크 라이트 모드",
  },
  {
    label: "Accent color",
    keywords: "accent colour 강조 색상",
  },
  {
    label: "Text size",
    keywords: "zoom font larger bigger scale 글자 크기 글씨 확대 배율",
  },
  {
    label: "Density",
    keywords:
      "compact comfortable layout spacing dense 컴팩트 콤팩트 밀도 간격 여백 촘촘",
  },
  {
    label: "Welcome tour",
    keywords:
      "onboarding intro guide tutorial help 온보딩 둘러보기 안내 튜토리얼 도움말 다시 보기",
  },
  {
    label: "Show Dock icon",
    keywords: "hide 독 아이콘",
  },
  {
    label: "Show menu bar icon",
    keywords: "tray 메뉴바 아이콘",
  },
  {
    label: "Menu bar icon left click",
    keywords: "tray dropdown 메뉴바 클릭",
  },
  {
    label: "Show input level in menu bar",
    keywords: "dbfs meter 메뉴바 음량 레벨",
  },
  {
    label: "Show dB unit",
    keywords: "menu bar 단위 데시벨",
  },
  {
    label: "Color the level instead of the status dot",
    keywords: "menu bar 메뉴바 색상",
  },
];
