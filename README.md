<p align="center">
  <img src="assets/readme/icon.webp" width="104" alt="WakeNote 앱 아이콘">
</p>

<h1 align="center">WakeNote</h1>

<p align="center">
  <strong>말하면 깨어나는 노트.</strong><br>
  말을 시작하면 녹음하고, 멈추면 글로 남기는 macOS·Windows 앱입니다.
</p>

<p align="center">
  <a href="https://github.com/channprj/wakenote/releases/latest"><strong>다운로드</strong></a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="#설치">설치</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="USAGE.md">사용법</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="ARCHITECTURE.md">아키텍처</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="README.en.md">English</a>
</p>

<p align="center">
  <sub>무료 오픈소스 · macOS 15.5 이상 · Apple Silicon · Windows 11</sub>
</p>

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/hero.ko.dark.webp">
    <img src="assets/readme/hero.ko.light.webp" width="100%" alt="WakeNote Capture 화면. 말하는 동안 파형이 청록색으로 바뀌고, 방금 한 말이 바로 아래에 글로 쌓입니다.">
  </picture>
</p>

## 말할 때만 녹음합니다

소리가 기준선을 넘으면 녹음을 시작하고, 조용해지면 멈춥니다. 켜 두기만 하면 하루 동안 한 말이 짧은 녹음과 글로 쌓이고, 긴 침묵은 파일로 남지 않습니다. 이런 녹음 방식을 VOR(Voice-Operated Recording)이라고 합니다.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/gate.ko.dark.webp">
    <img src="assets/readme/gate.ko.light.webp" width="100%" alt="시간에 따른 소리 크기 그래프. 기준선 −40 dBFS를 넘은 두 구간만 앞 0.4초와 뒤 약 1.4초를 더해 저장하고, 구간마다 글이 하나씩 생깁니다. 사이의 긴 침묵은 저장하지 않습니다.">
  </picture>
</p>

- **첫마디가 잘리지 않습니다.** 소리가 커지기 0.4초 전부터 저장하고, 말이 끝난 뒤에도 약 1.4초를 더 담습니다.
- **기준선은 10초 만에 맞춥니다.** **보정**을 누르고 조용히 기다리면 주변 소음보다 높은 값을 찾아 줍니다.
- **글은 저절로 생깁니다.** 녹음이 끝난 구간부터 차례로 글로 옮깁니다(전사). 앱을 껐다 켜도 남은 전사를 이어서 합니다.

### 하루가 한 화면에 모입니다

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/transcripts.ko.dark.webp">
    <img src="assets/readme/transcripts.ko.light.webp" width="100%" alt="Transcripts 화면. 오늘 한 말이 시각과 함께 시간순으로 모여 있고, 아래쪽 재생기로 원래 목소리를 듣습니다.">
  </picture>
</p>

**전사 기록**에는 한 말이 날짜별로 쌓입니다. 언제 말했는지 몰라도 **⌘K**(Windows에서는 **Ctrl+K**)로 말한 내용을 찾고, 원래 목소리로 다시 듣고, 하루치를 한꺼번에 내보낼 수 있습니다.

## 회의는 한 파일로 남깁니다

**회의 녹음**을 누르면 내 마이크와 상대방 소리(시스템 오디오)를 함께 녹음해 `audio.m4a` 하나로 저장합니다. 한 번에 최대 5시간까지 녹음할 수 있습니다.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/meeting.ko.dark.webp">
    <img src="assets/readme/meeting.ko.light.webp" width="100%" alt="내 마이크와 시스템 오디오가 한 녹음으로 합쳐집니다. 아래 Meetings 화면에서는 재생 위치에 맞춰 전사문의 현재 구간이 표시됩니다.">
  </picture>
</p>

- **누른 곳부터 들려줍니다.** 전사문에서 듣고 싶은 구간을 누르면 거기서부터 재생하고, 재생 중인 구간은 색으로 표시합니다.
- **전사가 멈춰도 이어서 합니다.** 녹음이 끝나면 모델을 골라 전사하세요. 중간에 멈추면 **재개**를 눌러 멈춘 곳부터 이어 갑니다.
- **가지고 있던 녹음도 됩니다.** **회의 가져오기**로 `mp3`, `m4a`, `wav` 파일을 가져와 같은 방식으로 전사합니다.

