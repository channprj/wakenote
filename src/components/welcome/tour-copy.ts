export type TourLanguage = "en" | "ko";

/** Names of menus, buttons and settings stay in English, as the app shows them. */
const en = {
  name: "Welcome to WakeNote",
  skip: "Skip",
  back: "Back",
  next: "Continue",
  step: (number: number, total: number) => `Step ${number} of ${total}`,
  skipped: "The tour is in Settings › General whenever you want it.",
  language: {
    title: "Choose your language",
    body: "This tour uses it.\nThe menus of WakeNote are in English.",
  },
  capture: {
    title: "Speak, and WakeNote wakes up",
    body: "It records while you talk and skips the silence.\nEach pause turns what you said into a line of text.",
    hold: "Hold to speak",
    release: "Let go to pause",
    listening: "Listening",
    recording: "Recording",
    threshold: "Threshold",
    empty: "Hold the button. Your words appear here.",
    demo: "Only a demo. Nothing is recorded here.",
    lines: [
      "Let's ship the new version on Thursday.",
      "I will send the contract again this afternoon.",
      "The search feels much faster now.",
    ],
  },
  dictation: {
    title: "Type with your voice in any app",
    body: (keys: string) =>
      `Hold ${keys}, talk, and let go.\nWhat you said appears at your cursor.`,
    hold: "Hold the keys, here or on your keyboard.",
    holdHere: "Hold the keys here.",
    listening: "Listening",
    question: "Could you send me the notes from today?",
    field: "Message",
    replies: [
      "Sure, you will have them by four.",
      "The summary is on the first page.",
    ],
    turnOn: "Turn on this shortcut",
    ready: "It is on. Click the message field and try it for real.",
    blocked:
      "It is on. Allow Microphone and Accessibility in the last step to use it.",
  },
  meetings: {
    title: "Both sides of a meeting in one place",
    body: "WakeNote records your microphone and the call together and writes them down.\nClick a line to hear it from there.",
    meeting: "Weekly sync",
    microphone: "My microphone",
    call: "Call audio",
    transcript: "Transcript",
    summary: "Summary",
    lines: [
      "Good morning. Let's start with the release.",
      "The build is ready. Only the notes are missing.",
      "I can write them today and share them by noon.",
      "Then we publish on Thursday, after the last test.",
    ],
    decisions: "Decisions",
    decision: "Publish on Thursday, after the last test.",
    tasks: "To do",
    task: "Write the release notes and share them by noon.",
    provider:
      "Summaries use the AI provider you connect in Settings › Integrations.",
  },
  find: {
    title: "Find anything you said",
    body: "Press ⌘K and type a few words.\nWakeNote looks through every day and every meeting.",
    field: "Search the sample",
    placeholder: "Type a word, or pick one below",
    words: ["budget", "Thursday", "contract"],
    none: "The sample has no such words. Try one of those above.",
    meeting: "Meeting",
    results: [
      { when: "Today 10:04", text: "Let's ship the new version on Thursday." },
      {
        when: "Yesterday 16:20",
        text: "I will send the contract again this afternoon.",
      },
      {
        when: "Monday",
        meeting: true,
        text: "The budget for next year stays the same.",
      },
      {
        when: "December 18",
        text: "Ask about the travel budget before Thursday.",
      },
      {
        when: "December 11",
        meeting: true,
        text: "The contract runs until the end of March.",
      },
    ],
  },
  look: {
    title: "Make it easy on your eyes",
    body: "It changes right away.\nYou can pick again any time in Settings › General.",
    theme: "Theme",
    light: "Light",
    dark: "Dark",
    system: "System",
    density: "Density",
    comfortable: "Comfortable",
    compact: "Compact",
  },
  ready: {
    title: "Allow what you want to use",
    body: "macOS asks before an app may listen or type.\nEverything here can wait until you need it.",
    microphone: "Microphone",
    microphoneUse: "To hear what you say",
    accessibility: "Accessibility",
    accessibilityUse: "To type what you dictate",
    screen_recording: "Screen & System Audio Recording",
    screen_recordingUse: "To record the other side of a call",
    allow: "Allow",
    allowed: "Allowed",
    again: "Settings › General shows this tour again.",
    start: "Start input",
    later: "Look around first",
    done: "Done",
  },
};

export type TourCopy = typeof en;

