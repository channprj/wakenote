/** Messages that the Rust backend writes in English, and the file dialogs. */
export const backend = {
  // Microphones and live input
  "System Default": "시스템 기본값",
  "Microphone + System Audio": "마이크 + 시스템 오디오",
  "Secondary microphone {device_name} is unavailable":
    "보조 마이크 '{device_name}' 장치를 사용할 수 없어요.",
  "Pinned microphone {pinned} is unavailable; using {device_name}":
    "고정한 마이크 '{pinned}' 장치를 사용할 수 없어 대신 '{device_name}' 장치를 사용해요.",
  "Secondary microphone is unavailable; waiting for the same device":
    "보조 마이크를 사용할 수 없어요. 같은 장치가 다시 연결되기를 기다려요.",
  "Secondary microphone disconnected; waiting for the same device: {error}":
    "보조 마이크 연결이 끊겨 같은 장치가 다시 연결되기를 기다려요: {error}",
  "{microphone} is disconnected; waiting for the same device":
    "{microphone} 마이크 연결이 끊겼어요. 같은 장치가 다시 연결되기를 기다려요.",
  "primary microphone unavailable: {error}":
    "기본 마이크를 사용할 수 없어요: {error}",
  "secondary microphone unavailable: {error}":
    "보조 마이크를 사용할 수 없어요: {error}",
  "Primary microphone is not configured": "기본 마이크가 설정되어 있지 않아요.",
  "Primary microphone recovery failed: {error}. Try Refresh or reconnect the same device.":
    "기본 마이크를 다시 연결하지 못했어요: {error}. 새로 고침하거나 같은 장치를 다시 연결해 주세요.",
  "Microphone has not produced audio after several recovery attempts. Try Refresh or change the microphone priority.":
    "여러 번 다시 연결했지만 마이크에서 소리가 들어오지 않아요. 새로 고침하거나 마이크 우선순위를 바꿔 주세요.",
  "Unknown configured microphone: {device_id}":
    "설정된 마이크를 찾을 수 없어요: {device_id}",
  "Allow microphone access first.": "먼저 마이크 권한을 허용해 주세요.",
  "Microphone permission is required to start Live Input (status: {state}). Open WakeNote Settings > Audio to continue.":
    "실시간 입력을 시작하려면 마이크 권한이 필요해요(상태: {state}). WakeNote의 설정 > 오디오를 열어 주세요.",
  "Live input stream error: {error}": "실시간 입력에 오류가 났어요: {error}",
  "Live input dropped {frames} stale audio frames while processing was busy":
    "처리가 밀려 실시간 입력에서 지난 오디오 프레임 {frames}개를 버렸어요.",
  "audio stream error: {error}": "오디오 스트림 오류: {error}",
  "capture failed: {error}": "입력에 실패했어요: {error}",
  "Voice-aware Auto Level is unavailable; using unprocessed audio":
    "음성 인식 자동 레벨을 사용할 수 없어 처리하지 않은 소리를 사용해요.",
  "Voice-aware Auto Level policy is unavailable":
    "음성 인식 자동 레벨 설정을 불러오지 못했어요.",
  "audio device lookup did not finish within {seconds} seconds":
    "{seconds}초 안에 오디오 장치를 찾지 못했어요.",
  "audio device lookup disconnected": "오디오 장치를 찾다가 중단됐어요.",
  "cpal error: {error}": "오디오 장치 오류: {error}",
  "live capture is already running": "이미 실시간 입력 중이에요.",
  "no input device is available": "사용할 수 있는 입력 장치가 없어요.",
  "no output device is available": "사용할 수 있는 출력 장치가 없어요.",
  "input device did not become ready within 2 seconds":
    "입력 장치가 2초 안에 준비되지 않았어요.",
  "output device did not become ready within 2 seconds":
    "출력 장치가 2초 안에 준비되지 않았어요.",
  "input device startup disconnected": "입력 장치를 시작하다가 중단됐어요.",
  "output device startup disconnected": "출력 장치를 시작하다가 중단됐어요.",
  "input sample rate must be non-zero": "입력 샘플레이트는 0일 수 없어요.",
  "unsupported input sample format {format}":
    "지원하지 않는 입력 샘플 형식이에요: {format}",
  "unsupported output sample format {format}":
    "지원하지 않는 출력 샘플 형식이에요: {format}",
  "shared microphone capture is not open":
    "공유 마이크 입력이 열려 있지 않아요.",
  "shared microphone capture lock poisoned":
    "공유 마이크 입력에 문제가 생겼어요. WakeNote를 다시 시작해 주세요.",
  "capture session is not running": "진행 중인 입력이 없어요.",
  "secondary capture session is not running": "진행 중인 보조 입력이 없어요.",
  "merged capture session is not running": "진행 중인 합친 입력이 없어요.",
  "system capture session is not running":
    "진행 중인 시스템 오디오 입력이 없어요.",
  "{source} capture session is not running":
    "진행 중인 입력이 없어요: {source}",

  // Microphone input volume
  "Microphone input-volume control is unavailable on this platform":
    "이 환경에서는 마이크 입력 음량을 조절할 수 없어요.",
  "microphone input-volume control is unavailable on this platform":
    "이 환경에서는 마이크 입력 음량을 조절할 수 없어요.",
  "Microphone is unavailable": "마이크를 사용할 수 없어요.",
  "microphone device is unavailable: {error}":
    "마이크 장치를 사용할 수 없어요: {error}",
  "Multiple devices are named {label}":
    "같은 이름의 장치가 여러 개예요: {label}",
  "Microphone input volume is read-only": "마이크 입력 음량을 바꿀 수 없어요.",
  "microphone input volume is read-only: {error}":
    "마이크 입력 음량을 바꿀 수 없어요: {error}",
  "microphone input volume is unavailable: {error}":
    "마이크 입력 음량을 확인할 수 없어요: {error}",
  "This microphone does not expose macOS input volume":
    "이 마이크는 macOS 입력 음량을 지원하지 않아요.",
  "Core Audio {operation} failed with OSStatus {status}":
    "Core Audio 작업({operation})에 실패했어요(OSStatus {status}).",
  "Microphone input-volume control failed":
    "마이크 입력 음량을 조절하지 못했어요.",
  "microphone volume backend failed: {error}":
    "마이크 음량 조절에 실패했어요: {error}",

  // System audio and other apps
  "system-audio capture failed: {error}":
    "시스템 오디오를 가져오지 못했어요: {error}",
  "system-audio capture is only supported on macOS":
    "시스템 오디오 입력은 macOS에서만 지원해요.",
  "window enumeration is only supported on macOS":
    "창 목록은 macOS에서만 가져올 수 있어요.",
  "no display available for system-audio capture":
    "시스템 오디오를 가져올 화면이 없어요.",
  "System Audio": "시스템 오디오",
  "no shareable content": "녹음할 수 있는 화면이 없어요.",
  "shareable content was null elapsed_ms={elapsed}":
    "녹음할 화면 목록이 비어 있어요({elapsed}ms).",
  "could not query shareable content elapsed_ms={elapsed}: {message}":
    "녹음할 화면 목록을 가져오지 못했어요({elapsed}ms): {message}",
  "timed out querying shareable content elapsed_ms={elapsed} (Screen Recording permission?)":
    "녹음할 화면 목록을 제때 받지 못했어요({elapsed}ms). 화면 녹화 권한을 확인해 주세요.",
  "application with pid {pid} is not available for capture":
    "녹음할 수 없는 앱이에요(PID {pid}).",
  "failed to add audio stream output: {error}":
    "오디오 스트림 출력을 추가하지 못했어요: {error}",
  "failed to start system-audio capture elapsed_ms={elapsed}: {message}":
    "시스템 오디오 녹음을 시작하지 못했어요({elapsed}ms): {message}",
  "timed out starting system-audio capture elapsed_ms={elapsed}":
    "시스템 오디오 녹음을 제때 시작하지 못했어요({elapsed}ms).",
  "source capture state is unavailable": "앱 녹음 상태를 확인할 수 없어요.",
  "The app to record is no longer open.": "녹음할 앱이 이미 닫혔어요.",
  "Recording is paused or turned off in Settings.":
    "녹음이 일시 정지됐거나 설정에서 꺼져 있어요.",
  "Google Meet tabs and floating meet.google.com call windows":
    "Google Meet 탭과 떠 있는 meet.google.com 통화 창",
  "Zoom desktop app or windows titled Zoom Meeting":
    "Zoom 데스크톱 앱 또는 제목이 Zoom Meeting인 창",
  "YouTube tabs, videos, and YouTube Music windows":
    "YouTube 탭, 동영상, YouTube Music 창",

  // Permissions
  Allowed: "허용됨",
  "Needs access": "권한 필요",
  Denied: "거부됨",
  Restricted: "제한됨",
  Unsupported: "지원 안 됨",
  "Not requested": "요청 전",
  "WakeNote can type Dictation results into the focused app.":
    "WakeNote가 받아쓰기 결과를 선택한 앱에 입력할 수 있어요.",
  "WakeNote needs Accessibility access to type Dictation results at the cursor.":
    "받아쓰기 결과를 커서 위치에 입력하려면 손쉬운 사용 권한이 필요해요.",
  "Accessibility access is restricted by macOS policy.":
    "macOS 정책에 따라 손쉬운 사용 권한이 제한돼 있어요.",
  "This platform does not expose Accessibility permission status.":
    "이 환경에서는 손쉬운 사용 권한 상태를 알 수 없어요.",
  "WakeNote could not determine Accessibility permission status.":
    "손쉬운 사용 권한 상태를 확인하지 못했어요.",
  "WakeNote can capture system audio (Google Meet, YouTube).":
    "WakeNote가 시스템 오디오(Google Meet, YouTube)를 녹음할 수 있어요.",
  "Needed to record calls and the sound of other apps, not your microphone. Turn on WakeNote in System Settings, then restart WakeNote if it was just reinstalled.":
    "마이크가 아니라 통화와 다른 앱의 소리를 녹음할 때 필요해요. 시스템 설정에서 WakeNote를 켜고, 방금 다시 설치했다면 WakeNote를 다시 시작해 주세요.",
  "Enable Screen Recording for WakeNote in System Settings.":
    "시스템 설정에서 WakeNote의 화면 녹화를 허용해 주세요.",
  "Screen Recording access is restricted by macOS policy.":
    "macOS 정책에 따라 화면 녹화 권한이 제한돼 있어요.",
  "This platform does not expose Screen Recording permission status.":
    "이 환경에서는 화면 녹화 권한 상태를 알 수 없어요.",
  "WakeNote could not determine Screen Recording permission status.":
    "화면 녹화 권한 상태를 확인하지 못했어요.",
  "WakeNote can use the microphone.": "WakeNote가 마이크를 사용할 수 있어요.",
  "WakeNote needs microphone access before recording can start.":
    "녹음을 시작하려면 마이크 권한이 필요해요.",
  "Enable Microphone for WakeNote in System Settings.":
    "시스템 설정에서 WakeNote의 마이크를 허용해 주세요.",
  "Microphone access is restricted by macOS policy.":
    "macOS 정책에 따라 마이크 권한이 제한돼 있어요.",
  "This platform does not expose microphone permission status.":
    "이 환경에서는 마이크 권한 상태를 알 수 없어요.",
  "WakeNote could not determine microphone permission status.":
    "마이크 권한 상태를 확인하지 못했어요.",
  "WakeNote must be running from an installed .app bundle to offer drag authorization":
    "끌어다 놓아 허용하려면 설치한 .app에서 WakeNote를 실행해야 해요.",
  "Permission drag authorization is available only on macOS":
    "끌어다 놓아 허용하기는 macOS에서만 할 수 있어요.",
  "Could not open System Settings: {error}":
    "시스템 설정을 열지 못했어요: {error}",

  // Dictation bubble
  "Starting…": "시작하는 중…",
  "Listening…": "듣는 중…",
  "Transcribing…": "전사하는 중…",
  "Rewriting…": "다듬는 중…",
  "Listening · {details}": "듣는 중 · {details}",
  "Rewriting · {details}": "다듬는 중 · {details}",
  "Listening · To {language}": "듣는 중 · {language} 번역",
  "Rewriting · To {language}": "다듬는 중 · {language} 번역",
  "Listening · {details}, to {language}":
    "듣는 중 · {details}, {language} 번역",
  "Rewriting · {details}, to {language}":
    "다듬는 중 · {details}, {language} 번역",
  "Translating to {language}…": "{language} 번역 중…",
  "Listening · No sound from {names}": "듣는 중 · 소리 없음: {names}",
  "Listening · Next: {name}": "듣는 중 · 다음: {name}",
  "Next: {name}": "다음: {name}",
  "Primary mic only": "기본 마이크만",
  "Secondary mic only": "보조 마이크만",
  "Primary mic only · {mode}": "기본 마이크만 · {mode}",
  "Secondary mic only · {mode}": "보조 마이크만 · {mode}",
  "No speech detected": "말소리가 감지되지 않았어요",
  "No sound from {microphone}": "{microphone} 마이크에서 소리가 안 들려요",
  "Microphone not connected": "마이크가 연결되지 않았어요",
  "Microphone did not start": "마이크를 시작하지 못했어요",
  "Could not save the recording": "녹음을 저장하지 못했어요",
  "Transcription failed": "전사하지 못했어요",
  "Could not save the text": "텍스트를 저장하지 못했어요",
  "Could not type · saved in Transcripts": "입력 실패 · 전사 기록에 저장됨",
  "Text copied · Accessibility access is off":
    "텍스트 복사됨 · 손쉬운 사용 권한 꺼짐",
  "Dictation failed": "받아쓰기에 실패했어요",
  "API key missing or rejected": "API 키가 없거나 거부됐어요",
  "Provider spending limit reached": "제공업체 사용 한도에 도달했어요",
  "The provider is busy · try again":
    "제공업체가 혼잡해요 · 다시 시도해 주세요",
  "The provider reported an error": "제공업체에서 오류를 보냈어요",
  "No connection to the provider": "제공업체에 연결할 수 없어요",
  "The model returned no text": "모델이 텍스트를 보내지 않았어요",
  "Model not downloaded": "모델을 다운로드하지 않았어요",
  "Mode failed · typed as spoken": "모드 실패 · 말한 그대로 입력함",
  "Prompt failed · saved in Transcripts":
    "Enhanced Prompt 실패 · 전사 기록에 저장됨",
  "Translation failed · saved in Transcripts": "번역 실패 · 전사 기록에 저장됨",
  "Translation is not set up": "번역 설정이 필요해요",
  "Canceled · kept in Activity": "취소됨 · 활동에 보관",
  "Copied last dictation": "마지막 받아쓰기를 복사했어요",
  "No dictation yet": "아직 받아쓰기가 없어요",
  "Could not copy the last dictation": "마지막 받아쓰기를 복사하지 못했어요",
  "Dictation shortcut unavailable": "받아쓰기 단축키를 사용할 수 없어요",

  // Dictation notices and failures
  "The model is not downloaded": "모델을 다운로드하지 않았어요.",
  "No sound from {microphone}. Check that it is not muted, or choose another microphone in Settings › Audio.":
    "{microphone} 마이크에서 소리가 안 들려요. 음소거를 확인하거나 설정 › 오디오에서 다른 마이크를 선택해 주세요.",
  "Nothing was recorded. {error}. Check the microphone in Settings › Audio.":
    "녹음된 내용이 없어요. {error}. 설정 › 오디오에서 마이크를 확인해 주세요.",
  "The dictation could not be saved, so nothing was typed. {error}. Check the save folder and the free disk space.":
    "받아쓰기를 저장하지 못해 아무것도 입력하지 않았어요. {error}. 저장 폴더와 남은 디스크 공간을 확인해 주세요.",
  "The dictation was not transcribed. {error}. The recording is kept in your save folder.":
    "받아쓰기를 전사하지 못했어요. {error}. 녹음은 저장 폴더에 남아 있어요.",
  "The dictation was not transcribed. {error}. Retry it in Activity.":
    "받아쓰기를 전사하지 못했어요. {error}. 활동에서 다시 시도해 주세요.",
  "The text could not be saved, so nothing was typed. {error}.":
    "텍스트를 저장하지 못해 아무것도 입력하지 않았어요. {error}.",
  "The text could not be saved, so nothing was typed. {error}. Retry it in Activity.":
    "텍스트를 저장하지 못해 아무것도 입력하지 않았어요. {error}. 활동에서 다시 시도해 주세요.",
  "{error}. You can copy the text from Settings › Dictation › Recent dictations.":
    "{error}. 설정 › 받아쓰기 › 최근 받아쓰기에서 텍스트를 복사할 수 있어요.",
  "Dictation failed. {error}.": "받아쓰기에 실패했어요. {error}.",
  "Prompt failed, so nothing was typed. {error}. What you said is saved in Transcripts.":
    "Enhanced Prompt에 실패해 아무것도 입력하지 않았어요. {error}. 말한 내용은 전사 기록에 저장했어요.",
  "Translation failed, so nothing was typed. {error}. What you said is saved in Transcripts.":
    "번역에 실패해 아무것도 입력하지 않았어요. {error}. 말한 내용은 전사 기록에 저장했어요.",
  "The output mode failed, so Dictation was typed as spoken. {error}":
    "출력 모드에 실패해 말한 그대로 입력했어요. {error}",
  "Earlier dictation: {message}": "이전 받아쓰기: {message}",
  "Translation is not set up yet. {error}.":
    "번역이 아직 설정되지 않았어요. {error}.",
  "{microphone} is not connected":
    "{microphone} 마이크가 연결되어 있지 않아요.",
  "Primary: {error}": "기본 마이크: {error}",
  "Secondary: {error}": "보조 마이크: {error}",
  "Primary: {error}; Secondary: {other}":
    "기본 마이크: {error}; 보조 마이크: {other}",
  "The Dictation microphone is not connected":
    "받아쓰기 마이크가 연결되어 있지 않아요.",
  "Real-time transcription is unavailable": "실시간 전사를 사용할 수 없어요.",
  "Could not start Dictation transcription: {error}":
    "받아쓰기 전사를 시작하지 못했어요: {error}",
  "Could not schedule Dictation text input: {error}":
    "받아쓰기 텍스트 입력을 예약하지 못했어요: {error}",
  "could not start dictation cue: {error}":
    "받아쓰기 알림음을 재생하지 못했어요: {error}",
  "Dictation cancelled": "받아쓰기를 취소했어요.",
  "Dictation archive worker panicked": "받아쓰기를 보관하다가 오류가 났어요.",
  "dictation is not ready to record":
    "아직 받아쓰기를 녹음할 준비가 안 됐어요.",
  "dictation is not ready to transcribe":
    "아직 받아쓰기를 전사할 준비가 안 됐어요.",
  "dictation capture is already active": "이미 받아쓰기를 녹음 중이에요.",
  "dictation capture was already finalized": "받아쓰기 녹음이 이미 끝났어요.",
  "dictation requires at least one microphone slot":
    "받아쓰기에는 마이크가 하나 이상 필요해요.",
  "dictation operation is unavailable": "진행 중인 받아쓰기를 찾을 수 없어요.",
  "dictation requires a valid sample rate":
    "받아쓰기에 사용할 샘플레이트가 올바르지 않아요.",
  "dictation mix session is unavailable":
    "받아쓰기 마이크 합치기를 사용할 수 없어요.",
  "dictation settings snapshot is unavailable":
    "받아쓰기 설정을 불러오지 못했어요.",
  "dictation sample rate must be non-zero":
    "받아쓰기 샘플레이트는 0일 수 없어요.",
  "dictation recording has no captured microphone":
    "받아쓰기 녹음에 사용된 마이크가 없어요.",
  "Dictation microphone sample rate is unavailable":
    "받아쓰기 마이크의 샘플레이트를 확인할 수 없어요.",
  "dictation backend is unavailable":
    "받아쓰기를 사용할 수 없어요. WakeNote를 다시 시작해 주세요.",
  "dictation runtime is unavailable":
    "받아쓰기가 실행되고 있지 않아요. WakeNote를 다시 시작해 주세요.",

  // Shortcuts
  "Hold-to-dictate shortcut": "누르고 말하기 단축키",
  "Toggle dictation shortcut": "받아쓰기 전환 단축키",
  "Enhanced Prompt shortcut": "Enhanced Prompt 단축키",
  "Next mode shortcut": "다음 모드 단축키",
  "{first} overlaps {second}. Choose a different key combination.":
    "단축키가 겹쳐요: {first}, {second}. 다른 키 조합을 선택해 주세요.",
  "a modifier-only dictation shortcut is already registered":
    "보조 키만 쓰는 받아쓰기 단축키가 이미 등록되어 있어요.",
  "this modifier hotkey is already registered":
    "이 보조 키 단축키는 이미 등록되어 있어요.",
  "Enhanced Prompt requires a shortcut with a main key, such as Ctrl+Alt+Space":
    "Enhanced Prompt 단축키에는 Ctrl+Alt+Space처럼 일반 키가 필요해요.",
  "Enhanced Prompt requires a shortcut with a main key":
    "Enhanced Prompt 단축키에는 일반 키가 필요해요.",
  "Mode shortcuts require a main key along with the modifiers, such as Ctrl+Alt+M":
    "모드 단축키에는 Ctrl+Alt+M처럼 보조 키와 함께 일반 키가 필요해요.",
  "dictation shortcut cannot be empty": "받아쓰기 단축키를 입력해 주세요.",
  "the fn key is not supported for dictation shortcuts":
    "받아쓰기 단축키에는 fn 키를 사용할 수 없어요.",
  "a physical modifier shortcut must be used alone":
    "왼쪽·오른쪽 보조 키 단축키는 단독으로만 사용할 수 있어요.",
  "duplicate dictation shortcut modifier: {modifier}":
    "단축키에 같은 보조 키가 두 번 있어요: {modifier}",
  "dictation shortcut must contain exactly one main key":
    "받아쓰기 단축키에는 일반 키가 정확히 하나 있어야 해요.",
  "invalid dictation shortcut: {error}":
    "올바르지 않은 받아쓰기 단축키예요: {error}",
  "'{shortcut}' needs a main key along with the modifiers":
    "'{shortcut}' 단축키에는 보조 키와 함께 일반 키가 필요해요.",
  "could not register dictation shortcut '{shortcut}': {error}":
    "받아쓰기 단축키 '{shortcut}' 등록에 실패했어요: {error}",
  "dictation shortcut '{shortcut}' is already registered":
    "받아쓰기 단축키 '{shortcut}' 조합은 이미 등록되어 있어요.",
  "could not unregister dictation shortcut '{shortcut}': {error}":
    "받아쓰기 단축키 '{shortcut}' 해제에 실패했어요: {error}",
  "could not start the dictation shortcut worker: {error}":
    "받아쓰기 단축키 처리를 시작하지 못했어요: {error}",
  "could not start the dictation cancel key worker: {error}":
    "받아쓰기 취소 키 처리를 시작하지 못했어요: {error}",
  "could not start the modifier shortcut monitor: {error}":
    "보조 키 단축키 감시를 시작하지 못했어요: {error}",
  "Enable Dictation and Enhanced Prompt in Settings first":
    "먼저 설정에서 받아쓰기와 Enhanced Prompt를 켜 주세요.",
  "{error}; shortcut restore failed: {cause}":
    "{error}; 단축키를 되돌리지 못했어요: {cause}",
  "{error}; login setting restore failed: {cause}":
    "{error}; 로그인 시 실행 설정을 되돌리지 못했어요: {cause}",

  // Output modes, translation and typing
  "Auto-type requires Tiny ASR, Whisper or a cloud realtime model":
    "자동 입력에는 Tiny ASR, Whisper 또는 클라우드 실시간 모델이 필요해요.",
  "Unknown auto-type model: {model_id}":
    "알 수 없는 자동 입력 모델이에요: {model_id}",
  "Auto-type is falling behind. Choose a faster model or check Activity for failed transcription.":
    "자동 입력이 밀리고 있어요. 더 빠른 모델을 선택하거나 활동에서 실패한 전사를 확인해 주세요.",
  "Auto-type stopped this phrase because the model revised words already typed. The complete corrected transcript is available in Activity.":
    "모델이 이미 입력한 낱말을 고쳐서 이 문장의 자동 입력을 멈췄어요. 고친 전체 전사문은 활동에서 볼 수 있어요.",
  "Auto-type could not type the final transcript ({error}). The transcript is saved in Transcripts.":
    "최종 전사문을 자동 입력하지 못했어요({error}). 전사문은 전사 기록에 저장했어요.",
  "Could not schedule auto-type: {error}":
    "자동 입력을 예약하지 못했어요: {error}",
  "Could not copy Dictation text to the macOS pasteboard":
    "받아쓰기 텍스트를 클립보드에 복사하지 못했어요.",
  "Could not lock the native text input: {error}":
    "텍스트 입력 기능을 사용하지 못했어요: {error}",
  "Could not initialize native text input: {error}":
    "텍스트 입력 기능을 시작하지 못했어요: {error}",
  "Could not type Dictation text: {error}":
    "받아쓰기 텍스트를 입력하지 못했어요: {error}",
  "automatic transcript input is only supported on macOS":
    "전사문 자동 입력은 macOS에서만 지원해요.",
  "copying Dictation text is only supported on macOS":
    "받아쓰기 텍스트 복사는 macOS에서만 지원해요.",
  "The Dictation result was copied to the clipboard. WakeNote needs Accessibility permission to type it. Open System Settings → Privacy & Security → Accessibility and enable WakeNote.":
    "받아쓰기 결과를 클립보드에 복사했어요. 직접 입력하려면 손쉬운 사용 권한이 필요해요. 시스템 설정 → 개인정보 보호 및 보안 → 손쉬운 사용에서 WakeNote를 켜 주세요.",
  "WakeNote needs Accessibility permission to type the Dictation result while preserving the clipboard. Open System Settings → Privacy & Security → Accessibility and enable WakeNote.":
    "클립보드를 그대로 두고 받아쓰기 결과를 입력하려면 손쉬운 사용 권한이 필요해요. 시스템 설정 → 개인정보 보호 및 보안 → 손쉬운 사용에서 WakeNote를 켜 주세요.",
  "Invalid text-processing request id":
    "텍스트 처리 요청 ID가 올바르지 않아요.",
  "This text-processing request is already running":
    "이 텍스트 처리 요청은 이미 진행 중이에요.",
  "Too many text-processing requests. Try again shortly.":
    "텍스트 처리 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
  "Text processing cancelled": "텍스트 처리를 취소했어요.",
  "Text processing timed out. Your original transcript is unchanged.":
    "텍스트 처리 시간이 초과됐어요. 원래 전사문은 그대로예요.",
  "There is no text to process": "처리할 텍스트가 없어요.",
  "Select a shorter transcript (at most 100,000 characters)":
    "더 짧은 전사문을 선택해 주세요(최대 100,000자).",
  "As spoken types your words unchanged. Choose another mode to preview":
    "As spoken 모드는 말한 그대로 입력해요. 미리 보려면 다른 모드를 선택해 주세요.",
  "Add an OpenRouter API key in Settings → Integrations to use output modes, translation, or Enhanced Prompt":
    "출력 모드, 번역, Enhanced Prompt를 사용하려면 설정 → 연동에서 OpenRouter API 키를 추가해 주세요.",
  "Add an OpenRouter API key in Settings → Integrations":
    "설정 → 연동에서 OpenRouter API 키를 추가해 주세요.",
  "Configure a chat endpoint in Settings → Integrations":
    "설정 → 연동에서 채팅 서버를 설정해 주세요.",
  "Choose a target language, not Auto-detect":
    "자동 감지가 아닌 번역할 언어를 선택해 주세요.",
  "This output mode no longer exists. Choose another one":
    "이 출력 모드는 더 이상 없어요. 다른 모드를 선택해 주세요.",
  "Subtitle translation failed: {error}. The original text remains available.":
    "자막을 번역하지 못했어요: {error}. 원문은 그대로 볼 수 있어요.",

  // Transcription
  "Transcription queue is paused: model {model} is not installed. Open Settings > Transcription to download it.":
    "전사 대기열이 멈췄어요. 설치하지 않은 모델: {model}. 설정 > 전사에서 다운로드해 주세요.",
  "Live transcription model {model_id} is not installed. Open Settings > Transcription to download it.":
    "실시간 전사 모델을 설치하지 않았어요: {model_id}. 설정 > 전사에서 다운로드해 주세요.",
  "Live partial decode failed: {error}":
    "실시간 전사 중간 결과를 만들지 못했어요: {error}",
  "Live transcription result store is unavailable":
    "실시간 전사 결과 저장소를 사용할 수 없어요.",
  "Live transcription result wait failed":
    "실시간 전사 결과를 기다리다가 실패했어요.",
  "Live transcription timed out": "실시간 전사 시간이 초과됐어요.",
  "Live transcription result is missing": "실시간 전사 결과가 없어요.",
  "Low-confidence transcript": "신뢰도가 낮은 전사문",
  "Low-confidence transcript: {reason}": "신뢰도가 낮은 전사문이에요: {reason}",
  "Automatic editing failed. Kept the original transcript. {error}":
    "자동 편집에 실패해 원래 전사문을 남겼어요. {error}",
  "{primary}; fallback model {model_id} failed: {fallback}":
    "{primary}; 대체 모델({model_id})도 실패했어요: {fallback}",
  "model file not found: {path}": "모델 파일을 찾을 수 없어요: {path}",
  "unsupported audio format: {format}":
    "지원하지 않는 오디오 형식이에요: {format}",
  "m4a decode error: {error}": "m4a 파일을 읽지 못했어요: {error}",
  "wav decode error: {error}": "wav 파일을 읽지 못했어요: {error}",
  "native audio decode failed: {error}": "오디오를 읽지 못했어요: {error}",
  "transcription engine error: {error}": "전사 엔진 오류: {error}",
  "recorder error: {error}": "녹음 오류: {error}",
  "queue error: {error}": "대기열 오류: {error}",
  "io error: {error}": "파일 입출력 오류: {error}",
  "wav error: {error}": "wav 오류: {error}",
  "json error: {error}": "JSON 오류: {error}",
  "create_state: {error}": "전사 엔진을 준비하지 못했어요: {error}",
  "decode: {error}": "전사하지 못했어요: {error}",
  "Cannot read Whisper model: {error}": "Whisper 모델을 읽지 못했어요: {error}",
  "Cannot inspect Whisper model: {error}":
    "Whisper 모델을 확인하지 못했어요: {error}",
  "Whisper model is not a verified supported model. Install it from Settings > Transcription. Custom or modified Whisper files cannot be loaded.":
    "검증된 Whisper 모델이 아니에요. 설정 > 전사에서 설치해 주세요. 직접 만들었거나 수정한 Whisper 파일은 불러올 수 없어요.",
  "Not enough memory to verify the Whisper model.":
    "Whisper 모델을 확인할 메모리가 부족해요.",
  "Whisper context cache lock failed: {error}":
    "Whisper 모델 캐시를 사용하지 못했어요: {error}",
  "Tiny ASR {file}: {error}": "Tiny ASR 파일({file}) 오류: {error}",
  "Tiny ASR language detection: {error}": "Tiny ASR 언어 감지 오류: {error}",
  "sherpa-onnx model directory missing": "sherpa-onnx 모델 폴더가 없어요.",
  "no sherpa-onnx layout for {model_id}":
    "sherpa-onnx에서 사용할 수 없는 모델이에요: {model_id}",
  "SherpaOnnxCreateOnlineRecognizer failed":
    "sherpa-onnx 인식기를 만들지 못했어요.",
  "SherpaOnnxCreateOnlineStream failed":
    "sherpa-onnx 스트림을 만들지 못했어요.",
  "sherpa-onnx runtime is not built into this binary (rebuild with the asr-sherpa feature)":
    "이 빌드에는 sherpa-onnx가 없어요(asr-sherpa 기능을 켜고 다시 빌드해야 해요).",
  "unknown Qwen3-ASR model {model_id}":
    "알 수 없는 Qwen3-ASR 모델이에요: {model_id}",
  "Qwen3-ASR {label} is missing at {path}; run Set up Qwen3-ASR in Models":
    "Qwen3-ASR 구성 요소가 없어요({label}): {path}. 모델에서 Qwen3-ASR 설정을 실행해 주세요.",
  "Python runtime": "Python 런타임",
  "WakeNote runner": "WakeNote 실행 파일",
  "model directory": "모델 폴더",
  "Qwen3-ASR exited with {code}": "Qwen3-ASR 실행이 중단됐어요: {code}",
  "external ASR command not found at {path}: {error}":
    "외부 ASR 명령을 찾을 수 없어요: {path}: {error}",
  "external ASR command is empty at {path}":
    "외부 ASR 명령이 비어 있어요: {path}",
  "external ASR command exited with {code}":
    "외부 ASR 명령이 오류로 끝났어요: {code}",
  "unsupported recorded realtime model":
    "저장한 녹음에는 사용할 수 없는 실시간 모델이에요.",
  "Activity reprocessing cancelled": "활동의 다시 전사를 취소했어요.",

  // Cloud providers
  "Custom endpoint": "음성 서버",
  "Chat endpoint": "채팅 서버",
  "Enter a valid http:// or https:// base URL.":
    "올바른 http:// 또는 https:// 기본 URL을 입력해 주세요.",
  "Enter the base URL without credentials, a query, or a fragment.":
    "로그인 정보, 쿼리, 프래그먼트 없이 기본 URL을 입력해 주세요.",
  "Enter the model name the endpoint expects.":
    "서버에서 사용하는 모델 이름을 입력해 주세요.",
  "{provider} API key is not configured; add it in Settings > Integrations":
    "{provider} API 키가 없어요. 설정 > 연동에서 추가해 주세요.",
  "OpenAI-compatible speech server is not configured; add its URL and model in Settings > Integrations":
    "OpenAI 호환 음성 서버가 설정되지 않았어요. 설정 > 연동에서 URL과 모델을 추가해 주세요.",
  "could not read audio for {provider}: {message}":
    "{provider}에 보낼 오디오를 읽지 못했어요: {message}",
  "unsupported audio format for {provider}":
    "{provider}에서 지원하지 않는 오디오 형식이에요.",
  "{provider} transcription request timed out":
    "{provider} 전사 요청 시간이 초과됐어요.",
  "{provider} transcription request failed":
    "{provider} 전사 요청에 실패했어요.",
  "{provider} transcription failed with HTTP {status}":
    "{provider} 전사에 실패했어요(HTTP {status}).",
  "{provider} returned an invalid transcription response":
    "{provider}에서 올바르지 않은 전사 응답을 보냈어요.",
  "{provider} returned an empty transcript":
    "{provider}에서 빈 전사문을 보냈어요.",
  "{message} [request {request_id}]": "{message} [요청 {request_id}]",
  "Soniox labels speakers in recordings of up to 5 hours. Start over without speaker labels to transcribe this one.":
    "Soniox는 5시간 이하의 녹음에서만 화자를 구분해요. 화자 구분 없이 처음부터 다시 전사해 주세요.",
  "Soniox transcription timed out": "Soniox 전사 시간이 초과됐어요.",
  "Soniox transcription was canceled": "Soniox 전사가 취소됐어요.",
  "Soniox transcription failed": "Soniox 전사에 실패했어요.",
  "Soniox transcription failed ({code})": "Soniox 전사에 실패했어요({code}).",
  "Soniox transcription failed with HTTP {status} ({code})":
    "Soniox 전사에 실패했어요(HTTP {status}, {code}).",
  "Soniox real-time transcription failed": "Soniox 실시간 전사에 실패했어요.",
  "Soniox real-time transcription failed ({code})":
    "Soniox 실시간 전사에 실패했어요({code}).",
  "Soniox real-time transcription failed with HTTP {status}":
    "Soniox 실시간 전사에 실패했어요(HTTP {status}).",
  "Soniox real-time transcription failed with HTTP {status} ({code})":
    "Soniox 실시간 전사에 실패했어요(HTTP {status}, {code}).",
  "Soniox real-time transcription session is unavailable":
    "Soniox 실시간 전사 세션을 사용할 수 없어요.",
  "Soniox real-time transcription connection failed":
    "Soniox 실시간 전사에 연결하지 못했어요.",
  "Soniox real-time transcription timed out":
    "Soniox 실시간 전사 시간이 초과됐어요.",
  "Soniox returned an invalid real-time transcription response":
    "Soniox에서 올바르지 않은 실시간 전사 응답을 보냈어요.",
  "OpenAI live transcription session is unavailable":
    "OpenAI 실시간 전사 세션을 사용할 수 없어요.",
  "OpenAI live transcription session ended before commit":
    "OpenAI 실시간 전사 세션이 결과를 확정하기 전에 끝났어요.",
  "OpenAI live transcription session was not ready":
    "OpenAI 실시간 전사 세션이 준비되지 않았어요.",
  "OpenAI live transcription timed out":
    "OpenAI 실시간 전사 시간이 초과됐어요.",
  "OpenAI live transcription failed": "OpenAI 실시간 전사에 실패했어요.",
  "OpenAI live transcription connection failed":
    "OpenAI 실시간 전사에 연결하지 못했어요.",
  "OpenRouter API key cannot be blank": "OpenRouter API 키를 입력해 주세요.",
  "OpenAI API key cannot be blank": "OpenAI API 키를 입력해 주세요.",
  "Soniox API key cannot be blank": "Soniox API 키를 입력해 주세요.",
  "Local estimate; verify final charges in your provider billing dashboard.":
    "이 Mac에서 계산한 예상 금액이에요. 실제 청구액은 제공업체의 결제 화면에서 확인해 주세요.",

  // Queue and Activity
  "cancelled by user": "직접 취소했어요.",
  Cancelled: "취소됨",
  "cancelled for deletion by user": "삭제하려고 직접 취소했어요.",
  "Skipped by user": "직접 건너뛰었어요.",
  "recovered from interrupted app session":
    "앱이 중간에 종료돼 작업을 복구했어요.",
  "no running job": "실행 중인 작업이 없어요.",
  "job {id} not found": "{id}번 작업을 찾을 수 없어요.",
  "job {id} is currently running": "{id}번 작업은 지금 실행 중이에요.",
  "job {id} is not running": "{id}번 작업은 실행 중이 아니에요.",
  "job {id} is still stopping; retry it once the current run ends":
    "{id}번 작업을 아직 멈추는 중이에요. 끝난 뒤에 다시 시도해 주세요.",
  "job {id} cannot be retried because its audio file is no longer available":
    "오디오 파일이 없어 {id}번 작업을 다시 시도할 수 없어요.",
  "job {id} cannot be retried from {state}":
    "{id}번 작업은 지금 다시 시도할 수 없어요(상태: {state}).",
  "job {id} cannot be reprocessed from {state}":
    "{id}번 작업은 지금 다시 전사할 수 없어요(상태: {state}).",
  "job {id} cannot be skipped from {state}":
    "{id}번 작업은 지금 건너뛸 수 없어요(상태: {state}).",
  "job {id} audio is not an existing m4a, mp3, or wav file":
    "{id}번 작업의 오디오가 m4a, mp3, wav 파일이 아니거나 파일이 없어요.",
  "completed jobs can only carry warning issues":
    "완료한 작업에는 경고만 남길 수 있어요.",
  "only existing m4a, mp3, and wav audio files can be regenerated":
    "남아 있는 m4a, mp3, wav 오디오 파일만 다시 전사할 수 있어요.",
  "select at least one job to reprocess": "다시 전사할 작업을 선택해 주세요.",
  "select at least one Activity item to move to Trash":
    "휴지통으로 옮길 활동 항목을 선택해 주세요.",
  "select at least one Transcript item to move to Trash":
    "휴지통으로 옮길 전사 기록을 선택해 주세요.",
  "only m4a, mp3, and wav audio files can be moved to Trash":
    "m4a, mp3, wav 오디오 파일만 휴지통으로 옮길 수 있어요.",

  // Meetings
  "Microphone permission is required for Meeting Mode":
    "회의 녹음에는 마이크 권한이 필요해요.",
  "Screen & System Audio permission is required for Meeting Mode":
    "회의 녹음에는 화면 및 시스템 오디오 녹음 권한이 필요해요.",
  "Meeting Mode is already recording": "이미 회의를 녹음 중이에요.",
  "Another meeting ({current}) is being processed. Try again after it finishes.":
    "다른 회의를 처리하고 있어요: {current}. 끝난 뒤에 다시 시도해 주세요.",
  "Some Meeting audio frames were dropped while saving; Live Transcription continued":
    "회의 오디오를 저장하다가 일부가 빠졌어요. 실시간 전사는 계속됐어요.",
  "Microphone audio was unavailable; this Meeting contains system audio only":
    "마이크를 사용할 수 없어 이 회의에는 시스템 오디오만 담겼어요.",
  "Microphone audio stopped during this Meeting; later audio may contain system sound only":
    "회의 중에 마이크 소리가 끊겼어요. 이후에는 시스템 소리만 담겼을 수 있어요.",
  "Interrupted because the app was closed (resumable)":
    "앱이 종료돼 중단됐어요(이어서 할 수 있어요).",
  "WakeNote closed during this recording. Everything up to that moment is here.":
    "녹음 중에 WakeNote가 종료됐어요. 그때까지의 내용은 여기에 있어요.",
  "One or more meeting segments failed to transcribe":
    "회의의 일부 구간을 전사하지 못했어요.",
  "Segment {index} audio read failed: {error}":
    "{index}번 구간의 오디오를 읽지 못했어요: {error}",
  "Segment {index} audio read failed":
    "{index}번 구간의 오디오를 읽지 못했어요.",
  "Segment {index} transcription failed: {error}":
    "{index}번 구간을 전사하지 못했어요: {error}",
  "Segment {index} transcription failed": "{index}번 구간을 전사하지 못했어요.",
  "audio decode failed: {error}": "오디오를 읽지 못했어요: {error}",
  "audio analysis failed: {error}": "오디오를 분석하지 못했어요: {error}",
  "model load failed: {error}": "모델을 불러오지 못했어요: {error}",
  "transcription client setup failed: {error}":
    "전사 연결을 준비하지 못했어요: {error}",
  "saved Meeting realtime replay is unavailable":
    "저장한 회의를 실시간 모델로 다시 처리할 수 없어요.",
  "saved Meeting realtime replay was canceled":
    "저장한 회의의 다시 처리를 취소했어요.",
  "meeting capture sample rate must be greater than zero":
    "회의 녹음 샘플레이트는 0보다 커야 해요.",
  "meeting capture writer is already finalized":
    "회의 녹음 저장이 이미 끝났어요.",
  "meeting capture audio is unavailable: {error}":
    "회의 녹음 오디오를 사용할 수 없어요: {error}",
  "meeting capture audio is empty": "회의 녹음 오디오가 비어 있어요.",
  "Meeting audio encoding failed; saved recovery WAV instead: {error}":
    "회의 오디오를 압축하지 못해 복구용 WAV로 저장했어요: {error}",
  "Meeting audio finalization failed; saved recovery WAV instead: {error}":
    "회의 오디오 저장을 마치지 못해 복구용 WAV로 저장했어요: {error}",
  "Meeting audio writer failed; saved recovery WAV instead: {error}":
    "회의 오디오를 쓰지 못해 복구용 WAV로 저장했어요: {error}",
  "meeting recovery audio is unavailable: {error}":
    "회의 복구용 오디오를 사용할 수 없어요: {error}",
  "meeting recovery audio is empty": "회의 복구용 오디오가 비어 있어요.",
  "could not preserve meeting recovery audio: {error}":
    "회의 복구용 오디오를 보관하지 못했어요: {error}",
  "no available meeting id after 999 collisions":
    "새 회의 ID를 만들지 못했어요. 잠시 후 다시 시도해 주세요.",
  "manual meeting writer is unavailable":
    "회의 녹음 저장 기능을 사용할 수 없어요.",
  "manual meeting recorder is unavailable": "회의 녹음기를 사용할 수 없어요.",
  "manual meeting writer stopped unexpectedly":
    "회의 녹음 저장이 갑자기 중단됐어요.",
  "manual meeting writer did not return a result":
    "회의 녹음 저장 결과를 받지 못했어요.",
  "manual meeting writer did not acknowledge abort":
    "회의 녹음 저장이 중단 요청에 응답하지 않았어요.",
  "upload source is not a file": "가져올 대상이 파일이 아니에요.",
  "only mp3, m4a, and wav files can be transcribed":
    "mp3, m4a, wav 파일만 전사할 수 있어요.",
  "invalid meeting id": "회의 ID가 올바르지 않아요.",
  "The meeting could not be found: {error}": "회의를 찾지 못했어요: {error}",
  "The meeting is outside the save folder": "회의가 저장 폴더 밖에 있어요.",
  "Speakers can be named once the transcription is finished":
    "전사가 끝나면 화자 이름을 지정할 수 있어요.",
  "This speaker is not in the meeting": "이 회의에 없는 화자예요.",
  "It waits to be transcribed. Cancel that first.":
    "전사를 기다리는 중이에요. 먼저 취소해 주세요.",
  "It is being transcribed. Cancel that first.":
    "전사하는 중이에요. 먼저 취소해 주세요.",
  "It is still being recorded or saved. Stop the recording first.":
    "아직 녹음하거나 저장하는 중이에요. 먼저 녹음을 중지해 주세요.",
  "The meeting could not be read: {error}": "회의를 읽지 못했어요: {error}",
  "meeting is not ready to start transcription":
    "아직 회의를 전사할 준비가 안 됐어요.",
  "only a queued meeting can be canceled before processing":
    "대기 중인 회의만 처리 전에 취소할 수 있어요.",
  "the capture audio is still being recorded": "아직 녹음 중인 오디오예요.",
  "the capture audio has an unexpected header":
    "녹음 오디오의 형식이 올바르지 않아요.",
  "selected model is not a realtime Meeting model":
    "선택한 모델은 회의 실시간 전사를 지원하지 않아요.",
  "selected model does not support saved Meeting transcription":
    "선택한 모델은 저장한 회의 전사를 지원하지 않아요.",
  "selected Meeting model is not currently runnable":
    "선택한 회의 모델을 지금은 실행할 수 없어요.",
  "selected model does not support speaker separation":
    "선택한 모델은 화자 구분을 지원하지 않아요.",
  "selected meeting transcription model was not found":
    "선택한 회의 전사 모델을 찾을 수 없어요.",
  "meeting job is already scheduled": "이 회의 작업은 이미 예약되어 있어요.",
  "meeting job could not be started": "회의 작업을 시작하지 못했어요.",
  "OpenAI realtime manager is unavailable":
    "OpenAI 실시간 전사를 사용할 수 없어요.",
  "Soniox realtime manager is unavailable":
    "Soniox 실시간 전사를 사용할 수 없어요.",

  // Speakers
  "Voice match (ERes2NetV2)": "목소리 일치 (ERes2NetV2)",
  "speaker embedding engine is not built into this app":
    "이 앱에는 화자 인식 엔진이 없어요.",
  "speaker model is not downloaded: {path}":
    "화자 모델을 다운로드하지 않았어요: {path}",
  "clip is shorter than one second": "1초보다 짧은 구간이에요.",
  "speaker embedding failed: {error}": "화자 특징을 분석하지 못했어요: {error}",
  "embedding has {actual} dimensions; the profile uses {expected}":
    "목소리 데이터의 차원이 달라요(현재 {actual}, 프로필 {expected}).",
  "invalid recording file name: {name}":
    "녹음 파일 이름이 올바르지 않아요: {name}",
  "voice profile is unreadable: {error}":
    "목소리 프로필을 읽지 못했어요: {error}",

  // Reports
  "Preparing transcript context": "전사문을 준비하는 중",
  "Drafting report": "초안을 작성하는 중",
  "Improving draft from quality feedback":
    "품질 의견을 반영해 초안을 다듬는 중",
  "Checking success criteria": "완료 조건을 확인하는 중",
  "Saving report": "보고서를 저장하는 중",
  "Success criteria met": "완료 조건을 충족했어요",
  "Maximum iterations reached; saved the latest draft":
    "최대 반복 횟수에 도달해 마지막 초안을 저장했어요",
  "A later step failed; saved the latest draft":
    "이후 단계가 실패해 마지막 초안을 저장했어요",
  "Queued for report generation": "보고서 작성 대기 중",
  "Stopping report generation": "보고서 작성을 멈추는 중",
  "Report generation cancelled": "보고서 작성을 취소했어요",
  "report generation cancelled": "보고서 작성을 취소했어요.",
  "Report generation failed": "보고서를 작성하지 못했어요",
  "The report has not been evaluated yet.": "아직 보고서를 검토하지 않았어요.",
  "This draft was not checked. {error}": "이 초안은 검토하지 못했어요. {error}",
  "{feedback} The next pass failed: {error}":
    "{feedback} 다음 단계에 실패했어요: {error}",
  "The model did not answer the check in the expected form":
    "모델이 검토 결과를 정해진 형식으로 답하지 않았어요",
  "The model did not answer the check in the expected form: {error}":
    "모델이 검토 결과를 정해진 형식으로 답하지 않았어요: {error}",
  "The model did not answer the check in the expected form: no feedback":
    "모델이 검토 결과를 정해진 형식으로 답하지 않았어요: 의견 없음",
  "WakeNote closed before this report finished":
    "보고서가 끝나기 전에 WakeNote가 종료됐어요.",
  "The meeting was deleted before this report started":
    "보고서를 시작하기 전에 회의가 삭제됐어요.",
  "Select at least one transcript": "전사문을 하나 이상 선택해 주세요.",
  "{provider} request failed. Check the server and connection.":
    "{provider} 요청에 실패했어요. 서버와 연결을 확인해 주세요.",
  "{provider} request failed with HTTP {status}":
    "{provider} 요청에 실패했어요(HTTP {status}).",
  "{provider} response could not be read": "{provider} 응답을 읽지 못했어요.",
  "Chat response was incomplete or filtered by the provider":
    "응답이 중간에 끊겼거나 제공업체에서 걸러냈어요.",
  "Chat response did not include assistant content": "응답에 내용이 없어요.",
  "Report run {run_id} is not retryable":
    "다시 시도할 수 없는 보고서 작업이에요: {run_id}",
  "Invalid report run file name": "보고서 작업 파일 이름이 올바르지 않아요.",
  "Invalid report run id: {run_id}":
    "보고서 작업 ID가 올바르지 않아요: {run_id}",
  "Invalid recovery cutoff: {error}":
    "복구 기준 시각이 올바르지 않아요: {error}",
  "Report not found: {report_id}": "보고서를 찾을 수 없어요: {report_id}",
  "Invalid report id": "보고서 ID가 올바르지 않아요.",
  "Choose a destination for the Markdown report":
    "Markdown 보고서를 저장할 위치를 선택해 주세요.",
  "Could not create report id": "보고서 ID를 만들지 못했어요.",
  "Could not create report file name": "보고서 파일 이름을 만들지 못했어요.",

  // Models
  "unknown model {model_id}": "알 수 없는 모델이에요: {model_id}",
  "model {model_id} not found": "모델을 찾을 수 없어요: {model_id}",
  "model {model_id} is not ready": "아직 준비되지 않은 모델이에요: {model_id}",
  "model {model_id} does not support audio reprocessing":
    "다시 전사를 지원하지 않는 모델이에요: {model_id}",
  "model {model_id} has no download URL":
    "다운로드 주소가 없는 모델이에요: {model_id}",
  "model {model_id} download is already active":
    "이미 다운로드 중인 모델이에요: {model_id}",
  "model {model_id} download is active": "다운로드 중인 모델이에요: {model_id}",
  "model {model_id} is already installed": "이미 설치한 모델이에요: {model_id}",
  "model {model_id} has no active download":
    "다운로드 중이 아닌 모델이에요: {model_id}",
  "cannot delete model {model_id} while it is in use":
    "사용 중인 모델은 삭제할 수 없어요: {model_id}",
  "model download error: {error}": "모델 다운로드 오류: {error}",
  "model checksum mismatch: expected {expected}, got {actual}":
    "모델 파일이 손상됐어요(예상 체크섬 {expected}, 실제 {actual}).",
  "not enough disk space for model download: need {required_bytes} bytes, have {available_bytes} bytes":
    "디스크 공간이 부족해요. 필요한 용량 {required_bytes}바이트, 남은 용량 {available_bytes}바이트.",
  "model download cancelled: {model_id}":
    "모델 다운로드를 취소했어요: {model_id}",
  "model registry error: {error}": "모델 목록 오류: {error}",
  "model verification failed": "모델 확인에 실패했어요.",
  "extracted archive is missing expected model files":
    "압축을 푼 파일에 필요한 모델 파일이 없어요.",
  "tar exited with {code}": "압축 풀기에 실패했어요: {code}",
  "invalid model archive directory":
    "모델 압축 파일의 폴더 구성이 올바르지 않아요.",
  "model archive contains a non-regular data file":
    "모델 압축 파일에 일반 파일이 아닌 항목이 있어요.",
  "model archive contains a hard link": "모델 압축 파일에 하드 링크가 있어요.",
  "no Qwen3-ASR specification for {model_id}":
    "Qwen3-ASR 설정 정보가 없는 모델이에요: {model_id}",
  "Qwen3-ASR setup requires uv or Python 3.10+. Install uv, or set WAKENOTE_QWEN3_ASR_PYTHON.":
    "Qwen3-ASR을 설정하려면 uv 또는 Python 3.10 이상이 필요해요. uv를 설치하거나 WAKENOTE_QWEN3_ASR_PYTHON을 설정해 주세요.",
  "Qwen3-ASR Python environment was not created at {path}":
    "Qwen3-ASR용 Python 환경을 만들지 못했어요: {path}",
  "Qwen3-ASR runtime or model files are incomplete":
    "Qwen3-ASR 런타임이나 모델 파일이 빠져 있어요.",
  "Qwen3-ASR setup verification failed": "Qwen3-ASR 설정 확인에 실패했어요.",
  "could not start Qwen3-ASR setup: {error}":
    "Qwen3-ASR 설정을 시작하지 못했어요: {error}",
  "Qwen3-ASR setup exited with {code}": "Qwen3-ASR 설정이 중단됐어요: {code}",
  "unable to parse df output": "남은 디스크 공간을 확인하지 못했어요.",

  // Dictionary file
  "line {line}: {message}": "{line}번째 줄: {message}",
  "dictionary.txt exceeds the 1 MiB limit":
    "dictionary.txt 파일이 1 MiB 한도를 넘어요.",
  "dictionary.txt supports at most {max} active lines":
    "dictionary.txt 파일은 사용하는 줄을 최대 {max}개까지 지원해요.",
  "canonical term is required": "표준 낱말이 필요해요.",
  "duplicate canonical term: {term}": "표준 낱말이 중복돼요: {term}",
  "alias cannot be empty": "다른 표기는 비워 둘 수 없어요.",
  "dictionary.txt must be valid UTF-8":
    "dictionary.txt 파일은 UTF-8 형식이어야 해요.",
  "could not write {path}: {error}": "파일을 쓰지 못했어요: {path}: {error}",
  "could not open {path}: {error}": "파일을 열지 못했어요: {path}: {error}",
  "could not read {path}: {error}": "파일을 읽지 못했어요: {path}: {error}",

  // Settings and saved data
  "Could not save settings: {error}": "설정을 저장하지 못했어요: {error}",
  "App persistence is not configured": "앱 저장 공간이 설정되지 않았어요.",
  "app persistence is unavailable": "앱 저장 공간을 사용할 수 없어요.",
  "invalid secret: {error}": "키 값이 올바르지 않아요: {error}",
  "list visibility target id cannot be blank": "숨길 항목의 ID가 비어 있어요.",
  "unsupported list visibility version {version}":
    "지원하지 않는 숨김 목록 버전이에요: {version}",
  "app state directory must not be a symbolic link":
    "앱 상태 폴더는 심볼릭 링크일 수 없어요.",
  "app state must be a regular file": "앱 상태 파일은 일반 파일이어야 해요.",
  "app state must not be a hard link": "앱 상태 파일은 하드 링크일 수 없어요.",
  "app state needs a parent directory": "앱 상태 파일의 상위 폴더가 필요해요.",

  // Webhooks
  "Enter a valid http:// or https:// webhook URL.":
    "올바른 http:// 또는 https:// 웹훅 URL을 입력해 주세요.",
  "Webhook settings are unavailable.": "웹훅 설정을 불러올 수 없어요.",
  "Select a recent webhook event.": "최근 웹훅 이벤트를 선택해 주세요.",
  "Select between 1 and 100 recent failed webhook events.":
    "최근에 실패한 웹훅 이벤트를 1~100개 선택해 주세요.",
  "Webhook history is unavailable. Delivery continues in the background.":
    "웹훅 기록을 사용할 수 없어요. 전송은 백그라운드에서 계속돼요.",
  "Invalid endpoint": "잘못된 주소",

  // Transcripts and recording files
  "path has no containing folder": "상위 폴더가 없는 경로예요.",
  "containing folder does not exist": "파일이 있던 폴더가 없어요.",
  "only mp3, m4a, and wav recordings can be played":
    "mp3, m4a, wav 녹음만 재생할 수 있어요.",
  "recording path is not a file": "녹음 경로가 파일이 아니에요.",
  "recording file is empty": "녹음 파일이 비어 있어요.",
  "recording file is not readable: {error}":
    "녹음 파일을 읽지 못했어요: {error}",
  "recording path has no day directory": "녹음 경로에 날짜 폴더가 없어요.",
  "recording day directory is not valid UTF-8":
    "녹음 날짜 폴더 이름이 UTF-8이 아니에요.",
  "recording is not inside a YYYYMMDD directory: {path}":
    "녹음이 YYYYMMDD 폴더 안에 없어요: {path}",
  "recording day directory has no save root":
    "녹음 날짜 폴더의 저장 폴더가 없어요.",
  "uploaded recording directory has no save root":
    "가져온 녹음 폴더의 저장 폴더가 없어요.",
  "failed to read transcript {path}: {error}":
    "전사문을 읽지 못했어요: {path}: {error}",
  "transcript day index refresh lock failed: {error}":
    "날짜별 전사 목록을 갱신하지 못했어요: {error}",
  "transcript day index path has no parent":
    "날짜별 전사 목록의 상위 폴더가 없어요.",
  "the Transcript day index cannot be moved to Trash":
    "날짜별 전사 목록은 휴지통으로 옮길 수 없어요.",
  "selected path is not a Transcript text sidecar: {path}":
    "선택한 경로가 전사문 텍스트 파일이 아니에요: {path}",
  "failed to resolve save root {path}: {error}":
    "저장 폴더를 확인하지 못했어요: {path}: {error}",
  "selected Transcript path has no parent directory":
    "선택한 전사문의 상위 폴더가 없어요.",
  "failed to resolve Transcript directory {path}: {error}":
    "전사문 폴더를 확인하지 못했어요: {path}: {error}",
  "selected Transcript is outside the configured save root: {path}":
    "선택한 전사문이 저장 폴더 밖에 있어요: {path}",
  "selected Transcript is not inside a YYYYMMDD recording directory: {path}":
    "선택한 전사문이 YYYYMMDD 녹음 폴더 안에 없어요: {path}",
  "Transcript {path} belongs to running job {id}":
    "{id}번 작업에서 처리 중인 전사문이에요: {path}",
  "failed to refresh Transcript index: {index_error}; rollback incomplete: {restore_error}":
    "전사 목록을 갱신하지 못했어요: {index_error}; 일부 파일을 되돌리지 못했어요: {restore_error}",
  "failed to refresh Transcript index: {index_error}; bundle restored":
    "전사 목록을 갱신하지 못해 파일을 되돌렸어요: {index_error}",
  "timed out waiting for cancelled transcription workers: {workers}":
    "취소한 전사 작업이 제때 끝나지 않았어요: {workers}",
  "transcript text is empty": "전사문이 비어 있어요.",
  "m4a encoding requires the native macOS encoder bridge":
    "m4a로 저장하려면 macOS 인코더가 필요해요.",
  "m4a encoder failed: {error}": "m4a로 저장하지 못했어요: {error}",
  "native mp3 encoder failed: {error}": "mp3로 저장하지 못했어요: {error}",
  "ffmpeg exited with status {code}": "ffmpeg가 오류로 끝났어요: {code}",
  "native decoder failed ({native_error}); fallback decoder failed ({fallback_error})":
    "오디오를 읽지 못했어요. 기본 방식: {native_error}; 대체 방식: {fallback_error}",
  "native encoder failed ({native_error}); fallback encoder failed ({fallback_error})":
    "오디오를 저장하지 못했어요. 기본 방식: {native_error}; 대체 방식: {fallback_error}",
  "{command} exited with status {code}":
    "{command} 명령이 오류로 끝났어요: {code}",
  "{command} could not start: {error}":
    "{command} 명령을 시작하지 못했어요: {error}",
  "no available filename after 999 collisions":
    "사용할 수 있는 파일 이름을 만들지 못했어요.",
  "no available upload filename after 999 collisions":
    "가져온 파일에 사용할 이름을 만들지 못했어요.",
  "only mp3, m4a, and wav audio files can be uploaded":
    "mp3, m4a, wav 오디오 파일만 가져올 수 있어요.",
  "audio filename is missing": "오디오 파일 이름이 없어요.",

  // Audio merge
  "audio merge could not prepare combined audio: {error}":
    "합칠 오디오를 준비하지 못했어요: {error}",
  "audio merge could not normalize input {input}":
    "합칠 파일의 형식을 맞추지 못했어요: {input}",
  "audio merge could not append input {input}: {error}":
    "파일을 이어 붙이지 못했어요: {input}: {error}",
  "audio merge could not finalize combined audio: {error}":
    "합친 오디오를 마무리하지 못했어요: {error}",
  "audio merge could not save destination {path}: {error}":
    "합친 파일을 저장하지 못했어요: {path}: {error}",
  "audio merge requires at least {min} and at most {max} inputs":
    "파일은 {min}개 이상 {max}개 이하로 합칠 수 있어요.",
  "audio merge destination must use the .m4a extension":
    "합친 파일의 확장자는 .m4a여야 해요.",
  "audio merge destination requires a parent directory":
    "합친 파일을 저장할 폴더를 지정해 주세요.",
  "audio merge destination parent directory does not exist":
    "합친 파일을 저장할 폴더가 없어요.",
  "audio merge input is not an existing file: {path}":
    "합칠 파일이 없어요: {path}",
  "audio merge input has an unsupported extension: {path}":
    "합칠 수 없는 확장자의 파일이에요: {path}",
  "audio merge could not resolve input {path}: {error}":
    "합칠 파일의 경로를 확인하지 못했어요: {path}: {error}",
  "audio merge input is duplicated: {path}":
    "같은 파일을 두 번 선택했어요: {path}",
  "audio merge destination cannot replace a source input":
    "원본 파일을 덮어쓸 수 없어요. 다른 이름을 선택해 주세요.",
  "audio merge recorded_at must be a valid RFC 3339 timestamp: {value}":
    "녹음 시각이 RFC 3339 형식이 아니에요: {value}",
  "audio merge operation id must use 1-128 ASCII letters, digits, hyphens, or underscores":
    "합치기 작업 ID는 1~128자의 영문, 숫자, 붙임표, 밑줄만 쓸 수 있어요.",
  "audio merge could not resolve destination {path}: {error}":
    "저장 위치를 확인하지 못했어요: {path}: {error}",
  "audio merge destination requires a file name":
    "합친 파일의 이름을 입력해 주세요.",
  "audio merge could not resolve destination parent {path}: {error}":
    "저장할 폴더를 확인하지 못했어요: {path}: {error}",
  "audio merge could not create timestamp: {error}":
    "합친 시각을 기록하지 못했어요: {error}",
  "audio merge could not create temporary workspace: {error}":
    "임시 작업 폴더를 만들지 못했어요: {error}",
  "audio merge could not allocate a unique temporary workspace":
    "겹치지 않는 임시 작업 폴더를 만들지 못했어요.",
  "normalized input did not use 44.1 kHz mono 16-bit PCM":
    "변환한 파일이 44.1 kHz 모노 16비트 PCM 형식이 아니에요.",
  "audio merge could not encode the M4A destination: {error}":
    "M4A 파일로 저장하지 못했어요: {error}",
  "audio merge task failed: {error}": "오디오를 합치지 못했어요: {error}",

  // Export
  "export destination already exists: {path}":
    "내보낼 위치에 같은 파일이 있어요: {path}",
  "export destination has no parent folder":
    "내보낼 위치의 상위 폴더가 없어요.",
  "export destination folder does not exist: {path}":
    "내보낼 폴더가 없어요: {path}",
  "No transcripts to export for {day}": "내보낼 전사문이 없는 날짜예요: {day}",
  "No transcripts to export": "내보낼 전사문이 없어요.",
  "failed to write transcript export {path}: {error}":
    "내보내기 파일을 쓰지 못했어요: {path}: {error}",
  "failed to publish transcript export {path}: {error}":
    "내보내기 파일을 완성하지 못했어요: {path}: {error}",
  "failed to open export destination {path}: {error}":
    "내보낼 폴더를 열지 못했어요: {path}: {error}",
  "export destination is not a folder: {path}":
    "내보낼 위치가 폴더가 아니에요: {path}",
  "failed to prepare export destination {path}: {error}":
    "내보낼 폴더를 준비하지 못했어요: {path}: {error}",
  "export destination file name is not valid UTF-8":
    "내보낼 파일 이름이 UTF-8이 아니에요.",

  // Trash
  "invalid file path: {path}": "올바르지 않은 파일 경로예요: {path}",
  "macOS did not return the trashed file location":
    "macOS에서 휴지통으로 옮긴 파일의 위치를 알려주지 않았어요.",
  "moving recording bundles to the OS Trash is only supported on macOS":
    "녹음 파일을 휴지통으로 옮기기는 macOS에서만 지원해요.",
  "recording reference has no parent directory":
    "녹음 파일의 상위 폴더가 없어요.",
  "recording reference filename is not valid UTF-8":
    "녹음 파일 이름이 UTF-8이 아니에요.",
  "recording reference has an empty stem": "녹음 파일 이름이 비어 있어요.",
  "recording bundle member is not a file: {path}":
    "녹음에 딸린 항목이 파일이 아니에요: {path}",
  "failed to inspect recording bundle member {path}: {error}":
    "녹음에 딸린 파일을 확인하지 못했어요: {path}: {error}",
  "bundle member has no filename: {path}": "이름이 없는 파일이에요: {path}",
  "failed to stage recording bundle member {path}: {error}":
    "휴지통으로 옮길 파일을 준비하지 못했어요: {path}: {error}",
  "failed to move recording bundle to Trash: {error}":
    "녹음 파일을 휴지통으로 옮기지 못했어요: {error}",
  "failed to restore {path} from Trash: {error}":
    "휴지통에서 되돌리지 못했어요: {path}: {error}",
  "restored bundle files but failed to remove empty Trash bundle {path}: {error}":
    "파일은 되돌렸지만 휴지통의 빈 폴더를 지우지 못했어요: {path}: {error}",
  "failed to create recording Trash stage {path}: {error}":
    "휴지통용 임시 폴더를 만들지 못했어요: {path}: {error}",
  "failed to allocate a unique recording Trash stage":
    "겹치지 않는 휴지통용 임시 폴더를 만들지 못했어요.",
  "failed to restore {path}: {error}":
    "파일을 되돌리지 못했어요: {path}: {error}",
  "failed to remove empty Trash stage {path}: {error}":
    "빈 임시 폴더를 지우지 못했어요: {path}: {error}",
  "{error}; rollback incomplete: {rollback_error}":
    "{error}; 일부 파일을 되돌리지 못했어요: {rollback_error}",

  // Updates
  "Updates are only available in the main window.":
    "업데이트는 기본 창에서만 할 수 있어요.",
  "Capture input is still stopping.": "캡처 입력을 아직 멈추는 중이에요.",
  "Could not verify whether WakeNote is idle.":
    "WakeNote가 쉬고 있는지 확인하지 못했어요.",
  "The update check could not finish.": "업데이트 확인을 마치지 못했어요.",
  "Wait for the current download, export or recording save to finish before installing.":
    "지금 하는 다운로드, 내보내기 또는 녹음 저장이 끝난 뒤에 설치해 주세요.",
  "Could not check system recording.":
    "시스템 오디오 녹음 상태를 확인하지 못했어요.",
  "Could not check meeting recording.": "회의 녹음 상태를 확인하지 못했어요.",
  "Stop the meeting recording before installing.":
    "회의 녹음을 중지한 뒤에 설치해 주세요.",
  "Could not check dictation.": "받아쓰기 상태를 확인하지 못했어요.",
  "Wait for dictation to finish before installing.":
    "받아쓰기가 끝난 뒤에 설치해 주세요.",
  "Could not check meeting transcription.":
    "회의 전사 상태를 확인하지 못했어요.",
  "Wait for meeting transcription to finish before installing.":
    "회의 전사가 끝난 뒤에 설치해 주세요.",
  "Could not check report generation.": "보고서 작성 상태를 확인하지 못했어요.",
  "Wait for report generation to finish before installing.":
    "보고서 작성이 끝난 뒤에 설치해 주세요.",
  "Wait for the imported audio to finish transcribing before installing.":
    "가져온 오디오의 전사가 끝난 뒤에 설치해 주세요.",
  "Wait for transcription to finish before installing.":
    "전사가 끝난 뒤에 설치해 주세요.",
  "Wait for live transcription webhooks to finish sending.":
    "실시간 전사 웹훅 전송이 끝날 때까지 기다려 주세요.",
  "Could not pause Capture input for the update.":
    "업데이트를 위해 캡처 입력을 일시 정지하지 못했어요.",
  "Could not prepare the update.": "업데이트를 준비하지 못했어요.",
  "WakeNote is restarting to install an update.":
    "업데이트를 설치하려고 WakeNote를 다시 시작하는 중이에요.",
  "Capture input is paused while WakeNote installs an update.":
    "업데이트를 설치하는 동안 캡처 입력을 일시 정지해요.",
  "Update safety lock unavailable": "업데이트 안전 잠금을 사용할 수 없어요.",
  "An update is already in progress.": "이미 업데이트 중이에요.",
  "Wait for the current operation to finish, then try the update again.":
    "지금 하는 작업이 끝난 뒤에 업데이트를 다시 시도해 주세요.",
  "GitHub returned invalid release information.":
    "GitHub에서 올바르지 않은 릴리스 정보를 보냈어요.",
  "The release installer metadata is invalid.":
    "릴리스 설치 파일 정보가 올바르지 않아요.",
  "The release version is invalid.": "릴리스 버전이 올바르지 않아요.",
  "This release has no installer for this Mac's architecture.":
    "이 릴리스에는 이 Mac에 맞는 설치 파일이 없어요.",
  "This release has no verified SHA-256 digest. Install it manually from GitHub.":
    "이 릴리스에는 확인된 SHA-256 값이 없어요. GitHub에서 직접 설치해 주세요.",
  "The release checksum is invalid.": "릴리스 체크섬이 올바르지 않아요.",
  "Untrusted release redirect": "믿을 수 없는 주소로 이동하려 해 멈췄어요.",
  "Could not create the update client.": "업데이트 연결을 준비하지 못했어요.",
  "The release response is too large.": "릴리스 응답이 너무 커요.",
  "Could not read the release response.": "릴리스 응답을 읽지 못했어요.",
  "Could not reach GitHub. Check your connection and try again.":
    "GitHub에 연결하지 못했어요. 연결을 확인하고 다시 시도해 주세요.",
  "GitHub could not provide the release metadata. Try again later.":
    "GitHub에서 릴리스 정보를 받지 못했어요. 나중에 다시 시도해 주세요.",
  "GitHub's update check limit was reached. Try again later.":
    "GitHub의 업데이트 확인 한도에 도달했어요. 나중에 다시 시도해 주세요.",
  "GitHub could not provide the latest release. Try again later.":
    "GitHub에서 최신 릴리스를 받지 못했어요. 나중에 다시 시도해 주세요.",
  "The latest release is not a stable public release.":
    "최신 릴리스가 정식 공개 버전이 아니에요.",
  "Could not check for updates.": "업데이트를 확인하지 못했어요.",
  "Could not open the GitHub release page.":
    "GitHub 릴리스 페이지를 열지 못했어요.",
  "Automatic installation is available on macOS.":
    "자동 설치는 macOS에서 할 수 있어요.",
  "Could not locate the running app.": "실행 중인 앱의 위치를 찾지 못했어요.",
  "Run the installed WakeNote.app to install updates automatically.":
    "자동으로 업데이트하려면 설치한 WakeNote.app을 실행해 주세요.",
  "Move WakeNote to Applications and reopen it before updating.":
    "WakeNote를 응용 프로그램 폴더로 옮기고 다시 연 뒤에 업데이트해 주세요.",
  "The running app is not a WakeNote installation.":
    "실행 중인 앱이 설치한 WakeNote가 아니에요.",
  "The update download was interrupted. Try again.":
    "업데이트 다운로드가 중단됐어요. 다시 시도해 주세요.",
  "The installer size does not match the release.":
    "설치 파일 크기가 릴리스와 달라요.",
  "Could not save the update. Check available disk space.":
    "업데이트를 저장하지 못했어요. 남은 디스크 공간을 확인해 주세요.",
  "The installer checksum does not match. The update was discarded.":
    "설치 파일의 체크섬이 달라 업데이트를 버렸어요.",
  "Could not run the macOS update verifier.":
    "macOS 업데이트 검증 도구를 실행하지 못했어요.",
  "The downloaded app could not be verified. Your current app was kept.":
    "다운로드한 앱을 확인하지 못해 지금 앱을 그대로 두었어요.",
  "Could not read the app metadata.": "앱 정보를 읽지 못했어요.",
  "The installer app metadata is invalid.":
    "설치 파일의 앱 정보가 올바르지 않아요.",
  "The installer contains no WakeNote.app.":
    "설치 파일에 WakeNote.app이 없어요.",
  "The installer app identity or version does not match the release.":
    "설치 파일의 앱 식별자나 버전이 릴리스와 달라요.",
  "No public release is available.": "공개된 릴리스가 없어요.",
  "The release changed or is not newer. Check for updates again.":
    "릴리스가 바뀌었거나 더 새 버전이 아니에요. 업데이트를 다시 확인해 주세요.",
  "Could not locate the installation folder.": "설치 폴더를 찾지 못했어요.",
  "The app folder is not writable. Install the update manually from GitHub.":
    "앱 폴더에 쓸 수 없어요. GitHub에서 직접 업데이트를 설치해 주세요.",
  "Could not create an update folder.": "업데이트 폴더를 만들지 못했어요.",
  "Could not download the update.": "업데이트를 다운로드하지 못했어요.",
  "The update download failed. Try again later.":
    "업데이트 다운로드에 실패했어요. 나중에 다시 시도해 주세요.",
  "Could not save the update.": "업데이트를 저장하지 못했어요.",
  "Could not create the installer mount point.":
    "설치 파일을 열 위치를 만들지 못했어요.",
  "Could not prepare the update installer.":
    "업데이트 설치 도구를 준비하지 못했어요.",
  "Could not start the installer. Your current app was kept.":
    "설치 도구를 시작하지 못해 지금 앱을 그대로 두었어요.",

  // File dialogs and other messages of the front end
  "Export all transcript days": "모든 날짜의 전사문 내보내기",
  "Choose Audio Files": "오디오 파일 선택",
  "Choose WakeNote Save Folder": "WakeNote 저장 폴더 선택",
  "Choose Model Directory": "모델 폴더 선택",
  "Choose meeting recording": "회의 녹음 파일 선택",
  Text: "텍스트",
  "M4A Audio": "M4A 오디오",
  "A valid Activity job id is required.": "올바른 활동 작업 ID가 필요해요.",
  "Select at least one Transcript item to move to Trash.":
    "휴지통으로 옮길 전사 기록을 선택해 주세요.",
  "Select at least two transcripts with audio to merge.":
    "합치려면 오디오가 있는 전사문을 두 개 이상 선택해 주세요.",
};
