# WakeNote

[English README](README.en.md)

![WakeNote — macOS를 위한 로컬 우선 음성 기록·전사 앱](assets/readme/featured.ko.jpg)

**macOS를 위한 로컬 우선 음성 캡처 및 전사 앱입니다.**

WakeNote는 마이크 한두 개, 지원되는 시스템 오디오 소스, 가져온 녹음 파일, 누르고 말하거나 토글 단축키로 시작·종료하는 받아쓰기를 다루는 메뉴 막대 녹음 앱입니다. 음성을 오래 보존할 수 있는 오디오·메타데이터·전사·보고서 파일로 만들며, 온디바이스 ASR과 명시적으로 설정한 클라우드 provider 중에서 선택할 수 있습니다.

데스크톱 앱은 캡처·영속성·전사를 위해 Tauri 2와 Rust를 사용하고, Capture·Transcripts·Meetings·Reports·Activity·Webhooks·Settings 작업 공간은 React 19와 TypeScript로 구성합니다.

## 핵심 기능

WakeNote는 음성을 세 가지 방식으로 기록합니다. 켜 두면 소리가 임계값을 넘을 때만 녹음해 노트로 남기는 **VOR AI 노트**, 단축키를 누르고 말하면 커서 위치에 글이 입력되는 **받아쓰기**, 긴 회의를 통째로 녹음하고 전사하는 **회의**입니다. 아래 앱 화면은 `pnpm dev` 브라우저 미리보기에서 샘플 데이터로 찍었습니다.

### VOR AI 노트

![VOR AI 노트: 임계값을 넘는 소리만 녹음하고 전사한 뒤 AI 요약으로 정리하는 흐름](assets/readme/vor-note-taking.ko.jpg)

VOR(Voice-Operated Recording)은 소리가 임계값을 넘을 때만 녹음하는 방식입니다. WakeNote를 켜 두면 소리가 난 구간은 짧은 녹음 파일로 저장되고, 긴 무음 구간은 파일로 남지 않습니다.

- **무음은 건너뛰고 녹음** — dBFS 임계값과 attack·release 시간으로 소리가 임계값을 넘는 구간만 녹음하고, pre-roll·lead-in·post-roll로 첫 단어와 마지막 단어가 잘리지 않게 합니다. **Calibrate**로 주변 소음보다 높은 임계값을 찾을 수 있습니다.
- **자동 전사** — 녹음이 끝난 구간은 바로 전사 대기열에 들어갑니다. 앱에 들어 있는 Tiny ASR이 Mac 안에서 처리합니다. Whisper, sherpa-onnx, Qwen3-ASR 모델을 내려받아 쓰거나, API key나 엔드포인트를 저장한 클라우드 provider를 고를 수도 있습니다.
- **날짜별 기록** — 결과는 **Transcripts**에 날짜별로 쌓이며, 여기서 그날의 기록을 검색하거나, 속도를 바꾸고 건너뛰며 오디오를 듣거나, 하루치를 한꺼번에 내보낼 수 있습니다.
- **AI 노트** — **Transcripts**에서 기록을 골라 **Summarize**나 **Create detailed report**를 누르거나 **Reports › New report**에서 만들면, 핵심 내용, 결정 사항, 할 일, 남은 질문을 정리한 Markdown 노트가 생깁니다. 요약과 상세 리포트는 직접 실행할 때만 생성되며, 각각 다른 제공자를 선택할 수 있습니다.
- **메뉴 막대 레벨** — **Settings › General**에서 **Show input level in menu bar**를 켜면 메뉴 막대 아이콘 옆에 현재 입력 레벨이 dB로 표시됩니다. 기본적으로 꺼져 있습니다.

<p align="center">
  <img src="assets/readme/screen-transcripts.ko.png" alt="Transcripts 화면: 날짜별로 쌓인 전사 기록" width="49%">
  <img src="assets/readme/screen-reports.ko.png" alt="Reports 화면: 전사 기록으로 만든 AI 요약" width="49%">
</p>

### 받아쓰기

![받아쓰기: Control+Shift를 누른 채로 말하고 손을 떼면 커서 위치에 글이 입력되는 흐름](assets/readme/dictation.ko.jpg)

어느 앱에서든 단축키를 누르고 말하면, 전사한 글이 지금 커서가 있는 곳에 바로 입력됩니다.

