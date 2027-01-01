/** The sidebar and its capsule, ⌘K, updates, Capture, notices, and the bubble. */
export const shell = {
  // Sidebar
  Sidebar: "사이드바",
  Search: "검색",
  "Search and commands": "검색 및 명령",
  "Primary navigation": "주 메뉴",
  "{page}, {count} need attention": "{page}, {count}개 확인 필요",
  " · {count} need attention": " · {count}개 확인 필요",
  "To do": "할 일",

  // Recording capsule
  Dictating: "받아쓰는 중",
  "Writing dictation": "받아쓴 글 작성 중",
  "Recording meeting": "회의 녹음 중",
  "Recording {source}": "{source} 녹음 중",
  Listening: "듣는 중",
  Paused: "일시 정지됨",
  "Mic off": "마이크 꺼짐",
  "Recording status": "녹음 상태",
  "{state}. Open Meetings": "{state}. 회의 열기",
  "{state}. Open Capture": "{state}. 캡처 열기",
  "Input is on": "입력 켜짐",
  "Cancel Dictation": "받아쓰기 취소",
  "Cancel dictation (Esc)": "받아쓰기 취소 (Esc)",
  "Start input": "입력 시작",
  "Stop input": "입력 중지",
  "Stop and save meeting": "회의 녹음 중지 후 저장",
  "Stop recording {source}": "{source} 녹음 중지",
  "{count} recording left. Mic off.": "남은 녹음 {count}개. 마이크 꺼짐.",
  "{count} recordings left. Mic off.": "남은 녹음 {count}개. 마이크 꺼짐.",

  // Command palette
  "Go to": "바로 가기",
  "Search pages, settings, meetings, and transcripts":
    "페이지, 설정, 회의, 전사 기록 검색",
  "Could not search meetings and transcripts":
    "회의와 전사 기록을 검색하지 못했어요",
  "Nothing matches on this Mac": "이 Mac에는 일치하는 항목이 없어요",
  "Nothing matches": "일치하는 항목이 없어요",
  "Show all {count} meetings": "회의 {count}개 모두 보기",
  "Show all {count} transcripts": "전사 기록 {count}개 모두 보기",
  "{count} meeting": "회의 {count}개",
  "{count} meetings": "회의 {count}개",
  "{count} transcript": "전사 기록 {count}개",
  "{count} transcripts": "전사 기록 {count}개",
  "{count} meeting is in iCloud and was not searched":
    "iCloud에 있는 회의 {count}개는 검색하지 않았어요",
  "{count} meetings are in iCloud and were not searched":
    "iCloud에 있는 회의 {count}개는 검색하지 않았어요",
  "{count} transcript is in iCloud and was not searched":
    "iCloud에 있는 전사 기록 {count}개는 검색하지 않았어요",
  "{count} transcripts are in iCloud and were not searched":
    "iCloud에 있는 전사 기록 {count}개는 검색하지 않았어요",
  "{meetings} and {transcripts} are in iCloud and were not searched":
    "iCloud에 있는 {meetings}, {transcripts} 항목은 검색하지 않았어요",

  // Commands
  "Stop meeting recording": "회의 녹음 중지",
  "Import audio files": "오디오 파일 가져오기",
  "Copy latest transcript": "최근 전사문 복사",
  "Copied the latest transcript": "최근 전사문을 복사했어요",
  "Copy last dictation": "마지막 받아쓰기 복사",
  "Copied the last dictation": "마지막 받아쓰기를 복사했어요",
  "No dictation yet": "아직 받아쓴 글이 없어요",
  "Show recordings in Finder": "Finder에서 녹음 보기",
  "Use Light appearance": "라이트 화면 모드 사용",
  "Use Dark appearance": "다크 화면 모드 사용",
  "Use System appearance": "시스템 설정에 맞춘 화면 모드 사용",
  "Use compact layout": "좁은 간격으로 보기",
  "Use comfortable layout": "넓은 간격으로 보기",
  "Show welcome tour": "시작 안내 보기",

  // Notices and toasts
  "That didn't work": "작업에 실패했어요",
  "Could not open the meeting": "회의를 열지 못했어요",
  "It may be in the Trash, or the save folder may have changed.":
    "휴지통에 있거나 저장 폴더가 바뀌었을 수 있어요.",
  "{model} couldn't transcribe": "{model} 모델로 전사하지 못했어요",
  "{reason}. {model} took over.": "{reason}. 대신 {model} 모델로 전사했어요.",
  "Stopped recording {label}": "{label} 녹음을 멈췄어요",
  "The call so far is in Meetings.": "지금까지의 통화는 회의에 저장했어요.",
  "{count} selected recording was not moved to Trash. {detail}":
    "선택한 녹음 {count}개를 휴지통으로 옮기지 못했어요. {detail}",
  "{count} selected recordings were not moved to Trash. {detail}":
    "선택한 녹음 {count}개를 휴지통으로 옮기지 못했어요. {detail}",
  "{title} is transcribed": "'{title}' 회의를 전사했어요",
  "{title} could not be transcribed": "'{title}' 회의를 전사하지 못했어요",
  "Open it to see why and to resume.": "열어서 이유를 확인하고 재개해 주세요.",
  "{kind} of {title}": "'{title}' 회의의 {kind}",
  "{name} is ready": "{name} 준비가 끝났어요",
  "{name} could not be written": "{name} 작성에 실패했어요",
  "Could not check which apps are playing sound.":
    "소리를 재생 중인 앱을 확인하지 못했어요.",
  "The capture stopped.": "캡처가 멈췄어요.",
  "Could not watch for apps that play sound.":
    "소리를 재생하는 앱을 감시하지 못했어요.",
  "Could not copy to the clipboard": "클립보드에 복사하지 못했어요",

  // Shared controls
  Loading: "불러오는 중",
  Table: "표",
  Notifications: "알림",
  "Close toast": "알림 닫기",
  "Selection actions": "선택 항목 작업",
  "{count} selected": "{count}개 선택",
  "Clear selection": "선택 해제",

  // Updates
  "Not checked": "확인 전",
  "Desktop app": "데스크톱 앱",
  Updating: "업데이트 중",
  Checking: "확인 중",
  "Check failed": "확인 실패",
  "Update available": "업데이트 있음",
  Latest: "최신 버전",
  "No release yet": "릴리스 없음",
  "Verifying update…": "업데이트 검증 중…",
  "Pausing Capture input…": "캡처 입력 일시 정지 중…",
  "Finishing current work…": "진행 중인 작업 마무리 중…",
  "Restarting WakeNote…": "WakeNote 다시 시작 중…",
  "Downloading…": "다운로드 중…",
  "Preparing download…": "다운로드 준비 중…",
  "Update checks are available in the installed WakeNote desktop app.":
    "업데이트 확인은 설치한 WakeNote 데스크톱 앱에서 할 수 있어요.",
  "Checking the latest public release on GitHub.":
    "GitHub에서 최신 공개 릴리스를 확인하고 있어요.",
  "The latest release could not be confirmed. Check your connection and try again.":
    "최신 릴리스를 확인하지 못했어요. 연결 상태를 확인한 뒤 다시 시도해 주세요.",
  "WakeNote {version} is available. Install it to restart with the new version.":
    "WakeNote {version} 버전이 나왔어요. 설치하면 새 버전으로 다시 시작해요.",
  "You're running the latest published version of WakeNote.":
    "게시된 최신 버전의 WakeNote를 사용하고 있어요.",
  "Newer than the latest release.": "최신 릴리스보다 새로운 버전이에요.",
  "No public release is available yet.": "아직 공개 릴리스가 없어요.",
  "WakeNote automatically checks for new releases once a day.":
    "WakeNote는 하루에 한 번 새 릴리스를 자동으로 확인해요.",
  "WakeNote updates": "WakeNote 업데이트",
  "Installed {version}": "설치된 버전 {version}",
  "Last checked {time}": "마지막 확인 {time}",
  "View release on GitHub": "GitHub에서 릴리스 보기",
  "Capture input pauses during the update and restarts when WakeNote reopens.":
    "업데이트하는 동안 캡처 입력이 잠시 멈추고, WakeNote가 다시 열리면 이어서 시작해요.",
  "Capture input stops during the update. Start it again after WakeNote reopens.":
    "업데이트하는 동안 캡처 입력이 중지돼요. WakeNote가 다시 열리면 다시 시작해 주세요.",
  "What's new in v{version}": "v{version} 버전의 새 기능",
  "Update download": "업데이트 다운로드",
  "WakeNote will reopen automatically. Your recordings and settings stay in place.":
    "WakeNote가 자동으로 다시 열려요. 녹음과 설정은 그대로 남아요.",
  "Checks automatically once a day. Installation restarts the app.":
    "하루에 한 번 자동으로 확인해요. 설치하면 앱이 다시 시작돼요.",
  "Install & restart": "설치 후 다시 시작",
  "WakeNote v{version}: {label}. Open updates":
    "WakeNote v{version}: {label}. 업데이트 열기",
  "The update could not finish. Try again.":
    "업데이트를 끝내지 못했어요. 다시 시도해 주세요.",

  // Capture
  "{source} recording": "{source} 녹음",
  "Not recording {source}": "{source} 녹음 안 함",
  "It stays off until you resume it.": "다시 재개할 때까지 꺼져 있어요.",
  "The sound of {app} is being saved.": "{app} 소리를 저장하고 있어요.",
  "Your microphone is included. The call is saved in Meetings.":
    "내 마이크도 함께 녹음해요. 통화는 회의에 저장돼요.",
  "Your microphone is off, so only the other side is recorded.":
    "마이크가 꺼져 있어 상대방 소리만 녹음해요.",
  "Stop recording": "녹음 중지",
  Recorder: "녹음 컨트롤",
  "Open Meetings": "회의 열기",
  "Input options": "입력 옵션",
  "Latest|transcripts": "최근 전사",
  "All transcripts": "전체 전사 기록",
  "What you say goes to the app you are typing in.":
    "말하는 내용은 지금 입력 중인 앱에 들어가요.",
  "The text goes to the app you are typing in.":
    "글은 지금 입력 중인 앱에 들어가요.",
  "The microphone is recording a meeting.": "마이크가 회의를 녹음하고 있어요.",
  "All capture is paused.": "모든 캡처가 일시 정지됐어요.",
  "Turn on": "켜기",
  "Recording is turned off.": "녹음이 꺼져 있어요.",
  "Nothing is being recorded. WakeNote is trying to reconnect the microphone.":
    "지금은 녹음되지 않고 있어요. WakeNote가 마이크를 다시 연결하는 중이에요.",
  "Transcription is off, so only audio is saved.":
    "전사가 꺼져 있어 오디오만 저장해요.",
  "Recording until the next pause.": "다음에 말이 멈출 때까지 녹음해요.",
  "Recording starts when someone speaks.": "누군가 말하면 녹음을 시작해요.",
  "{count} recording left to transcribe.": "전사할 녹음 {count}개가 남았어요.",
  "{count} recordings left to transcribe.": "전사할 녹음 {count}개가 남았어요.",
  "WakeNote records speech and skips the silence.":
    "WakeNote는 말소리만 녹음하고 조용한 구간은 건너뛰어요.",
  "Input is already running": "입력이 이미 실행 중이에요",
  "All capture is paused": "모든 캡처가 일시 정지됐어요",
  "Recording is disabled": "녹음이 꺼져 있어요",
  "No microphone available": "사용할 수 있는 마이크가 없어요",
  "No input": "입력 없음",
  'Primary input "{name}" is unavailable. WakeNote will wait for the same device.':
    "기본 마이크 '{name}' 장치를 사용할 수 없어요. WakeNote는 같은 장치가 연결될 때까지 기다려요.",
  "Live preview and final transcription use {model}.":
    "실시간 미리보기와 최종 전사에 {model} 모델을 써요.",
  "Live preview uses {preview}; final transcription remains {model}.":
    "실시간 미리보기에는 {preview} 모델을, 최종 전사에는 {model} 모델을 써요.",
  "Live preview waits for a compatible model; final transcription uses {model}.":
    "실시간 미리보기는 호환되는 모델을 기다리고, 최종 전사에는 {model} 모델을 써요.",

  // Capture: recordings as they arrive
  Refining: "정리 중",
  "Needs review": "검토 필요",
  "Text appears here": "여기에 글이 나타나요",
  "This recording has no transcript yet.": "이 녹음에는 아직 전사문이 없어요.",
  "Listening for speech": "말소리를 기다리는 중",
  "No transcripts yet": "아직 전사문이 없어요",
  "What you say appears here.": "말한 내용이 여기에 나타나요.",
  "Start input and speak. The text appears here.":
    "입력을 시작하고 말해 보세요. 글이 여기에 나타나요.",
  "To type by voice in any app, {link}.":
    "어느 앱에서나 말로 입력하려면 {link}.",
  "turn on dictation": "받아쓰기를 켜세요",
  "Latest transcripts": "최근 전사문",
  "Copy transcript from {time}": "{time} 전사문 복사",

  // Capture: sensitivity and sources
  "Sensitivity: {value}": "감도: {value}",
  "Measuring…": "측정 중…",
  "Calibrate measures the room for 10 quiet seconds.":
    "보정은 조용한 상태에서 10초 동안 주변 소음을 재요.",
  "Start input to calibrate or see your level.":
    "보정하거나 입력 레벨을 보려면 입력을 시작하세요.",
  "More settings": "설정 더 보기",
  "System Default": "시스템 기본값",
  "Microphone settings…": "마이크 설정…",
  "Get more models…": "모델 더 받기…",

  // Capture: notices
  "Needs your attention": "확인이 필요한 항목",
  "Audio settings": "오디오 설정",
  "Choose folder": "폴더 선택",
  "Choose model": "모델 선택",
  "Open Activity": "활동 열기",
  Keep: "그대로 사용",
  "Recordings are waiting for a model": "녹음이 모델을 기다리고 있어요",
  "Microphone unavailable": "마이크를 사용할 수 없어요",
  "Recordings are saved in {folder}": "녹음은 {folder} 폴더에 저장돼요",
  "Choose where recordings are saved": "녹음을 저장할 위치를 선택해 주세요",
  "Transcripts and reports go there too.":
    "전사문과 보고서도 같은 곳에 저장해요.",
  "{model} is not connected": "{model} 모델이 연결되지 않았어요",
  "{model} transcribes until you set up {needs}.":
    "{needs} 설정 전까지는 {model} 모델로 전사해요.",
  "Transcription needs {needs}. Audio is still saved.":
    "전사하려면 {needs} 설정이 필요해요. 오디오는 계속 저장해요.",
  "an OpenRouter API key": "OpenRouter API 키",
  "an OpenAI API key": "OpenAI API 키",
  "a Soniox API key": "Soniox API 키",
  "a speech server": "음성 서버",
  "Install a transcription model": "전사 모델을 설치해 주세요",
  "{model} transcribes until the selected model is ready.":
    "선택한 모델이 준비될 때까지 {model} 모델로 전사해요.",
  "Recordings wait as audio until the selected model is ready.":
    "선택한 모델이 준비될 때까지 녹음은 오디오로 남겨 둬요.",
  "{names} is not installed. Install it or choose a fallback model.":
    "{names} 모델이 설치되어 있지 않아요. 설치하거나 대체 모델을 선택해 주세요.",
  "{names} are not installed. Install them or choose a fallback model.":
    "{names} 모델이 설치되어 있지 않아요. 설치하거나 대체 모델을 선택해 주세요.",
  "{names} is still downloading. Transcription starts when the download is done.":
    "{names} 모델을 아직 다운로드하고 있어요. 다운로드가 끝나면 전사를 시작해요.",
  "{names} are still downloading. Transcription starts when the download is done.":
    "{names} 모델을 아직 다운로드하고 있어요. 다운로드가 끝나면 전사를 시작해요.",
  "The microphone was disconnected or stopped responding.":
    "마이크 연결이 끊겼거나 응답이 없어요.",
  "Your Mac was too busy to keep up, so short parts of the recording are missing.":
    "Mac이 바빠 처리가 밀려서 녹음 일부가 짧게 빠졌어요.",
  "No sound from the microphone": "마이크에서 소리가 들리지 않아요",
  "Input stopped unexpectedly": "입력이 예기치 않게 멈췄어요",
  "Some audio was missed": "일부 오디오가 빠졌어요",
  "Recording problem": "녹음 문제",
  "No input detected from microphone '{device}' for {seconds}s. Check your microphone settings.":
    "'{device}' 마이크에서 {seconds}초 동안 입력이 감지되지 않았어요. 마이크 설정을 확인해 주세요.",

  // Dictation bubble
  "Listening…": "듣는 중…",
  "Starting…": "시작하는 중…",
  "Transcribing…": "전사하는 중…",
  Rewriting: "다듬는 중",
  "Rewriting…": "다듬는 중…",
  Translating: "번역 중",
  "Translating {language}…": "{language} 번역 중…",
  "Next: {name}": "다음: {name}",
  "{mode}, {language}": "{mode} · {language}",
  ", {language}": " · {language}",
  "to Korean": "한국어로",
  "to English": "영어로",
  "to Japanese": "일본어로",
  "to Chinese": "중국어로",
  "to Spanish": "스페인어로",
  "to Vietnamese": "베트남어로",
  "to French": "프랑스어로",
  "to German": "독일어로",
  "Primary only": "기본만",
  "Secondary only": "보조만",
  "Primary mic only": "기본 마이크만",
  "Secondary mic only": "보조 마이크만",
  "No sound": "소리 없음",
  "No sound from {name}": "소리 없음: {name}",
  "Dictation failed": "받아쓰기 실패",
  "1 minute left": "1분 남음",
  "{time} left": "{time} 남음",
};
