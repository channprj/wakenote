<p align="center">
  <img src="assets/readme/icon.webp" width="104" alt="WakeNote app icon">
</p>

<h1 align="center">WakeNote</h1>

<p align="center">
  <strong>The note that wakes when you speak.</strong><br>
  A macOS and Windows app that starts recording when you talk, stops when you pause, and writes it down.
</p>

<p align="center">
  <a href="https://github.com/channprj/wakenote/releases/latest"><strong>Download</strong></a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="#installation">Install</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="USAGE.md">Usage</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="ARCHITECTURE.md">Architecture</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="README.md">한국어</a>
</p>

<p align="center">
  <sub>Free and open source · macOS 15.5 or later · Apple Silicon · Windows 11</sub>
</p>

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/hero.en.dark.webp">
    <img src="assets/readme/hero.en.light.webp" width="100%" alt="The WakeNote Capture screen. The waveform turns teal while someone speaks, and the words they just said appear as text below it.">
  </picture>
</p>

## It records only while you speak

Recording starts when the sound rises above a threshold and stops when the room goes quiet. Leave WakeNote running and the day's speech collects as short recordings with text, while long silences never become files. This way of recording is called VOR, for voice-operated recording.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/gate.en.dark.webp">
    <img src="assets/readme/gate.en.light.webp" width="100%" alt="Loudness over time. Only the two stretches above the −40 dBFS threshold are saved, with 0.4 seconds added before each and about 1.4 seconds after, and each becomes one line of text. The long silence between them is not saved.">
  </picture>
</p>

- **First words stay whole.** Each recording begins 0.4 seconds before the sound rises and runs about 1.4 seconds past the end.
- **Setting the threshold takes ten seconds.** Press **Calibrate**, stay quiet, and WakeNote finds a level above your room noise.
- **Text appears on its own.** Each recording is transcribed in turn as soon as it ends. Quit and reopen the app, and it finishes whatever was left.

### A whole day on one screen

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/transcripts.en.dark.webp">
    <img src="assets/readme/transcripts.en.light.webp" width="100%" alt="The Transcripts screen. Everything said today is listed by time, and the player at the bottom plays back the original voice.">
  </picture>
</p>

**Transcripts** keeps what you said, day by day. Press **⌘K** to find what was said even when you do not remember the day, hear any line in the original voice, or export a whole day at once.

## Both sides of a meeting, in one file

**Record meeting** captures your microphone and the other side of the call (system audio) together and saves a single `audio.m4a`. One recording can run for up to five hours.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/meeting.en.dark.webp">
    <img src="assets/readme/meeting.en.light.webp" width="100%" alt="Your microphone and system audio join into one recording. On the Meetings screen below, the passage being played is marked in the transcript.">
  </picture>
</p>

- **Click a passage to hear it.** Playback starts from there, and the transcript highlights the passage being played.
- **A stopped transcription picks up where it left off.** When the recording ends, choose a model and transcribe it. If it stops partway, press **Resume**.
- **Existing recordings work too.** Bring in `mp3`, `m4a`, or `wav` files with **Import meeting** and transcribe them the same way.

> [!NOTE]
> Recording a meeting needs both the Microphone permission and the Screen & System Audio Recording permission. Without either one, it does not start. **Speaker labels** work with OpenAI GPT-4o Transcribe Diarize and Soniox Async V6. With Soniox, everyone keeps the same letter for the whole meeting.

## Speak, and it types at your cursor

In any app, hold **Control+Shift**, talk, and let go. What you said is typed where your cursor is.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/dictate.en.dark.webp">
    <img src="assets/readme/dictate.en.light.webp" width="100%" alt="Dictation. Holding Control and Shift and saying “Okay, so here's the link to the onboarding designs. I like, you know, the second one best.” types it into an email without “you know”.">
  </picture>
</p>

