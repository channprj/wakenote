# WakeNote

[한국어 README](README.md)

![WakeNote — local-first voice capture and transcription for macOS](assets/readme/featured.en.jpg)

**Local-first voice capture and transcription for macOS.**

WakeNote is a menu-bar recorder for one or two microphones, supported system-audio sources, imported recordings, and dictation with hold or toggle hotkeys. It turns speech into durable audio, metadata, transcript, and report files while letting you choose between on-device ASR and explicitly configured cloud providers.

The desktop app uses Tauri 2 and Rust for capture, persistence, and transcription, with a React 19 and TypeScript workspace for Capture, Transcripts, Meetings, Reports, Activity, Webhooks, and Settings.

## Core features

WakeNote records speech in three ways: **VOR note taking** listens in the background and keeps only the moments when the input rises above a threshold, **Dictation** types what you say at the cursor after you hold a hotkey and speak, and **Meetings** records and transcribes long conversations in one piece. The app screenshots below were taken in the `pnpm dev` browser preview with its sample data.

### VOR note taking

![VOR note taking: only sound above the threshold is recorded, transcribed, and summarized by AI](assets/readme/vor-note-taking.en.jpg)

VOR (voice-operated recording) records only while the input is louder than a threshold. Leave WakeNote running and every stretch of sound above the threshold becomes a short recording, while long silences are never written to disk.

- **Skips silence** — A dBFS threshold with attack and release timing starts a recording only when the input gets loud enough, and pre-roll, lead-in, and post-roll keep the first and last words intact. **Calibrate** finds a threshold that sits above your room noise.
- **Transcribes automatically** — Each finished recording joins the transcription queue right away. The built-in Tiny ASR runs on your Mac; you can also download a Whisper, sherpa-onnx, or Qwen3-ASR model, or choose a cloud provider after saving its API key or endpoint.
- **Keeps a daily record** — Results collect by date in **Transcripts**, where you can search a day, play the audio with speed and skip controls, or export the whole day.
- **Turns the day into notes** — Choose **Summarize** or **Create detailed report** for transcripts in **Transcripts**, or start from **Reports › New report**, to get Markdown notes with key points, decisions, action items, and open questions. Reports run only when you start them. You can choose a different provider for each report type.
- **Shows the level in the menu bar** — Turn on **Settings › General › Show input level in menu bar** to see the current input level in dB beside the menu bar icon. It is off by default.

![Transcripts: a day of captured speech, organized by time and source](assets/readme/screen-transcripts.en.png)

### Dictation

![Dictation: hold Control+Shift, speak, and release to type at your cursor](assets/readme/dictation.en.jpg)

Hold a hotkey in any app, speak, and the transcript is typed wherever your cursor is.