> [!NOTE]
> 회의 녹음에는 마이크 권한과 화면 및 시스템 오디오 녹음 권한이 모두 필요합니다. 하나라도 없으면 녹음이 시작되지 않습니다. 화자별로 나누는 **화자 표시**는 OpenAI GPT-4o Transcribe Diarize와 Soniox Async V6에서 쓸 수 있습니다. Soniox는 같은 사람에게 회의 처음부터 끝까지 같은 글자를 붙입니다.

## 말하면 커서에 글이 들어갑니다

어느 앱에서든 **Control+Shift**를 누른 채 말하고 손을 떼면, 말한 내용이 커서 자리에 글로 들어갑니다.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/dictate.ko.dark.webp">
    <img src="assets/readme/dictate.ko.light.webp" width="100%" alt="받아쓰기 과정. Control과 Shift를 누른 채 “음, 첫 화면 디자인 링크 보내드려요. 어, 저는 두 번째가 제일 좋습니다.”라고 말하면 “음”과 “어”를 뺀 글이 메일 본문에 입력됩니다.">
  </picture>
</p>

- **군말을 덜어 냅니다.** 출력 모드를 **다듬기**로 두면 직접 연결한 AI 모델이 “음”, “어” 같은 군말을 지운 뒤 커서에 입력합니다. 원문은 **전사 기록**에 그대로 남습니다.
- **상대에 맞춰 씁니다.** 거래처에는 **비즈니스**, 친구에게는 **친구에게**, AI에는 **프롬프트**. 어느 앱에서든 **Control+Option+M**을 누르면 다음 [출력 모드](USAGE.md#output-modes)로 바뀝니다. 직접 쓴 지시문으로 모드를 새로 만들 수도 있습니다.
- **번역하거나 AI에 줄 프롬프트로 바꿉니다.** 한국어로 말하고 다른 언어로 입력합니다. 모드를 바꾸지 않고 전용 단축키로 프롬프트만 바로 쓸 수도 있습니다. 설정 방법은 [번역과 Enhanced Prompt](USAGE.md#translation-and-enhanced-prompt)에 있습니다.

받아쓰기를 쓰려면 **설정 › 받아쓰기**에서 **단축키로 받아쓰기**를 켜고 손쉬운 사용(Accessibility) 권한을 허용하세요. 단축키를 바꾸거나 한 번 눌러 시작하는 방식으로 쓰는 법은 [받아쓰기 사용법](USAGE.md#shortcut-dictation)에 있습니다.

## 하루치 말이 노트가 됩니다

**전사 기록**에서 기록을 고르고 **⋯** 메뉴에서 **요약하기**를 누르면 핵심 내용, 결정 사항, 할 일, 남은 질문을 정리한 Markdown 노트가 생깁니다. 배경과 시간 순서, 근거까지 필요하면 **상세 보고서 만들기**를 고르세요.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/notes.ko.dark.webp">
    <img src="assets/readme/notes.ko.light.webp" width="100%" alt="하루 동안 한 말 세 문장이 Reports 화면의 요약에서 각각 할 일, 결정 사항, 남은 질문으로 정리된 모습입니다.">
  </picture>
</p>

노트는 직접 실행할 때만 만듭니다. OpenRouter나 [OpenAI 호환 채팅 서버](USAGE.md#openai-compatible-chat-server)를 먼저 연결하세요. 요약과 상세 리포트에 서로 다른 모델을 쓸 수도 있습니다.

## 녹음과 글은 Mac에 남습니다

기본 설정에서는 녹음도 전사도 Mac 안에서 끝나고, 결과는 직접 고른 폴더에 파일로 저장됩니다. 기본 모델인 Tiny ASR이 앱에 들어 있어 모델을 따로 내려받지 않아도 됩니다. 클라우드 모델과 AI 기능은 직접 고르거나 켤 때만 씁니다.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/local.ko.dark.webp">
    <img src="assets/readme/local.ko.light.webp" width="100%" alt="데이터 흐름. 소리, 말할 때만 녹음, Mac에서 전사, 내 폴더에 저장까지 모두 Mac 안에서 일어납니다. 클라우드 전사는 고르고 키를 넣었을 때만, AI 다듬기·번역·리포트·웹훅은 켜거나 실행했을 때만 쓰고 음성은 보내지 않으며, 업데이트 확인은 자동이지만 녹음이나 글을 보내지 않습니다.">
  </picture>
</p>

| 전사하는 곳 | 고를 수 있는 모델 |
| --- | --- |
| **내 Mac** | **Tiny ASR(기본값, 앱에 포함)**<br>Whisper Small · Medium · Turbo · Large<br>Parakeet TDT 0.6B V3 · SenseVoice Small · Nemotron 3.5 ASR Streaming 0.6B<br>Qwen3-ASR 0.6B · 1.7B |
| **클라우드** (API 키 필요) | OpenAI GPT Transcribe · GPT Live Transcribe · GPT-4o Transcribe Diarize<br>Soniox Async V6 · Real-time V6<br>OpenRouter Qwen3 ASR Flash |
| **내 서버** | [OpenAI 호환 전사 서버](USAGE.md#openai-compatible-endpoint) |

고른 모델이 전사하지 못하면 **대체 모델**로 정한 모델이 대신합니다. 서버에 연결되지 않거나, 요금 한도에 걸리거나, 모델을 아직 내려받지 않았을 때입니다. 기본값은 Tiny ASR이고 끌 수도 있습니다. 자세한 조건은 [대체 모델](USAGE.md#fallback-model)에 있습니다.

모델마다 할 수 있는 일은 [모델 표](USAGE.md#model-capabilities)에서, 클라우드로 보내는 내용은 [네트워크 동작](USAGE.md#cloud-credentials-and-network-behavior)에서 확인할 수 있습니다.

저장 폴더는 Finder에서 바로 열어 볼 수 있습니다.

```text
~/Documents/WakeNote/
├── 20261230/
│   ├── 261230-091204.m4a             말한 구간의 녹음
│   ├── 261230-091204.txt             전사문
│   └── 261230-091204.json            시각, 모델, 처리 상태
├── meetings/20261230-140000-…/
│   ├── audio.m4a                     내 목소리와 상대방 소리
│   ├── meeting.json                  구간별 전사 상태
│   └── transcript.txt
└── reports/
    └── 20261230-183000-summary.md    AI 노트
```

## 이런 것도 할 수 있습니다

| 기능 | 하는 일 |
| --- | --- |
| [마이크 두 개](USAGE.md#keep-two-microphone-identities-separate) | 따로 저장하거나, 하나로 합치거나, 더 깨끗한 쪽만 녹음합니다. |
| 시스템 오디오 | **설정 › 오디오**에서 **시스템 오디오 캡처**를 켜면 Meet, Zoom, YouTube 소리도 자동으로 녹음하고 전사합니다. |
| [자막](USAGE.md#subtitle-presentation) | 지금 하는 말을 화면 위에 자막으로 띄웁니다. 번역한 자막도 볼 수 있습니다. |
| [실시간 입력](USAGE.md#realtime-auto-type) | 단축키를 누르지 않아도 전사문을 커서에 이어서 입력합니다. |
| [사전](USAGE.md#shared-dictionary) | 이름이나 전문 용어를 자주 틀리는 표기와 함께 등록해 두면, 전사할 때 올바른 표기로 바꿉니다. |
| [웹훅](USAGE.md#live-transcription-webhook) | 새 전사문을 정해 둔 주소로 보냅니다. |
| [Command+K](USAGE.md#workspace) | 페이지와 설정을 바로 열고 회의 녹음, 노트 작성을 시작합니다. Windows에서는 **Ctrl+K**입니다. |
| [휴지통](USAGE.md#history-navigation-and-trash) | 녹음과 글, 메타데이터를 묶어서 macOS 휴지통 또는 Windows 휴지통으로 옮깁니다. |

## 설치

1. [최신 릴리스](https://github.com/channprj/wakenote/releases/latest)에서 `WakeNote_<version>_aarch64.dmg`를 내려받으세요.
2. DMG를 열고 **WakeNote**를 **Applications**로 드래그하세요.
3. 처음 설치했다면 앱을 열기 전에 터미널에서 아래 명령을 한 번 실행하세요.

```bash
xattr -dr com.apple.quarantine /Applications/WakeNote.app
```

macOS는 웹 브라우저로 내려받은 앱에 표시를 남기고, Apple 공증을 받지 않은 앱이면 첫 실행을 막습니다. WakeNote는 ad-hoc 서명만 되어 있고 공증을 받지 않아서, 위 명령으로 이 표시를 지워야 열립니다. 앱 안에서 업데이트할 때는 다시 실행하지 않아도 됩니다. 내려받은 파일을 체크섬으로 확인하려면 [릴리스 설치 절차](USAGE.md#install-a-published-release)를 참고하세요.

Windows 11에서는 소스에서 빌드한 NSIS 또는 MSI 설치 파일을 사용합니다. 빌드 방법은 [사용법의 Windows 절](USAGE.md#windows)에 있습니다.

## 빠른 시작

처음 실행하면 주요 기능을 직접 눌러 보며 익히는 안내가 열립니다. 한국어와 영어 중에서 고를 수 있고, 건너뛰었다면 **설정 › 일반**의 **둘러보기 열기**로 다시 볼 수 있습니다.

앱 언어는 Mac의 언어를 따릅니다. 한국어나 영어로 직접 정하려면 **설정 › 일반** 맨 위의 **앱 언어**에서 고르세요. 재시작하지 않아도 바로 바뀝니다.

1. **마이크** — 안내의 마지막 단계나 **설정 › 오디오**에서 마이크 접근을 허용하고 쓸 마이크를 고르세요.
2. **저장 폴더** — **설정 › 저장 공간**에서 **이 폴더 사용**을 누르거나 <strong>변경…</strong>로 다른 폴더를 고르세요. 기본 폴더는 `~/Documents/WakeNote`입니다.
3. **모델** — 기본 모델인 Tiny ASR로 바로 전사할 수 있습니다. 다른 모델을 쓰려면 **설정 › 전사**에서 내려받거나 고르세요. 전사 언어의 기본값은 한국어입니다.
4. **녹음** — **캡처**로 돌아가 말해 보세요. 입력이 꺼져 있다면 **입력 시작**을 누르세요. 회색 파형이 청록색으로 바뀌면 녹음 중입니다.
5. **확인** — 결과는 **전사 기록**에, 처리 중이거나 실패한 작업은 **활동**에 있습니다.

## 개발

Tauri 2와 Rust로 녹음, 저장, 전사를 처리하고 화면은 React 19와 TypeScript로 만들었습니다.

<details>
<summary><strong>소스에서 빌드</strong></summary>

<br>

macOS에서는 Node.js 20.19 이상 또는 22.12 이상, `pnpm` 10, stable Rust, Xcode Command Line Tools, CMake가 필요합니다. CMake는 `brew install cmake`로 설치할 수 있습니다. Windows 11에서는 같은 Node.js와 `pnpm`, MSVC Rust, Visual Studio Build Tools의 C++ 워크로드, LLVM, CMake, WebView2가 필요합니다.

```bash
pnpm install
pnpm tauri dev
```

처음 빌드할 때는 앱에 넣을 Tiny ASR 모델 파일(약 282 MB)을 내려받아 `~/.cache/wakenote/tinyasr`에 보관합니다.

macOS 권한, 모델별 추가 준비, 앱 설치와 DMG 만들기는 [사용법](USAGE.md#installation)에 있습니다.

</details>

<details>
<summary><strong>릴리스 게시</strong></summary>

<br>

이 저장소는 GitHub Actions를 쓰지 않고 Mac에서 직접 릴리스를 게시합니다. 버전을 커밋하고 브랜치와 annotated 태그를 푸시한 뒤 실행하세요.

```bash
pnpm release:publish --dry-run
pnpm release:publish
```

`--dry-run`은 빌드가 필요한지만 알려 주고 아무것도 게시하지 않습니다. 게시 명령은 현재 소스와 맞는 빌드가 있으면 그대로 쓰고, 없으면 먼저 빌드합니다. 산출물만 만들려면 `pnpm release:build`를 쓰세요. 결과는 `release/v<version>/<architecture>/`에 저장되며 현재 Mac의 아키텍처용입니다. 자세한 절차는 [릴리스 절차](USAGE.md#local-build-and-manual-github-release)를 참고하세요.

</details>

## 문서

- [사용법](USAGE.md) — 설치, 설정, 모델, 예제, 문제 해결
- [아키텍처](ARCHITECTURE.md) — 구성 요소, 데이터 흐름, 저장 구조, 설계 결정

이 문서의 앱 화면은 합성 음성으로 만든 예시 대화를 실제 앱으로 녹음해 찍었습니다. 화면 속 앱 언어는 영어입니다.

## 라이선스

[MIT 라이선스](LICENSE)로 배포합니다. 포함된 외부 구성 요소에는 각각의 라이선스가 적용됩니다. [Tiny ASR](https://github.com/dkaraush/tinyasr)과 그 [모델](https://huggingface.co/TelegramMessenger/TinyASR)은 [Apache-2.0](src-tauri/resources/tinyasr/LICENSE-tinyasr.txt), 함께 쓰는 Silero VAD와 언어 감지 모델의 바탕이 된 OpenAI Whisper는 MIT 라이선스입니다([Silero VAD](src-tauri/resources/tinyasr/LICENSE-silero-vad.txt), [Whisper](src-tauri/resources/tinyasr/LICENSE-whisper.txt)).
