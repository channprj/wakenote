/** The Transcription page and everything about models. */
export const models = {
  // How good a model is
  "Very fast": "매우 빠름",
  Fast: "빠름",
  Medium: "보통",
  Slow: "느림",
  "Very high": "매우 높음",
  High: "높음",
  Good: "좋음",
  Fair: "보통",
  Speed: "속도",
  Accuracy: "정확도",
  Size: "크기",
  "({score} of 10)": "(10점 만점에 {score}점)",
  "Many languages": "여러 언어",
  "{language} and more": "{language} 등",
  "{languages}, and more": "{languages} 등",
  "Always streams": "항상 스트리밍",
  "Speaker separation": "화자 구분",

  // Downloading
  Downloading: "다운로드 중",
  "Checking files": "파일 확인 중",
  Unpacking: "압축 푸는 중",
  "Not enough disk space. This model needs {needed}, and {free} is free. Free up space, then retry.":
    "디스크 공간이 부족해요. 이 모델에는 {needed} 공간이 필요한데 남은 공간은 {free}예요. 공간을 비운 뒤 다시 시도해 주세요.",
  "The disk is full. Free up space, then retry.":
    "디스크가 가득 찼어요. 공간을 비운 뒤 다시 시도해 주세요.",
  "The downloaded file is damaged. Retry to download it again.":
    "다운로드한 파일이 손상됐어요. 다시 시도해서 새로 받아 주세요.",
  "The download failed. Check the network, then retry.":
    "다운로드하지 못했어요. 네트워크를 확인한 뒤 다시 시도해 주세요.",
  "The files could not be saved. Check the model folder under Advanced, then retry.":
    "파일을 저장하지 못했어요. '고급'의 모델 폴더를 확인한 뒤 다시 시도해 주세요.",
  "Setup failed. Retry, or choose another model.":
    "설치하지 못했어요. 다시 시도하거나 다른 모델을 골라 주세요.",
  "The download failed. Retry, or choose another model.":
    "다운로드하지 못했어요. 다시 시도하거나 다른 모델을 골라 주세요.",
  "Download canceled.": "다운로드를 취소했어요.",
  "{name} could not be prepared.": "'{name}' 모델을 준비하지 못했어요.",

  // Where a model runs, and what it needs
  "{model} at {host}": "{host}의 {model}",
  "an OpenRouter API key": "OpenRouter API 키",
  "an OpenAI API key": "OpenAI API 키",
  "a Soniox API key": "Soniox API 키",
  "a speech server": "음성 서버",

  // The list of models
  "Audio stays on this Mac, and there is nothing to pay.":
    "오디오가 이 Mac을 벗어나지 않고 비용도 들지 않아요.",
  "Audio is sent to the provider or server you choose. Providers bill you by use.":
    "고른 제공업체나 서버로 오디오를 보내요. 제공업체는 사용한 만큼 요금을 받아요.",
  "Its files are missing from the app. Install WakeNote again.":
    "앱에 이 모델의 파일이 없어요. WakeNote를 다시 설치해 주세요.",
  "Model in use": "사용 중인 모델",
  "Choose a model": "모델 고르기",
  "Where models run": "모델이 실행되는 곳",
  "Models on this Mac": "이 Mac의 모델",
  "Cloud models": "클라우드 모델",
  "Delete {name}?": "'{name}' 모델을 삭제할까요?",
  "This frees {size} on this Mac. You can download it again.":
    "이 Mac에서 {size} 공간이 비워져요. 나중에 다시 다운로드할 수 있어요.",
  "Delete model": "모델 삭제",
  "{name} is not available.": "'{name}' 모델을 쓸 수 없어요.",
  "No model is chosen.": "고른 모델이 없어요.",
  "Until you choose one below, {fallback} transcribes.":
    "아래에서 모델을 고를 때까지 '{fallback}' 모델이 전사해요.",
  "Choose one below to transcribe.": "전사하려면 아래에서 모델을 골라 주세요.",
  "Sends audio to your speech server: {server}.":
    "음성 서버로 오디오를 보내요: {server}.",
  "Sends audio to your speech server.": "음성 서버로 오디오를 보내요.",
  "Sends audio to {provider}. {languages}.":
    "{provider}에 오디오를 보내요. {languages} 지원.",
  "Runs on this Mac, so audio stays here. {languages}.":
    "이 Mac에서 실행해서 오디오가 밖으로 나가지 않아요. {languages} 지원.",
  "Until you set up {needs}, {fallback} transcribes.":
    "{needs} 설정을 마칠 때까지 '{fallback}' 모델이 전사해요.",
  "Transcription needs {needs} to run.": "전사하려면 {needs} 설정이 필요해요.",
  "{progress}. Transcription waits until it is ready.":
    "{progress}. 준비가 끝날 때까지 전사는 기다려요.",
  "{problem} Until this model is ready, {fallback} transcribes.":
    "{problem} 이 모델이 준비될 때까지 '{fallback}' 모델이 전사해요.",
  "Until this model is downloaded, {fallback} transcribes.":
    "이 모델을 다운로드할 때까지 '{fallback}' 모델이 전사해요.",
  "This model is not downloaded, so transcription cannot run.":
    "이 모델을 아직 다운로드하지 않아서 전사할 수 없어요.",
  "A server you run or choose": "직접 운영하거나 고른 서버",
  Included: "기본 포함",
  "with WakeNote": "(WakeNote와 함께 설치)",
  "In use": "사용 중",
  "{name} download": "{name} 다운로드",
  "Has no download. Put its file in the model folder, then choose Check files.":
    "다운로드를 제공하지 않는 모델이에요. 파일을 모델 폴더에 넣은 다음 '파일 확인'을 눌러 주세요.",
  Use: "사용",
  "Set up key": "키 설정",
  "Set up": "설정하기",
  "Use {name}": "{name} 사용",
  "Download {name}": "{name} 다운로드",
  "Retry {name}": "{name} 다시 시도",
  "Cancel download of {name}": "{name} 다운로드 취소",
  "Set up key {name}": "{name} 키 설정",
  "Set up {name}": "{name} 설정하기",
  "{name} settings": "{name} 설정",
  "Check files": "파일 확인",
  "Delete…": "삭제…",
  "{features} use this model, so it cannot be deleted.":
    "{features}에서 이 모델을 쓰고 있어서 삭제할 수 없어요.",
  "{features} uses this model, so it cannot be deleted.":
    "{features}에서 이 모델을 쓰고 있어서 삭제할 수 없어요.",
  "More for {name}": "{name} 더 보기",

  // Streaming and the fallback model
  "{name} always streams.": "'{name}' 모델은 항상 스트리밍으로 전사해요.",
  "Shows text while the provider is still working.":
    "제공업체가 처리하는 동안에도 글을 보여 줘요.",
  "{name} does not support streaming.":
    "'{name}' 모델은 스트리밍을 지원하지 않아요.",
  "The model in use does not support streaming.":
    "사용 중인 모델은 스트리밍을 지원하지 않아요.",
  "Fallback model": "대체 모델",
  "Transcribes instead when the chosen model can't, for example when its server is unreachable or a budget runs out.":
    "서버에 연결할 수 없거나 예산이 바닥나는 등 고른 모델이 전사하지 못할 때 대신 전사해요.",
  "Transcribes instead when the chosen model can't, for example when its server is unreachable or a budget runs out. Not for meetings with speaker labels, because {name} cannot tell speakers apart.":
    "서버에 연결할 수 없거나 예산이 바닥나는 등 고른 모델이 전사하지 못할 때 대신 전사해요. '{name}' 모델은 화자를 구분하지 못해서 화자를 표시하는 회의에는 쓰지 않아요.",
  "None, show the error": "없음, 오류 표시",
  "{name} (unavailable)": "{name} (사용할 수 없음)",
  dictation: "받아쓰기",
  meetings: "회의",
  "Audio for {primaryName} stays on this Mac, so {name} does not take over for it.":
    "'{primaryName}' 모델의 오디오는 이 Mac에만 남아서 '{name}' 모델이 대신 전사하지 않아요.",
  "{name} and {primaryName} use the same account, so {name} does not take over for {feature}.":
    "'{name}' 모델과 '{primaryName}' 모델이 같은 계정을 써서 {feature}에서는 대신 전사하지 않아요.",
  "{name} and {primaryName} use the same account, so {name} does not take over for it.":
    "'{name}' 모델과 '{primaryName}' 모델이 같은 계정을 써서 대신 전사하지 않아요.",
  "{name} cannot tell speakers apart, so it does not take over for meetings with speaker labels.":
    "'{name}' 모델은 화자를 구분하지 못해서 화자를 표시하는 회의에서는 대신 전사하지 않아요.",
  "{name} needs {needs} to take over for {feature}.":
    "{feature}에서 '{name}' 모델이 대신 전사하려면 {needs} 설정이 필요해요.",
  "{name} needs {needs} to take over.":
    "'{name}' 모델이 대신 전사하려면 {needs} 설정이 필요해요.",
  "{name} takes over for {feature} once it is downloaded.":
    "'{name}' 모델을 다운로드하면 {feature}에서 대신 전사해요.",
  "{name} takes over once it is downloaded.":
    "'{name}' 모델을 다운로드하면 대신 전사해요.",
  "{name} is missing from the app, so nothing takes over for {feature}.":
    "앱에 '{name}' 모델이 없어서 {feature}에서 대신 전사할 모델이 없어요.",
  "{name} is missing from the app, so nothing takes over.":
    "앱에 '{name}' 모델이 없어서 대신 전사할 모델이 없어요.",
  "Install WakeNote again or choose another model.":
    "WakeNote를 다시 설치하거나 다른 모델을 골라 주세요.",
  "Download it or choose another model.":
    "이 모델을 다운로드하거나 다른 모델을 골라 주세요.",
  "Choose another model.": "다른 모델을 골라 주세요.",
  "{name} is not available, so nothing takes over for {feature}.":
    "'{name}' 모델을 쓸 수 없어서 {feature}에서 대신 전사할 모델이 없어요.",
  "{name} is not available, so nothing takes over.":
    "'{name}' 모델을 쓸 수 없어서 대신 전사할 모델이 없어요.",

  // The rest of the Transcription page
  "Transcription language": "전사 언어",
  "Auto-detect finds the language of each recording.":
    "자동 감지는 녹음마다 언어를 알아내요.",
  "Used when Soniox or Tiny ASR detects the language of a recording, a meeting, or dictation.":
    "Soniox나 Tiny ASR이 녹음, 회의, 받아쓰기의 언어를 감지할 때 써요.",
  Translation: "번역",
  "Translate transcripts": "전사문 번역",
  "Transcripts translation language": "전사문 번역 언어",
  "Editing and filtering": "편집과 필터",
  "Transcript mode": "전사문 모드",
  "AI edits final recordings and imported files in this mode. Modes are described and edited in Dictation. If editing fails, the original text is kept.":
    "완성된 녹음과 가져온 파일의 전사문을 AI가 이 모드로 다듬어요. 모드 설명과 수정은 받아쓰기 설정에 있어요. 다듬지 못하면 원래 글을 그대로 둬요.",
  "Keep as transcribed": "전사한 그대로",
  "{name} mode": "{name} 모드",
  "Hide low-confidence transcripts": "신뢰도 낮은 전사문 숨기기",
  "Leaves out text the model was unsure about, such as phrases it hears in background noise.":
    "주변 소음에서 들은 말처럼, 모델이 확신하지 못한 글은 빼요.",
  Advanced: "고급",
  "Model folder": "모델 폴더",
  "Where downloaded models are kept.": "다운로드한 모델을 두는 곳이에요.",
  "Choose…": "선택…",
  "Meeting model": "회의 모델",
  "The model offered first for a meeting.":
    "회의를 전사할 때 먼저 제안하는 모델이에요.",
  "The model offered first for a meeting. Uses {followed} while {selected} cannot transcribe meetings.":
    "회의를 전사할 때 먼저 제안하는 모델이에요. '{selected}' 모델로는 회의를 전사할 수 없어서 '{followed}' 모델을 써요.",

  // Cloud usage on that page
  "View usage": "사용량 보기",
  "This week": "이번 주",
  "This month": "이번 달",
  "Loading…": "불러오는 중…",
  "Not loaded": "불러오지 못함",
  "No requests": "요청 없음",
  "{count} request": "요청 {count}건",
  "{count} requests": "요청 {count}건",
  "{count} without a price": "가격 없는 요청 {count}건",
};