- **It drops the filler.** Set the output mode to **Clean up** and the AI model you connect removes words like “um” and “you know” before typing. The original stays in **Transcripts**.
- **It suits the reader.** **Business** for a client, **Friend** for a friend, **Prompt** for an AI assistant. Press **Control+Option+M** in any app for the next [output mode](USAGE.md#output-modes), or write your own.
- **Translate it, or turn it into a prompt.** Speak one language and type another. A separate shortcut writes a prompt without changing the mode. See [Translation and Enhanced Prompt](USAGE.md#translation-and-enhanced-prompt).

To use dictation, turn on **Dictate with a shortcut** in **Settings › Dictation** and allow the Accessibility permission. [Shortcut dictation](USAGE.md#shortcut-dictation) explains how to change the keys or press once to start.

## A day of talk becomes a note

Select recordings in **Transcripts** and choose **Summarize** from the **⋯** menu to get a Markdown note with key points, decisions, action items, and open questions. Choose **Create detailed report** when you also need background, chronology, and evidence.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/notes.en.dark.webp">
    <img src="assets/readme/notes.en.light.webp" width="100%" alt="Three things said during the day, each joined to the line it became in the summary on the Reports screen: an action item, a decision, and an open question.">
  </picture>
</p>

Notes are written only when you ask. Connect OpenRouter or an [OpenAI-compatible chat server](USAGE.md#openai-compatible-chat-server) first. Summaries and detailed reports can use different models.

## Recordings and text stay on your Mac

By default, recording and transcription both happen on the Mac, and the results are saved as files in a folder you choose. The default model, Tiny ASR, ships inside the app, so there is no model to download. Cloud models and AI features are used only when you pick them or turn them on.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/local.en.dark.webp">
    <img src="assets/readme/local.en.light.webp" width="100%" alt="Data flow. Sound, speech-only recording, local transcription, and saving to your folder all happen inside the Mac. Cloud transcription runs only if you pick a model and add a key. AI editing, translation, reports, and webhooks run only when you turn them on or start them, and never send audio. The update check is automatic and carries no recordings or text.">
  </picture>
</p>

| Where it runs | Models you can pick |
| --- | --- |
| **Your Mac** | **Tiny ASR (default, built in)**<br>Whisper Small · Medium · Turbo · Large<br>Parakeet TDT 0.6B V3 · SenseVoice Small · Nemotron 3.5 ASR Streaming 0.6B<br>Qwen3-ASR 0.6B · 1.7B |
| **Cloud** (API key required) | OpenAI GPT Transcribe · GPT Live Transcribe · GPT-4o Transcribe Diarize<br>Soniox Async V6 · Real-time V6<br>OpenRouter Qwen3 ASR Flash |
| **Your server** | [OpenAI-compatible transcription server](USAGE.md#openai-compatible-endpoint) |

When the model you picked cannot transcribe, because its server is unreachable, a billing limit is reached, or it is not downloaded yet, the **Fallback model** takes over. It is Tiny ASR unless you choose another or turn it off. [Fallback model](USAGE.md#fallback-model) has the details.

The [model table](USAGE.md#model-capabilities) lists what each one can do, and [Network behavior](USAGE.md#cloud-credentials-and-network-behavior) lists what goes to the cloud.

You can open the save folder in Finder at any time.

```text
~/Documents/WakeNote/
├── 20261230/
│   ├── 261230-091204.m4a             one stretch of speech
│   ├── 261230-091204.txt             its transcript
│   └── 261230-091204.json            time, model, status
├── meetings/20261230-140000-…/
│   ├── audio.m4a                     your voice and the other side
│   ├── meeting.json                  transcription state by segment
│   └── transcript.txt
└── reports/
    └── 20261230-183000-summary.md    AI note
```

## More it can do

| Feature | What it does |
| --- | --- |
| [Two microphones](USAGE.md#keep-two-microphone-identities-separate) | Keep them separate, blend them, or record whichever is clearer. |
| Automatic system audio | Turn on **Capture system audio** in **Settings › Audio** to record and transcribe Meet, Zoom, and YouTube automatically. |
| [Subtitles](USAGE.md#subtitle-presentation) | Show what is being said as captions on screen, translated if you like. |
| [Realtime auto-type](USAGE.md#realtime-auto-type) | Keep typing the transcript at your cursor without holding a shortcut. |
| [Dictionary](USAGE.md#shared-dictionary) | List a name or term with its common misspellings, and transcripts use the right one. |
| [Webhook](USAGE.md#live-transcription-webhook) | Send each new transcript to an address you choose. |
| [Command+K](USAGE.md#workspace) | Open any page or setting, record a meeting, or start a note. |
| [Trash](USAGE.md#history-navigation-and-trash) | Move a recording, its text, and its metadata to the macOS Trash or the Windows Recycle Bin together. |

## Installation

1. Download `WakeNote_<version>_aarch64.dmg` from the [latest release](https://github.com/channprj/wakenote/releases/latest).
2. Open the DMG and drag **WakeNote** into **Applications**.
3. On the first install, run this once in Terminal before opening the app:

```bash
xattr -dr com.apple.quarantine /Applications/WakeNote.app
```

macOS marks apps downloaded in a web browser and blocks the first launch if Apple has not notarized them. WakeNote is ad-hoc signed and not notarized, so the command above removes that mark. Updates installed inside the app do not need it again. To check the download against its checksum, see [Install a published release](USAGE.md#install-a-published-release).

On Windows 11, use an NSIS or MSI installer built from source. See the [Windows section of Usage](USAGE.md#windows).

## Quick start

The first launch opens a tour that lets you try the main features, in English or Korean. If you skip it, **Show tour** in **Settings › General** opens it again. **App language**, in the same place, switches the whole app between English and Korean at any time.

1. **Microphone** — In the last step of the tour or in **Settings › Audio**, allow microphone access and pick the microphone to use.
2. **Save folder** — In **Settings › Storage**, choose **Use this folder** or pick another with **Change…**. The default is `~/Documents/WakeNote`.
3. **Model** — The default, Tiny ASR, is ready to use. To use another one, download or pick it in **Settings › Transcription**. The default transcription language is Korean, so change it if you speak another one.
4. **Record** — Go back to **Capture** and talk. If input is off, press **Start input**. When the gray waveform turns teal, it is recording.
5. **Check** — Results are in **Transcripts**. Work that is running or has failed is in **Activity**.

## Development

Tauri 2 and Rust handle recording, storage, and transcription. The interface is React 19 and TypeScript.

<details>
<summary><strong>Build from source</strong></summary>

<br>

On macOS you need Node.js 20.19 or later (or 22.12 or later), `pnpm` 10, stable Rust, the Xcode Command Line Tools, and CMake. Install CMake with `brew install cmake`. On Windows 11 you need the same Node.js and `pnpm`, the MSVC Rust toolchain, Visual Studio Build Tools with the C++ workload, LLVM, CMake, and WebView2.

```bash
pnpm install
pnpm tauri dev
```

The first build downloads the Tiny ASR model files that go into the app (about 282 MB) and keeps them in `~/.cache/wakenote/tinyasr`.

[Usage](USAGE.md#installation) covers macOS permissions, extra steps for some models, installing the app, and building a DMG.

</details>

<details>
<summary><strong>Publish a release</strong></summary>

<br>

This repository does not use GitHub Actions; releases are published from a Mac. Commit the version, push the branch and its annotated tag, then run:

```bash
pnpm release:publish --dry-run
pnpm release:publish
```

`--dry-run` only reports whether a build is needed. The publish command reuses a build that matches the current source, or builds first. To prepare the files without publishing, use `pnpm release:build`. They go to `release/v<version>/<architecture>/` and target the current Mac's architecture. See the [release procedure](USAGE.md#local-build-and-manual-github-release) for details.

</details>

## Documentation

- [Usage](USAGE.md) — installation, settings, models, examples, and troubleshooting
- [Architecture](ARCHITECTURE.md) — components, data flow, storage, and design decisions

The app screens show the real app recording sample conversations spoken by synthetic voices.

## License

[MIT License](LICENSE). Bundled third-party components keep their own licenses. [Tiny ASR](https://github.com/dkaraush/tinyasr) and its [models](https://huggingface.co/TelegramMessenger/TinyASR) are [Apache-2.0](src-tauri/resources/tinyasr/LICENSE-tinyasr.txt); [Silero VAD](src-tauri/resources/tinyasr/LICENSE-silero-vad.txt) and OpenAI [Whisper](src-tauri/resources/tinyasr/LICENSE-whisper.txt), from which the language detector is derived, are MIT.
