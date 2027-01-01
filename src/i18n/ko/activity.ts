/** The Activity and Webhooks pages. */
export const activity = {
  // Why a transcription needs a look
  "The model returned no text": "모델이 아무 글도 돌려주지 않았어요",
  "Play the recording, then transcribe it again with another model.":
    "녹음을 들어 본 뒤 다른 모델로 다시 전사해 주세요.",
  "No speech was found": "말소리를 찾지 못했어요",
  "Play the recording to check it.": "녹음을 재생해서 확인해 주세요.",
  "The transcript may be inaccurate": "전사문이 정확하지 않을 수 있어요",
  "Check the text, or transcribe again with another model.":
    "내용을 확인하거나 다른 모델로 다시 전사해 주세요.",
  "The transcript may contain invented text":
    "전사문에 하지 않은 말이 섞였을 수 있어요",
  "The provider is not set up or rejected the API key":
    "제공업체를 설정하지 않았거나 API 키가 거부됐어요",
  "Check the key or server in Settings, then retry.":
    "설정에서 키나 서버를 확인한 뒤 다시 시도해 주세요.",
  "The provider account reached its spending limit":
    "제공업체 계정이 사용 한도에 도달했어요",
  "Raise the limit, or transcribe again with another model.":
    "한도를 올리거나 다른 모델로 다시 전사해 주세요.",
  "The provider received too many requests":
    "제공업체에 요청이 너무 많이 몰렸어요",
  "Wait a minute, then retry.": "잠시 기다렸다가 다시 시도해 주세요.",
  "The provider could not finish the request":
    "제공업체가 요청을 끝내지 못했어요",
  "Retry, or transcribe again with another model.":
    "다시 시도하거나 다른 모델로 다시 전사해 주세요.",
  "The connection to the provider failed": "제공업체에 연결하지 못했어요",
  "Check the network, then retry.": "네트워크를 확인한 뒤 다시 시도해 주세요.",
  "The provider sent an unreadable answer":
    "제공업체가 읽을 수 없는 응답을 보냈어요",
  "The model is not ready": "모델이 준비되지 않았어요",
  "Download it in Settings, or transcribe again with another model.":
    "설정에서 모델을 다운로드하거나 다른 모델로 다시 전사해 주세요.",
  "The recording could not be read": "녹음을 읽지 못했어요",
  "Show it in Finder and check that it plays.":
    "Finder에서 파일을 찾아 재생되는지 확인해 주세요.",
  "A file could not be read or saved": "파일을 읽거나 저장하지 못했어요",
  "Check the save folder and free disk space, then retry.":
    "저장 폴더와 남은 디스크 공간을 확인한 뒤 다시 시도해 주세요.",
  "The transcription failed": "전사하지 못했어요",
  "{count} transcription job needs attention":
    "전사 작업 {count}개를 확인해 주세요",
  "{count} transcription jobs need attention":
    "전사 작업 {count}개를 확인해 주세요",
  "{count} transcription warning needs review":
    "전사 경고 {count}개를 살펴봐 주세요",
  "{count} transcription warnings need review":
    "전사 경고 {count}개를 살펴봐 주세요",

  // Kinds and states
  "Imported audio": "가져온 오디오",
  Other: "기타",
  "All statuses": "모든 상태",
  "Hide successful": "성공한 항목 숨기기",
  Running: "실행 중",
  Skipped: "건너뜀",
  "Warnings and errors": "경고 및 오류",
  Resolved: "해결됨",
  Error: "오류",
  Warning: "경고",

  // The Activity page
  "A transcription is already running": "이미 전사하는 중이에요",
  "Nothing is waiting": "대기 중인 작업이 없어요",
  "Transcription is off or has no model": "전사가 꺼져 있거나 모델이 없어요",
  "{count} waiting": "{count}개 대기 중",
  "{count} running": "{count}개 실행 중",
  "{count} needs attention": "{count}개 확인 필요",
  "{count} need attention": "{count}개 확인 필요",
  "Import audio": "오디오 가져오기",
  "More Activity actions": "활동 더 보기",
  "Process next": "다음 작업 시작",
  "Cancel the running transcription": "진행 중인 전사 취소",
  "Find missing transcripts…": "빠진 전사문 찾기…",
  "Find missing transcripts?": "빠진 전사문을 찾을까요?",
  "WakeNote scans the full save folder and queues every recording without a transcript. A large folder can add many recordings at once.":
    "WakeNote가 저장 폴더 전체를 살펴보고 전사문이 없는 녹음을 모두 대기열에 넣어요. 폴더가 크면 한 번에 많은 녹음이 추가될 수 있어요.",
  "Scan and queue": "찾아서 대기열에 넣기",
  "Mark all resolved": "모두 해결됨으로 표시",
  "{count} recording from every day": "모든 날짜의 녹음 {count}개",
  "{count} recordings from every day": "모든 날짜의 녹음 {count}개",
  "Activity audio player": "활동 오디오 플레이어",
  "Nothing has been transcribed yet": "아직 전사한 녹음이 없어요",
  "Recordings, dictation, and imported files appear here while they turn into text.":
    "녹음, 받아쓰기, 가져온 파일이 글로 바뀌는 동안 여기에 표시돼요.",
  "All activity": "모든 활동",
  "Nothing needs attention": "확인할 항목이 없어요",
  "Failed transcriptions and warnings appear here.":
    "실패한 전사와 경고가 여기에 표시돼요.",
  "These wait until transcription is on and their model is ready.":
    "전사를 켜고 모델이 준비될 때까지 대기해요.",
  "Show all {count}": "{count}개 모두 보기",
  "Show all {count} waiting": "대기 중인 {count}개 모두 보기",
  "{model}, in place of {requested}": "{model}({requested} 대신)",
  "No recordings match these filters": "필터에 맞는 녹음이 없어요",
  "No recordings match these filters on this day.":
    "이 날에는 필터에 맞는 녹음이 없어요.",
  "No finished transcriptions on this day.": "이 날에는 완료된 전사가 없어요.",
  "Clear filters": "필터 지우기",
  "Show {date}": "{date} 보기",
  "Move {file} to Trash?": "{file} 파일을 휴지통으로 옮길까요?",
  "Move this recording to Trash?": "이 녹음을 휴지통으로 옮길까요?",
  "Move {count} recordings to Trash?": "녹음 {count}개를 휴지통으로 옮길까요?",
  "The audio, transcript, and any other files saved with it move to the macOS Trash together. You can put them back until you empty it.":
    "오디오, 전사문, 함께 저장한 다른 파일이 모두 macOS 휴지통으로 옮겨져요. 휴지통을 비우기 전까지는 되돌릴 수 있어요.",
  "The audio, transcript, and any other files saved with them move to the macOS Trash together. You can put them back until you empty it.":
    "오디오, 전사문, 함께 저장한 다른 파일이 모두 macOS 휴지통으로 옮겨져요. 휴지통을 비우기 전까지는 되돌릴 수 있어요.",
  "The running transcription is canceled first, and its files move once it has stopped.":
    "진행 중인 전사를 먼저 취소하고, 멈춘 뒤에 파일을 옮겨요.",

  // Filters, selection and pages
  "Activity view": "활동 보기",
  Filters: "필터",
  "Activity filters": "활동 필터",
  Type: "유형",
  "Filter by transcription type": "전사 유형으로 거르기",
  "All types": "모든 유형",
  Status: "상태",
  "Filter by status": "상태로 거르기",
  "Filter by AI model": "AI 모델로 거르기",
  "All models": "모든 모델",
  "Activity order": "활동 정렬",
  "Remove filter: {label}": "필터 제거: {label}",
  "Clear all": "모두 지우기",
  "Select all {count}": "{count}개 모두 선택",
  "No model is ready to transcribe again": "다시 전사할 수 있는 모델이 없어요",
  "Model to transcribe again with": "다시 전사할 모델",
  "Transcribing again…": "다시 전사하는 중…",
  "Transcribe {count} again": "{count}개 다시 전사",
  "Moving…": "옮기는 중…",
  "{label} pages": "{label} 목록 페이지",
  "{start}–{end} of {total}": "전체 {total}개 중 {start}–{end}",
  "Previous {label} page": "{label} 이전 페이지",
  "Next {label} page": "{label} 다음 페이지",
  "Page {page} of {pageCount}": "{page}/{pageCount} 페이지",

  // One recording
  "Select {file}": "{file} 선택",
  Skip: "건너뛰기",
  "Skip {file}": "{file} 건너뛰기",
  "Retry {file}": "{file} 다시 시도",
  "Cancel {file}": "{file} 취소",
  "Play {file}": "{file} 재생",
  "Pause {file}": "{file} 일시 정지",
  "More actions for {file}": "{file} 더 보기",
  "Open models": "모델 열기",
  "Open Integrations for {file}": "{file}: 연동 열기",
  "Open models for {file}": "{file}: 모델 열기",
  "The audio was not kept": "오디오를 보관하지 않았어요",
  Length: "길이",
  "Finished|at": "완료 시각",
  "Stopped|at": "중단 시각",
  "Not kept, so it cannot be played or transcribed again":
    "보관하지 않아 재생하거나 다시 전사할 수 없어요",
  "Error file": "오류 파일",
  "Copy path": "경로 복사",
  "The transcript could not be loaded.": "전사문을 불러오지 못했어요.",
  "Loading the transcript…": "전사문 불러오는 중…",
  "No transcript text is saved for this recording.":
    "이 녹음에는 저장된 전사문이 없어요.",

  // Webhook results
  Queued: "대기 중",
  Sending: "전송 중",
  Retrying: "다시 시도 중",
  Delivered: "전송 완료",
  "Queue full": "대기열 가득 참",
  "Enable the webhook in Settings to retry.":
    "다시 시도하려면 설정에서 웹훅을 켜 주세요.",
  "Restore the original endpoint and payload format to retry.":
    "다시 시도하려면 원래 주소와 내용 형식으로 되돌려 주세요.",
  "This request is no longer failed.":
    "이 요청은 더 이상 실패 상태가 아니에요.",
  "This request is more than 24 hours old.":
    "보낸 지 24시간이 넘은 요청이에요.",
  "This request is no longer available.": "이 요청은 더 이상 남아 있지 않아요.",
  "The delivery queue is full. Try again shortly.":
    "전송 대기열이 가득 찼어요. 잠시 후 다시 시도해 주세요.",
  "WakeNote is shutting down.": "WakeNote를 종료하는 중이에요.",
  "Timed out": "시간 초과",
  "Network error": "네트워크 오류",
  "HTTP error": "HTTP 오류",
  "Interrupted when WakeNote closed": "WakeNote를 종료해서 중단됨",
  "Request could not be delivered.": "요청을 전송하지 못했어요.",
  "Bad request": "잘못된 요청",
  "Not authorized": "인증 실패",
  "Access denied": "접근 거부",
  "Address not found": "주소를 찾을 수 없음",
  "POST not allowed": "POST 허용 안 됨",
  "Address is gone": "없어진 주소",
  "Request too large": "요청이 너무 큼",
  "Format not accepted": "받지 않는 형식",
  "Content not accepted": "받지 않는 내용",
  "Too many requests": "요청이 너무 많음",
  "Server error": "서버 오류",
  "Bad gateway": "게이트웨이 오류",
  "Service unavailable": "서비스 이용 불가",
  "Gateway timed out": "게이트웨이 시간 초과",
  Accepted: "접수됨",
  Redirected: "리디렉션됨",
  "Request rejected": "요청 거부됨",

  // The Webhooks page
  "On · {host}": "켜짐 · {host}",
  "no valid address": "올바른 주소 없음",
  "Webhook settings": "웹훅 설정",
  "Set up webhook": "웹훅 설정하기",
  "Webhook deliveries": "웹훅 전송 기록",
  "{count} request queued for retry.":
    "요청 {count}건을 다시 시도 대기열에 넣었어요.",
  "{count} requests queued for retry.":
    "요청 {count}건을 다시 시도 대기열에 넣었어요.",
  "{count} skipped.": "{count}건은 건너뛰었어요.",
  "The requests could not be sent again": "요청을 다시 보내지 못했어요",
  "Try again in a moment.": "잠시 후 다시 시도해 주세요.",
  "Retry all {count}": "{count}건 모두 다시 시도",
  "Retry all {count} on this page": "이 페이지의 {count}건 모두 다시 시도",
  "Select all {count} that can be retried":
    "다시 시도할 수 있는 {count}건 모두 선택",
  "Retrying…": "다시 시도하는 중…",
  "Retry {count}": "{count}건 다시 시도",
  "The webhook is off, so new transcripts are not sent and failed requests cannot be retried.":
    "웹훅이 꺼져 있어 새 전사문을 보내지 않고, 실패한 요청도 다시 시도할 수 없어요.",
  "Some history could not be saved. Requests are still sent, but failed ones cannot be retried until WakeNote restarts.":
    "일부 기록을 저장하지 못했어요. 요청은 계속 보내지만, WakeNote를 다시 시작하기 전까지는 실패한 요청을 다시 시도할 수 없어요.",
  "The history could not be refreshed. Requests are still sent.":
    "기록을 새로 고치지 못했어요. 요청은 계속 보내고 있어요.",
  "The history could not be loaded": "기록을 불러오지 못했어요",
  "Requests are still sent in the background.":
    "요청은 백그라운드에서 계속 보내고 있어요.",
  "Send transcripts to another app": "다른 앱으로 전사문 보내기",
  "WakeNote can post each finished live transcript to a web address you choose. The last 24 hours of deliveries appear here.":
    "WakeNote가 완성된 실시간 전사문을 원하는 웹 주소로 보내 드려요. 최근 24시간의 전송 기록이 여기에 표시돼요.",
  "Each finished live transcript is sent and listed here.":
    "완성된 실시간 전사문은 전송한 뒤 여기에 표시돼요.",
  "Deliveries are kept for 24 hours.": "전송 기록은 24시간 동안 보관해요.",
  "No deliveries in the last 24 hours": "최근 24시간 동안 전송한 항목이 없어요",
  "No failed deliveries": "실패한 전송이 없어요",
  "Nothing is being sent right now": "지금 전송 중인 항목이 없어요",
  "Nothing was delivered in the last 24 hours":
    "최근 24시간 동안 전송에 성공한 항목이 없어요",
  "No canceled deliveries": "취소한 전송이 없어요",

  // One delivery
  "{result}, sent {time}": "{result}, 전송 시각 {time}",
  "Select {item}": "{item} 항목 선택",
  "Retry {item}": "{item} 항목 다시 시도",
  "No transcript text": "전사문 없음",
  "{count} attempts": "{count}회 시도",
  "Can't retry": "다시 시도 불가",
  Response: "응답",
  "after {duration} ms": "· {duration} ms 걸림",
  Attempts: "시도 횟수",
  "{count} manual retry": "직접 다시 시도 {count}회",
  "{count} manual retries": "직접 다시 시도 {count}회",
  Created: "만든 시각",
  Destination: "받는 곳",
  Format: "형식",
  "{count} bytes": "{count}바이트",
  "Event ID": "이벤트 ID",
  "Copy event ID": "이벤트 ID 복사",
  "This request is no longer available. History keeps the last 24 hours.":
    "이 요청은 더 이상 남아 있지 않아요. 기록은 최근 24시간만 보관해요.",
  "The request content could not be loaded.": "요청 내용을 불러오지 못했어요.",
  "Loading the request…": "요청 불러오는 중…",
  "This request did not include transcript text.":
    "이 요청에는 전사문이 없었어요.",
  "Request body": "요청 본문",
  "Copy request body": "요청 본문 복사",
};
