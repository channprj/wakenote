import type { SettingEntry } from ".";

export const generalEntries: readonly SettingEntry[] = [
  {
    label: "App language",
    keywords:
      "interface display locale translation english korean 표시 언어 화면 메뉴 한국어 한글 영어 영문",
  },
  {
    label: "Recording",
    keywords: "capture microphone 녹음",
  },
  {
    label: "Transcription",
    keywords: "speech to text 전사",
  },
  {
    label: "Pause all",
    keywords: "stop suspend 일시정지 멈춤 중지 녹음 recording",
  },
  {
    label: "Start input on launch",
    keywords:
      "auto start 자동 시작 실행 녹음 시작할 때 record recording startup",
  },
  {
    label: "Autoplay next transcript",
    keywords: "playback continue 자동 재생",
  },
  {
    label: "Launch at login",
    keywords: "startup boot 로그인 자동 실행 시작 프로그램 부팅 autostart open",
  },
  {
    label: "Theme",
    keywords:
      "appearance dark light system 테마 다크 라이트 다크모드 라이트모드 밝게 어둡게 밝은 화면 bright mode",
  },
  {
    label: "Accent color",
    keywords: "accent colour 강조 색상 강조색",
  },
  {
    label: "Text size",
    keywords:
      "zoom font larger bigger smaller shrink scale 글자 크기 글자크기 글씨 확대 축소 배율 글꼴 폰트 interface",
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
    keywords: "hide 독 아이콘 도크",
  },
  {
    label: "Show menu bar icon",
    keywords: "tray 메뉴바 아이콘 메뉴 막대 status bar",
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