- **Hold to dictate** — 기본 **Hold-to-dictate hotkey**인 **Control+Shift**를 누르고 있는 동안 녹음하고, 손을 떼면 전사해 입력합니다. 이전에 저장해 둔 단축키가 있으면 그 단축키를 그대로 씁니다.
- **토글 단축키와 취소** — 한 번 눌러 시작하고 다시 눌러 끝내는 **Toggle dictation hotkey**도 따로 정할 수 있습니다. 취소하려면 WakeNote 창에서 **Escape**를 누르거나, 전사 중에 받아쓰기 단축키를 다시 누르거나, 메뉴 막대의 **Cancel Current Operation**을 고르세요.
- **더 깨끗한 마이크 선택** — Primary와 Secondary 마이크 중 신호가 더 깨끗한 쪽을 자동으로 씁니다. 받아쓰기 중에도 VOR 녹음은 이어지지만, 겹친 구간은 한 번만 전사합니다.
- **최근 기록** — **Recent dictations**에서 최근 5개 결과를 다시 읽고 복사할 수 있습니다. 나머지는 **View all**로 열고, **Transcripts**에서는 받아쓰기만 골라 볼 수 있습니다.
- **[자동 후처리](USAGE.md#writing-style)** — 녹음과 가져온 파일은 **Settings › Transcription**의 **Auto-process transcriptions**로, 받아쓰기는 **Settings › Dictation**의 **Auto-process dictation**으로 따로 켤 수 있습니다. 새로 설치하면 둘 다 꺼져 있습니다. 켜면 선택한 모델에 전사문을 보냅니다. 일반 전사는 다듬은 글을 저장하고, 받아쓰기는 원문을 **Transcripts**에 남긴 채 다듬은 글을 커서에 입력합니다.
- **문체 선택** — 두 기능 모두 **Settings › Dictation › Writing style**의 설정을 따릅니다. 기본값인 **Clean up**은 추임새를 지웁니다. **Writing**으로 문단을 나누거나 **Custom**으로 직접 지시할 수 있고, **Natural wording**을 함께 켜면 딱딱한 표현도 다듬습니다. 후처리를 꺼도 문체와 지시문은 그대로 남습니다.
- **예문으로 시험하기** — 문체를 고른 뒤 **Try writing style**에 예문을 넣고 **Run preview**를 누르면 저장된 설정으로 결과를 확인할 수 있습니다. 단축키를 켤 필요가 없고, 결과는 커서에 입력되거나 전사 기록에 저장되지 않습니다.
- **번역과 Enhanced Prompt(선택)** — 받아쓴 내용을 번역해 입력하거나, 별도 단축키(기본값 **Control+Option+Space**)로 말한 초안을 정리된 프롬프트로 바꿔 입력합니다. 두 기능은 기본적으로 꺼져 있습니다.

받아쓰기는 **Settings › Dictation**에서 **Dictate with a shortcut**을 켜야 동작하고, 커서 위치에 글을 입력하려면 손쉬운 사용(Accessibility) 권한이 필요합니다. Control+Shift는 수정 키만으로 된 단축키라 Control+Shift+T 같은 다른 단축키를 누를 때도 녹음이 시작됩니다. 불편하면 일반 키가 들어간 조합으로 바꾸세요. 글자, 숫자, **Space**를 쓰려면 Control, Option, Command 중 하나를 함께 눌러야 합니다.

![Settings › Dictation 화면: 받아쓰기 단축키, 입력 방식, 자동 후처리 설정](assets/readme/screen-dictation.png)

### 회의

![회의: 마이크와 시스템 오디오를 함께 녹음해 화자별로 전사하는 흐름](assets/readme/meetings.ko.jpg)

긴 회의는 **Meetings**에서 따로 녹음하고 전사합니다. 온라인 회의라면 내 목소리와 상대방 목소리를 한 파일에 함께 남길 수 있습니다.

- **마이크와 시스템 오디오 함께 녹음** — **Record meeting**을 누르면 마이크와 시스템 오디오를 함께 녹음해 `audio.m4a` 하나로 저장합니다. 한 번에 최대 5시간까지 녹음할 수 있습니다. 회의 녹음에는 마이크 권한과 화면 및 시스템 오디오 녹음 권한이 모두 필요하며, 둘 중 하나라도 없으면 녹음이 시작되지 않습니다.
- **원할 때 전사, 중단돼도 이어서** — 녹음을 마친 뒤 원하는 모델을 골라 전사합니다. 구간마다 진행 상황을 `meeting.json`에 저장하므로, 중간에 멈춘 전사는 **Resume**으로 이어서 처리할 수 있습니다.
- **들으면서 읽기** — 재생 위치를 따라 전사문이 움직이고, 문장을 누르면 그 부분부터 재생합니다. **Find in transcript**로 내용을 찾을 수도 있습니다.
- **기존 녹음 가져오기** — **Import audio**로 `mp3`, `m4a`, `wav` 파일을 가져와 같은 방식으로 전사합니다.
- **화자 분리(선택)** — 화자 분리를 지원하는 모델(현재는 OpenAI GPT-4o Transcribe Diarize뿐)을 고르고 전사를 시작할 때 **More options**에서 **Speaker labels**를 켜면 전사 결과를 화자별로 나눕니다. 기본적으로 꺼져 있습니다.

![Meetings 화면: 전사 중인 회의와 날짜별 지난 회의](assets/readme/screen-meetings.png)

## 기능 요약

- **자동 캡처** — 보정 가능한 dBFS gate와 attack/release timing, pre-roll, lead-in, post-roll로 긴 무음 구간을 계속 저장하지 않으면서 발화를 보존합니다.
- **유연한 듀얼 마이크** — Primary와 Secondary를 따로 저장하거나 적응형 동기화 후 합칠 수 있으며, 두 입력을 섞지 않고 현재 가장 깨끗한 입력만 녹음할 수도 있습니다. 각각 **Keep separate**, **Blend both**, **Use the clearest**입니다.
- **실시간 입력과 프롬프트 변환** — 오토타입 모델을 별도로 선택하고, 자막·전사·딕테이션의 번역 언어를 지정할 수 있습니다. Enhanced Prompt의 별도 단축키로 말한 초안을 프롬프트로 정리하며, 시스템 프롬프트도 수정할 수 있습니다.
- **텍스트 처리 모델** — **Settings › Integrations**에서 [OpenAI 호환 채팅 서버](USAGE.md#openai-compatible-chat-server)의 Base URL, 모델 이름, 필요한 경우 API 키를 저장하세요. 텍스트 처리(자동 후처리·번역·Enhanced Prompt), 요약, 상세 리포트에서 각각 **Chat server** 또는 **OpenRouter**를 고릅니다. 음성 전사 서버와 키는 따로 관리합니다.
- **내장 Tiny ASR** — 따로 내려받을 것 없이 오프라인에서 한국어, 영어, 일본어, 중국어, 스페인어, 프랑스어, 독일어를 전사하며, 오디오는 Mac 밖으로 나가지 않습니다. 녹음 파일, 받아쓰기, 회의의 기본 모델이고, 말하는 동안 보이는 실시간 텍스트와 **Auto-type**에도 쓸 수 있습니다.
- **로컬 및 opt-in 클라우드 ASR** — Whisper, sherpa-onnx, Qwen3-ASR 모델도 내려받아 로컬에서 실행할 수 있습니다. OpenRouter, OpenAI, Soniox는 해당 API key를 저장한 뒤에만 사용할 수 있습니다. Base URL과 모델 이름을 입력하면 직접 운영하는 서버 같은 [OpenAI 호환 전사 서버](USAGE.md#openai-compatible-endpoint)도 쓸 수 있습니다.
- **[대체 모델](USAGE.md#fallback-model)** — 서버에 연결할 수 없거나, 요금 한도에 걸리거나, 모델을 아직 내려받지 않아 선택한 모델이 전사하지 못하면 **Fallback model**이 대신 전사합니다. 기본값은 Tiny ASR이며 끌 수도 있습니다.
- **받아쓰기와 기록 확인** — Hold-to-dictate hotkey와 Toggle dictation hotkey를 따로 지정할 수 있습니다. Recent dictations에서 최근 결과를 읽고 복사하거나 해당 날짜로 이동하며, Transcripts의 Dictations 필터로 받아쓰기만 모아 볼 수 있습니다.
- **실시간 및 보관 workflow** — 커스터마이징 가능한 Subtitles, 페이지 처리된 날짜별 Transcripts·Activity 기록, M4A 회의 녹음, Markdown 보고서가 동일한 model 및 Dictionary 계약을 공유합니다.
- **빠른 이동** — **Command+K**를 누르면 원하는 페이지나 설정을 바로 열고, 보고서 작성, 회의 녹음, 입력 시작을 실행할 수 있습니다. 설정 화면의 **Search settings**는 옵션을 이름으로 찾아 주며, 테마는 라이트, 다크, 시스템 설정 중에서 고릅니다.
- **지속 가능한 복구** — queue job은 재시작 후에도 유지되고, running 작업은 안전하게 취소할 수 있으며, 선택한 녹음 bundle은 텍스트·JSON·오디오를 빠뜨리지 않고 macOS 휴지통으로 함께 이동합니다.
- **확인 가능한 저장 구조** — 오디오, 메타데이터, 전사, 복구 가능한 오류, 회의, 보고서가 사용자가 선택한 저장 폴더에 남습니다.

## 설치

### 릴리스로 설치

1. [최신 GitHub 릴리스](https://github.com/channprj/wakenote/releases/latest)에서 `WakeNote_<version>_aarch64.dmg`를 내려받으세요. 게시된 빌드는 macOS 15.5 이상의 Apple Silicon Mac용입니다.
2. DMG를 열고 **WakeNote**를 **Applications**로 드래그하세요.
3. 처음 설치했다면 앱을 열기 전에 터미널에서 다음 명령을 한 번 실행하세요.

```bash
xattr -dr com.apple.quarantine /Applications/WakeNote.app
```

WakeNote는 ad-hoc 서명만 되어 있고 공증을 받지 않았습니다. 그래서 웹 브라우저로 내려받은 앱에는 macOS의 격리(quarantine) 표시가 붙고, Gatekeeper가 첫 실행을 막습니다. 이 표시를 한 번 지우면 정상적으로 열립니다. WakeNote 안에서 설치한 업데이트는 이 표시를 남기지 않으므로 명령을 다시 실행할 필요가 없습니다. DMG를 직접 내려받아 앱을 교체했을 때만 이 명령을 다시 실행하세요. 내려받은 파일을 `SHA256SUMS.txt`로 먼저 확인하려면 [릴리스 설치 절차](USAGE.md#install-a-published-release)를 참고하세요.

### 소스에서 빌드

Node.js 20+, `pnpm` 10, stable Rust toolchain, Xcode Command Line Tools, CMake를 설치하세요. macOS에서는 `brew install cmake`로 CMake를 설치한 뒤 다음을 실행하세요.

```bash
pnpm install
pnpm tauri dev
```

처음 빌드할 때는 앱에 넣을 Tiny ASR 모델 파일(약 242 MB)을 내려받아 `~/.cache/wakenote/tinyasr`에 보관합니다.

macOS 권한, 선택 모델별 추가 요구사항, release build, 로컬 설치, DMG packaging은 [사용법](USAGE.md#installation)을 참고하세요.

## 로컬 릴리스

이 저장소의 GitHub Actions는 비활성화되어 있습니다. Mac에서 직접 게시하세요. 게시 명령은 현재 소스와 맞는 검증된 빌드가 있으면 그대로 쓰고, 없으면 먼저 빌드합니다.

```bash
pnpm release:publish --dry-run
pnpm release:publish
```

게시 전에 동기화한 버전을 커밋하고, 브랜치와 annotated 버전 태그를 푸시하세요. `--dry-run`은 빌드하거나 게시하지 않고 빌드가 필요한지만 알려 줍니다. 산출물만 따로 준비하려면 `pnpm release:build`를 쓰세요. 산출물은 `release/v<version>/<architecture>/`에 저장되며, 각 빌드는 현재 Mac의 아키텍처용으로만 만들어집니다. 앱은 ad-hoc 서명을 사용하고 공증되지 않습니다. 필요한 도구, 초안 릴리스와 실패 시 처리 방법은 [릴리스 절차](USAGE.md#local-build-and-manual-github-release)를 참고하세요.

## 빠른 시작

1. **Settings › Audio**에서 Microphone 접근을 허용하고 Primary 입력을 선택하세요. 필요할 때만 서로 다른 Secondary 입력을 추가하세요.
2. **Settings › Storage**의 **Save folder**에서 **Use this folder**를 눌러 표시된 폴더를 그대로 쓰거나, **Change…**로 다른 폴더를 고르세요.
3. 기본 모델인 Tiny ASR로 바로 전사할 수 있습니다. 다른 모델을 쓰려면 **Settings › Transcription**에서 내려받거나 선택하세요. 클라우드 key는 **Settings › Integrations**에서만 추가하세요.
4. **Capture**로 돌아가 입력을 시작하고, 말할 때 live level이 설정한 threshold를 넘는지 확인하세요.
5. 완료된 결과는 **Transcripts**, queue 결과는 **Activity**에서 검토하세요.

기본 저장 폴더는 `~/Documents/WakeNote`이고 기본 모델은 `tiny-asr`입니다.

## 자세한 문서

- [사용법](USAGE.md) — 설치, 명령, 설정, model capability, 예제, 문제 해결
- [아키텍처](ARCHITECTURE.md) — component, data flow, 영속성 경계, 설계 결정

## 라이선스

WakeNote는 [MIT 라이선스](LICENSE)로 배포됩니다. 포함된 외부 구성 요소에는 각각의 라이선스가 적용됩니다. [Tiny ASR](https://github.com/dkaraush/tinyasr)과 그 [모델](https://huggingface.co/TelegramMessenger/TinyASR)은 [Apache-2.0](src-tauri/resources/tinyasr/LICENSE-tinyasr.txt), 함께 쓰는 Silero VAD와 언어 감지 모델의 바탕이 된 OpenAI Whisper는 MIT 라이선스입니다([Silero VAD](src-tauri/resources/tinyasr/LICENSE-silero-vad.txt), [Whisper](src-tauri/resources/tinyasr/LICENSE-whisper.txt)).