- **Hold to dictate** — Hold **Control+Shift**, the default **Hold-to-dictate hotkey**, to record, then release it to transcribe and type. A hotkey you saved earlier keeps working.
- **Toggle and cancel** — You can also set a separate **Toggle dictation hotkey**: press it once to start recording and again to stop. To cancel, press **Escape** in the WakeNote window, press a dictation hotkey again while it is transcribing, or choose **Cancel Current Operation** from the menu bar.
- **Picks the cleaner microphone** — Dictation uses the Primary and optional Secondary microphones and keeps whichever signal is cleaner. VOR recording continues during Dictation, but overlapping speech is transcribed only once.
- **Recent results** — **Recent dictations** shows the five latest results to reread or copy, **View all** opens the rest, and **Transcripts** can filter to dictations only.
- **[Automatic editing](USAGE.md#writing-style)** — Turn on **Auto-process transcriptions** (recordings and imported files) in **Settings › Transcription** and **Auto-process dictation** in **Settings › Dictation** separately. Both are off on a fresh install. When on, they send the text to the model you chose. Transcriptions are saved as edited text; dictation keeps the original in **Transcripts** and types the edited text at the cursor.
- **Writing style** — Both follow **Settings › Dictation › Writing style**. The default, **Clean up**, removes filler words. Choose **Writing** to split speech into paragraphs or **Custom** to give your own instructions, and add **Natural wording** to smooth stiff phrasing. Turning automatic editing off keeps your style and instructions.
- **Try writing style** — Choose a style, enter a sample, and select **Run preview** to try your saved settings without enabling hotkeys. WakeNote displays the result without typing it or saving it to Transcripts.
- **Translation and Enhanced Prompt (optional)** — Have WakeNote type a translation instead of the original transcript, or use the separate Enhanced Prompt shortcut (default **Control+Option+Space**) to turn a spoken draft into a structured prompt. Both are off by default.

Turn on **Dictate with a shortcut** in **Settings › Dictation**. Typing at the cursor requires the Accessibility permission. Because Control+Shift uses modifier keys only, it also starts recording when you begin another shortcut such as Control+Shift+T; choose a combination with a regular key if that gets in the way. A letter, digit, or **Space** needs Control, Option, or Command with it.

![Settings › Dictation: dictation hotkeys, typed text, and automatic editing](assets/readme/screen-dictation.png)

### Meetings

![Meetings: microphone and system audio recorded together and transcribed by speaker](assets/readme/meetings.en.jpg)

Record and transcribe long meetings in **Meetings**, separately from VOR note taking. For online calls, your voice and the other participants' voices end up in the same file.

- **Microphone and system audio together** — **Record meeting** captures the microphone and system audio into a single `audio.m4a`, for up to five hours per recording. Meeting recording needs both the Microphone and the Screen Recording permissions; without either one, it does not begin.
- **Transcribe when ready, resume after interruptions** — Choose a model and transcribe after the recording ends. Progress is saved to `meeting.json` after each segment, so **Resume** continues interrupted work from where it stopped.
- **Read along** — The transcript follows playback, clicking a line plays from there, and **Find in transcript** searches the text.
- **Import existing recordings** — Use **Import audio** to bring in `mp3`, `m4a`, or `wav` files and transcribe them the same way.
- **Speaker labels (optional)** — Choose a model that supports it (currently only OpenAI GPT-4o Transcribe Diarize) and turn on **Speaker labels** under **More options** when you start transcription to split the transcript into speaker turns. It is off by default.

![Meetings: a meeting being transcribed above past meetings by day](assets/readme/screen-meetings.png)

## Feature summary

- **Automatic capture** — a calibrated dBFS gate, attack/release timing, pre-roll, lead-in, and post-roll preserve speech without continuously writing silence.
- **Flexible dual microphones** — Keep Primary and Secondary separate, adaptively synchronize and merge them, or record whichever input is currently cleanest without summing both microphones. The three modes are **Keep separate**, **Blend both**, and **Use the clearest**.
- **Text models** — Save a base URL, model ID, and optional API key for an [OpenAI-compatible chat server](USAGE.md#openai-compatible-chat-server) in **Settings › Integrations**. Choose **Chat server** or **OpenRouter** independently for text processing (automatic editing, translation, and Enhanced Prompt), summaries, and detailed reports. The audio transcription server has its own credentials.
- **Built-in Tiny ASR** — Transcribes Korean, English, Japanese, Chinese, Spanish, French, and German offline, with nothing to download, and the audio stays on your Mac. It is the default model for recordings, dictation, and meetings, and it also works for live text while someone speaks and for **Auto-type**.
- **Local and opt-in cloud ASR** — Downloaded Whisper, sherpa-onnx, and Qwen3-ASR models also run locally; OpenRouter, OpenAI, and Soniox are available only after their API keys are saved. Enter a Base URL and model name to use an [OpenAI-compatible transcription server](USAGE.md#openai-compatible-endpoint), such as one you run yourself.
- **[Fallback model](USAGE.md#fallback-model)** — When the chosen model cannot transcribe, for example because its server is unreachable, a billing limit is reached, or it is not downloaded yet, the **Fallback model** takes over. It is Tiny ASR by default, and you can turn it off.
- **Live and archival workflows** — Customizable Subtitles, independent hold and toggle dictation hotkeys, Recent dictations with copy and history actions, a dedicated Dictations filter, paged daily transcript and Activity history, M4A meeting recordings, and Markdown reports share the same model and Dictionary contracts.
- **Focused-cursor tools** — Realtime auto-type has its own model selection. Opt-in translation supports Subtitles, Transcripts, and Dictation. A separate Enhanced Prompt shortcut turns spoken drafts into structured prompts with an editable system prompt.
- **Quick access** — Press **Command+K** to open any page or setting and to start a report, a meeting recording, or input. **Search settings** finds an option by name, and the theme can be light, dark, or follow macOS.
- **Durable recovery** — queued jobs survive restarts, running work can be cancelled safely, and selected recording bundles move to macOS Trash together instead of leaving text, JSON, or audio behind.
- **Inspectable storage** — audio, metadata, transcripts, recoverable errors, meetings, and reports stay in a save folder you choose.

## Installation

### Install a release

1. Download `WakeNote_<version>_aarch64.dmg` from the [latest GitHub release](https://github.com/channprj/wakenote/releases/latest). Published builds target Apple Silicon Macs running macOS 15.5 or later.
2. Open the DMG and drag **WakeNote** into **Applications**.
3. On the first install, run this once in Terminal before opening the app:

```bash
xattr -dr com.apple.quarantine /Applications/WakeNote.app
```

WakeNote is ad-hoc signed and not notarized, so Gatekeeper blocks the first launch of a copy downloaded in a web browser, which carries the macOS quarantine flag. Removing the flag once lets it open. Updates installed from inside WakeNote do not add the flag, so they do not need this step again; repeat it only after replacing the app with a DMG you downloaded yourself. To verify the download against `SHA256SUMS.txt` first, see [Install a published release](USAGE.md#install-a-published-release).

### Build from source

Install Node.js 20+, `pnpm` 10, the stable Rust toolchain, Xcode Command Line Tools, and CMake. On macOS, install CMake with `brew install cmake`, then run:

```bash
pnpm install
pnpm tauri dev
```

The first build downloads the Tiny ASR model files that go into the app (about 242 MB) and keeps them in `~/.cache/wakenote/tinyasr`.

See [Usage](USAGE.md#installation) for macOS permissions, optional model prerequisites, release builds, local installation, and DMG packaging.

## Local releases

GitHub Actions is disabled for this repository. Publish from your Mac; the command reuses a verified current build or builds it first:

```bash
pnpm release:publish --dry-run
pnpm release:publish
```

Commit synchronized versions and push the branch and annotated version tag before publishing. `--dry-run` reports whether a build is needed without building or publishing. Use `pnpm release:build` to prepare artifacts separately. Artifacts go to `release/v<version>/<architecture>/`; each build targets the current Mac only. The app is ad-hoc signed and not notarized. See the [release procedure](USAGE.md#local-build-and-manual-github-release) for prerequisites, draft releases, and recovery.

## Quick start

1. Open **Settings › Audio**, allow Microphone access, and select the Primary input. Add a distinct Secondary input only when needed.
2. Open **Settings › Storage** and keep the shown **Save folder** with **Use this folder**, or pick another one with **Change…**.
3. The default model, Tiny ASR, is ready to use. To use another one, download or choose it under **Settings › Transcription**. Add cloud keys only under **Settings › Integrations**.
4. Return to **Capture**, start input, and confirm that the live level crosses the configured threshold while speaking.
5. Review completed work in **Transcripts** and queue outcomes in **Activity**.

The default save folder is `~/Documents/WakeNote`; the default model is `tiny-asr`.

## More documentation

- [Usage](USAGE.md) — installation, commands, configuration, model capabilities, examples, and troubleshooting
- [Architecture](ARCHITECTURE.md) — components, data flows, persistence boundaries, and design decisions

## License

WakeNote is licensed under the [MIT License](LICENSE). Bundled third-party components retain their own licenses. [Tiny ASR](https://github.com/dkaraush/tinyasr) and its [models](https://huggingface.co/TelegramMessenger/TinyASR) are [Apache-2.0](src-tauri/resources/tinyasr/LICENSE-tinyasr.txt); [Silero VAD](src-tauri/resources/tinyasr/LICENSE-silero-vad.txt) and OpenAI [Whisper](src-tauri/resources/tinyasr/LICENSE-whisper.txt), from which the language detector is derived, are MIT.