const ko: TourCopy = {
  name: "WakeNote 둘러보기",
  skip: "건너뛰기",
  back: "이전",
  next: "계속",
  step: (number, total) => `${total}단계 중 ${number}단계`,
  skipped: "Settings › General에서 언제든 다시 볼 수 있어요.",
  language: {
    title: "언어를 골라 주세요",
    body: "이 안내를 고른 언어로 보여 드려요.\nWakeNote의 메뉴는 영어예요.",
  },
  capture: {
    title: "말하면 깨어나요",
    body: "말하는 동안만 녹음하고 조용한 시간은 건너뛰어요.\n잠깐 멈출 때마다 방금 한 말이 글 한 줄이 돼요.",
    hold: "누르고 말하기",
    release: "손을 떼면 멈춰요",
    listening: "듣는 중",
    recording: "녹음 중",
    threshold: "기준선",
    empty: "버튼을 길게 눌러 보세요. 한 말이 여기에 쌓여요.",
    demo: "연습이에요. 실제로 녹음하지 않아요.",
    lines: [
      "새 버전은 목요일에 공개하죠.",
      "계약서는 오후에 다시 보내 드릴게요.",
      "검색이 훨씬 빨라졌네요.",
    ],
  },
  dictation: {
    title: "어느 앱에서든 말로 입력해요",
    body: (keys) =>
      `${keys} 키를 누른 채 말하고 손을 떼세요.\n커서가 있는 자리에 글이 들어가요.`,
    hold: "화면이나 키보드에서 키를 길게 눌러 보세요.",
    holdHere: "화면의 키를 길게 눌러 보세요.",
    listening: "듣는 중",
    question: "오늘 회의 내용 보내 주실 수 있어요?",
    field: "메시지",
    replies: ["네, 네 시까지 보내 드릴게요.", "요약은 첫 장에 넣어 뒀어요."],
    turnOn: "이 단축키 켜기",
    ready: "켰어요. 메시지 칸을 누르고 직접 말해 보세요.",
    blocked:
      "켰어요. 마지막 단계에서 마이크와 손쉬운 사용을 허용하면 쓸 수 있어요.",
  },
  meetings: {
    title: "회의는 양쪽 소리를 함께 담아요",
    body: "내 마이크와 상대방 소리를 함께 녹음해 글로 옮겨요.\n문장을 누르면 그 부분부터 다시 들을 수 있어요.",
    meeting: "주간 회의",
    microphone: "내 마이크",
    call: "상대방 소리",
    transcript: "전사문",
    summary: "요약",
    lines: [
      "안녕하세요. 배포 이야기부터 할까요?",
      "빌드는 끝났어요. 이제 안내문만 남았습니다.",
      "제가 오늘 써서 정오까지 공유할게요.",
      "그럼 마지막 테스트를 하고 목요일에 공개하죠.",
    ],
    decisions: "결정한 일",
    decision: "마지막 테스트를 마치고 목요일에 공개한다.",
    tasks: "할 일",
    task: "배포 안내문을 써서 정오까지 공유한다.",
    provider: "요약은 Settings › Integrations에서 연결한 AI가 만들어요.",
  },
  find: {
    title: "했던 말은 ⌘K로 찾아요",
    body: "기억나는 단어 몇 개만 입력하세요.\n모든 날짜와 회의에서 찾아 드려요.",
    field: "예시에서 찾기",
    placeholder: "단어를 입력하거나 아래에서 골라 보세요",
    words: ["예산", "목요일", "계약서"],
    none: "예시에는 없는 말이에요. 위의 단어를 눌러 보세요.",
    meeting: "회의",
    results: [
      { when: "오늘 10:04", text: "새 버전은 목요일에 공개하죠." },
      { when: "어제 16:20", text: "계약서는 오후에 다시 보내 드릴게요." },
      {
        when: "월요일",
        meeting: true,
        text: "내년 예산은 올해와 같게 가기로 했습니다.",
      },
      { when: "12월 18일", text: "목요일 전에 출장 예산부터 물어보기." },
      {
        when: "12월 11일",
        meeting: true,
        text: "계약서 기간은 3월 말까지입니다.",
      },
    ],
  },
  look: {
    title: "보기 편하게 골라 보세요",
    body: "고르면 바로 바뀌어요.\n나중에 Settings › General에서 다시 고를 수 있어요.",
    theme: "테마",
    light: "라이트",
    dark: "다크",
    system: "시스템",
    density: "밀도",
    comfortable: "여유롭게",
    compact: "촘촘하게",
  },
  ready: {
    title: "쓸 기능만 허용해 주세요",
    body: "macOS는 앱이 듣거나 입력하기 전에 허락을 받아요.\n지금 하지 않고 필요할 때 허용해도 돼요.",
    microphone: "마이크",
    microphoneUse: "말을 들을 때 필요해요",
    accessibility: "손쉬운 사용",
    accessibilityUse: "말한 글을 대신 입력할 때 필요해요",
    screen_recording: "화면 및 시스템 오디오 녹음",
    screen_recordingUse: "회의 상대방 소리를 녹음할 때 필요해요",
    allow: "허용",
    allowed: "허용됨",
    again: "이 안내는 Settings › General에서 다시 볼 수 있어요.",
    start: "입력 시작",
    later: "먼저 둘러보기",
    done: "완료",
  },
};

export const TOUR_COPY: Record<TourLanguage, TourCopy> = { en, ko };

const STORAGE_KEY = "wakenote.tour-language";

/** The language chosen last, or else the one of the Mac. */
export function initialTourLanguage(): TourLanguage {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
  } catch {
    // Without storage the Mac's language is a good start.
  }
  if (stored === "en" || stored === "ko") return stored;
  return navigator.language.toLowerCase().startsWith("ko") ? "ko" : "en";
}

export function rememberTourLanguage(language: TourLanguage) {
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // The choice still holds while the tour is open.
  }
}
