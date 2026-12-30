import type { SettingEntry } from ".";

export const audioEntries: readonly SettingEntry[] = [
  // First of the entries that know 마이크, although Permissions stand above it.
  {
    label: "Primary microphone",
    keywords:
      "input device main level 마이크 입력 장치 주 마이크 이어폰 에어팟 airpods headset mic",
  },
  {
    label: "Permissions",
    keywords:
      "permission access allow accessibility screen recording microphone 권한 허용 접근성 화면 기록 마이크",
  },
  {
    label: "Secondary microphone",
    keywords:
      "input device second two 보조 마이크 두 번째 입력 장치 2개 개 2 mics",
  },
  {
    label: "Microphone processing",
    keywords:
      "merge blend separate priority clearest two 마이크 합치기 분리 우선순위",
  },
  {
    label: "Primary input volume",
    keywords: "mic gain secondary 마이크 음량 볼륨 입력 크기",
  },
  {
    label: "Voice-aware auto level",
    keywords: "agc gain volume leveling quiet voice 자동 음량 작은 목소리",
  },
  {
    label: "Monitor input audio",
    keywords: "hear listen headphones echo 모니터링 듣기 헤드폰",
  },
  {
    label: "Threshold",
    keywords:
      "sensitivity dbfs noise level 감도 임계값 소음 민감도 잡음 마이크 microphone mic gate",
  },
  {
    label: "Auto calibration",
    keywords: "calibrate sensitivity threshold room noise 자동 보정 감도 소음",
  },
  {
    label: "Start after speech of",
    keywords: "attack timing sound start 시작 시간",
  },
  {
    label: "End after silence of",
    keywords:
      "release timing silence stop 무음 종료 침묵 시간 끊김 조용 duration end pause length detection",
  },
  {
    label: "Keep before the start",
    keywords:
      "pre-roll preroll timing before start cut 앞부분 잘림 첫마디 말이 잘려요 first word off",
  },
  {
    label: "Silence added at the start",
    keywords: "lead-in timing padding silence 앞 여백",
  },
  {
    label: "Keep after the end",
    keywords: "post-roll timing after end 뒷부분",
  },
  {
    label: "Shortest recording",
    keywords: "min chunk timing minimum length 최소 길이",
  },
  {
    label: "Longest recording",
    keywords: "max chunk timing maximum length split 최대 길이 분할",
  },
  {
    label: "Reset to defaults",
    keywords: "timing threshold restore 초기화 기본값",
  },
  {
    label: "Capture system audio",
    keywords:
      "app sound google meet zoom youtube browser custom source window title 시스템 소리 앱 오디오 회의 구글 미트 줌 유튜브 사용자 지정 meeting call 음성 통화 녹음 화상회의 디스코드 팀즈 자동 캡처 record computer speaker discord teams webex auto capture sources",
  },
];
