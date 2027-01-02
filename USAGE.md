# WakeNote Usage

## Installation

### Install a published release

1. Download `WakeNote_<version>_aarch64.dmg` and `SHA256SUMS.txt` from the [latest GitHub release](https://github.com/channprj/wakenote/releases/latest). Published builds target Apple Silicon Macs running macOS 15.5 or later; Intel Macs need a source build.
2. Optionally verify the download from the folder that holds both files:

```bash
shasum -a 256 -c SHA256SUMS.txt
```

3. Open the DMG and drag **WakeNote** into **Applications**.
4. On the first install, remove the macOS quarantine flag once before opening the app:

```bash
xattr -dr com.apple.quarantine /Applications/WakeNote.app
```

WakeNote is ad-hoc signed and not notarized, so Gatekeeper blocks the first launch of a copy downloaded in a web browser, which carries the macOS quarantine flag. Removing the flag once lets it open. Updates installed from inside WakeNote download, verify, and replace the bundle without adding the flag, so they do not need the command again. Run it again only after replacing the app with a DMG you downloaded yourself.

The rest of this section covers building from source.

### Requirements

- macOS 15.5 or later for app bundles built with `pnpm build` or `pnpm release:build`, which bundle a prebuilt ONNX Runtime that targets macOS 15.5. A development build (`pnpm tauri dev`) links ScreenCaptureKit and needs macOS 12.3 or later. System-audio capture needs macOS 13 or later.
- Windows 11 for a source build of the Windows app. The Windows build uses WASAPI for microphones and system audio, the Recycle Bin for deleted recordings, and WebView2 for the window.
- Node.js 20+ and `pnpm` 10. The repository pins `pnpm@10.33.4` in `package.json`.
- The stable Rust toolchain; the crate uses Rust edition 2024.
- Xcode Command Line Tools for macOS Tauri builds and the native `/usr/bin/afconvert` M4A encoder.
- Visual Studio Build Tools with the C++ workload, LLVM (`libclang`), and CMake for a Windows build.
- CMake for compiling the bundled Whisper runtime (`brew install cmake` on macOS).
- A network connection for the first app build. `pnpm native:preflight`, which `pnpm tauri dev` and app builds run, downloads the Tiny ASR model files that go into the app (about 282 MB), checks their SHA-256, and caches them in `~/.cache/wakenote/tinyasr`.
- `ffmpeg` when recording MP3 or M4A, or when processing imported media that needs conversion. On macOS, WakeNote checks common Homebrew and `~/.local/bin` locations before `PATH`. The Windows installers include an LGPL `ffmpeg.exe` beside `wakenote.exe`, and WakeNote uses that copy before Scoop or `PATH`. Windows has no `afconvert`, so M4A encoding and imported-media decoding use `ffmpeg`.
- Microphone permission for live microphone capture.
- Screen Recording permission when system-audio capture is enabled on macOS. Windows records the default output mix and does not use a separate Screen Recording grant.
- Accessibility permission when WakeNote must type dictation or automatic transcripts into the focused application on macOS. Windows types into the focused window without that grant.

Qwen3-ASR setup additionally needs `uv` or Python 3.10+ and enough disk space for PyTorch plus the selected model. WakeNote's built-in Tiny ASR and its bundled Whisper and sherpa-onnx paths do not need an external Python environment.

### Windows

To build from source, install Node.js, `pnpm`, the MSVC Rust toolchain, Visual Studio Build Tools with the Desktop development with C++ workload, LLVM, and CMake. The Windows build downloads the LGPL ffmpeg that the installers ship. A packaged install does not need a separate ffmpeg, and the installers place the Visual C++ runtime DLLs beside `wakenote.exe`. Install the Microsoft Edge WebView2 Runtime if the installer cannot download it.

```powershell
pnpm install
pnpm tauri dev
```

`tauri.windows.conf.json` turns on the native title bar and builds NSIS and MSI installers. MSI ProductVersion cannot store a HeadVer2 year-week in the minor field, because WiX caps that field at 255, so the MSI uses `head.0.yearweek.patch` (`1.0.2653.18` for app version `1.2653.18`). Update `bundle.windows.wix.version` when the app version changes. A release build is:

```powershell
pnpm tauri build
```

The NSIS installer is written under `src-tauri/target/release/bundle/nsis/`. The MSI installer is written under `src-tauri/target/release/bundle/msi/`. Both installers place `ffmpeg.exe`, the sherpa-onnx and onnxruntime DLLs, and the Visual C++ runtime DLLs in the same folder as `wakenote.exe`. Models default to `%USERPROFILE%\AppData\Roaming\WakeNote\models`. Recordings still default to `%USERPROFILE%\Documents\WakeNote`.

On Windows, **Ctrl** is the primary shortcut modifier, so the command palette opens with **Ctrl+K**. Hold-to-dictate still uses the modifier shortcut from Settings. Liquid Glass overlay styling is macOS-only; Windows draws the translucent overlay without that material. In-app automatic updates remain macOS-only: on Windows, open the GitHub release page and install the new package. Tray level text that macOS draws beside the menu-bar icon is not shown in the Windows notification area; the tray icon and menu still work.

### Install dependencies

```bash
brew install cmake
pnpm install
```

### Run the desktop app in development

```bash
pnpm tauri dev
```

Tauri starts the Vite development server through `beforeDevCommand` and opens the native application. Use this path to test microphones, permissions, filesystem persistence, the tray, the overlay, focused-cursor typing, and provider integrations.

### Run only the frontend

```bash
pnpm dev
```

This serves Vite at `http://127.0.0.1:1420` and installs browser-only fixtures. It is the fastest UI development path, but all native calls use the mock adapter.

### Build and install the macOS app

```bash
# Frontend bundle only
pnpm build

# Release Tauri app
pnpm build release

# Release build, install to /Applications, and optionally open it
pnpm build install
pnpm build install open

# Debug equivalents
pnpm build debug install
pnpm build debug install open
```

The build orchestrator enables the `asr-sherpa` Cargo feature, places its native runtime libraries in `WakeNote.app/Contents/Frameworks`, adds the required runtime search path, and applies an ad-hoc deep signature to the assembled bundle.

Use a different installation directory with either form:

```bash
WAKENOTE_INSTALL_PATH="$HOME/Applications" pnpm build install
pnpm build install --path "$HOME/Applications"
```

### Build a DMG

```bash
# Leave the DMG under src-tauri/target/release/bundle/dmg/
pnpm dmg

# Build and move the newest versioned DMG into ~/Downloads
pnpm dmg:downloads
```

`pnpm dmg:downloads` is a standalone script. Do not pass `dmg:downloads` as an argument to `pnpm build`.

### Local build and manual GitHub Release

GitHub Actions is disabled in the repository settings to avoid hosted build and release costs. There are no hosted workflows in this checkout. Pushes and tags do not build or publish the app; maintainers run the following commands on a Mac.

1. Commit the functional changes and run the relevant local tests. Issue the next version and write it to `VERSION` with `version="$(sh scripts/headver2.sh bump)" && printf '%s\n' "$version" > VERSION`. Versions are `{head}.{yearweek}.{patch}`: `yearweek` is the last two digits of the ISO week-numbering year and the two-digit ISO week in `Asia/Seoul`, and `patch` starts at `0` each week and grows by one for each later version in that week. `bump` records the issued version in `.headver2`; to raise `head`, edit `head=` there first. Synchronize the same value in `package.json`, `src-tauri/Cargo.toml`, the `wakenote` entry of `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json`.
2. Create a separate `chore(release): v<version>` commit containing the six version files (`VERSION`, `.headver2`, `package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` and `src-tauri/tauri.conf.json`), then create an annotated `v<version>` tag on that commit. The worktree must be clean, including untracked source files.
3. Push the branch and tag before publication:

```bash
git push
git push origin "v$(tr -d '\n' < VERSION)"
```

`release:publish` reuses local artifacts only when their source commit, version, architecture and checksums match the current release. Missing, stale, incomplete or corrupted artifacts trigger a local build before publication. You can also prepare the files separately with `pnpm release:build`.

Both commands use the existing native build pipeline, include the sherpa-onnx runtime, check the app signature, version and architecture, and verify the DMG when building. They do not install or launch the app. Builds create these files under `release/v<version>/aarch64/` on Apple Silicon, or `release/v<version>/x64/` on Intel:

- `WakeNote_<version>_<architecture>.dmg`
- `SHA256SUMS.txt`
- `release.json` with the source commit, version, architecture and DMG hash

The generated directory is ignored by Git. A build targets only the current Mac; it is not a universal or cross-architecture build. Native dependencies may still be downloaded during the local build. Automatic rebuilds preserve the old output until the new build passes validation, then move the old directory to `release/v<version>/.previous-<suffix>/<architecture>/`. A failed build never publishes or discards the old output. The standalone `release:build` command still refuses to replace existing output; move that exact version/architecture directory aside to rebuild it manually.

4. Install GitHub CLI (`brew install gh`) and authenticate with `gh auth login` if needed. The account must be able to create releases and read the repository's Actions settings. `origin` must point to the target GitHub repository and the current branch must track `origin`.
5. Validate and explicitly publish:

```bash
# Read-only validation and build/reuse plan, including live branch/tag and Actions checks
pnpm release:publish --dry-run

# Reuse a current build or build first, then create the release and upload its files
pnpm release:publish

# Alternatively, upload as a draft and publish later in the GitHub UI
pnpm release:publish --draft
```

Publication checks that `VERSION`, `package.json`, both Cargo files and `tauri.conf.json` carry the same version, along with the clean source commit, checksums, the annotated tag, live remote branch/tag parity, and that Actions remains disabled. Remote prerequisites are checked before an automatic build and again afterward. `--dry-run` checks these prerequisites and reports whether artifacts will be reused or built; it never builds, changes local artifacts, or creates a release. `--draft` uses the same automatic build behavior. Publication refuses an existing release, including a draft, and never pushes refs or overwrites release assets. If an upload fails, inspect the release in GitHub before retrying; a partially uploaded draft may already exist. A draft created with `--draft` is published through GitHub, not by rerunning `release:publish`.

The app uses **ad-hoc signing and is not notarized**. The release notes state this as well. Downloads can therefore require macOS approval before opening; verify their source and checksum first, then clear the quarantine flag once as described in [Install a published release](#install-a-published-release). This local workflow does not configure Developer ID signing or notarization.

To inspect the cost-control setting:

```bash
gh api repos/channprj/wakenote/actions/permissions --jq .enabled
```

It should return `false`. The setting is managed under **Settings → Actions → General → Disable actions**; restoring hosted automation is a separate, explicit decision.

## Quick start

### First launch

A short tour opens the first time you start WakeNote. Until you finish or skip it, the window opens at every start; after that WakeNote starts in the menu bar. Choose English or Korean for the app, then try each main feature: speaking, dictation, meetings, and search. It also sets the theme and density, and its last step asks for permissions. **Continue** and the arrow keys move between steps, and **Skip** or **Escape** leaves. If WakeNote restarts before that, for example after you allow Screen Recording, the tour continues at the same step. Open the tour again with **Show tour** in **Settings › General**, or find **Show welcome tour** with **Command+K**.

To set up WakeNote:

1. Allow the Microphone permission in the last step of the tour or in **Settings › Audio**. If you skip this, macOS asks when you first choose **Start input**, and input starts once you allow it.
2. Select one Primary microphone. `System Default` can be combined with a distinct Secondary device. WakeNote prevents capturing the same physical device twice, including when the default input resolves to it. Speaker/app audio is configured separately under **System audio**. With it on, WakeNote records Google Meet and Zoom calls and YouTube by itself. A call includes your microphone and is saved in Meetings. The sidebar and Capture name the app while it is recorded, and **Stop recording** keeps it off until you choose **Resume** or close that app or tab. When the call window closes, recording ends once neither side has been heard for two minutes, so you can use another tab during a call.
3. With input running, stay quiet and choose **Calibrate** beside **Auto calibration**. WakeNote measures the room for 10 seconds and sets **Threshold** just above its noise. Then speak and check that the level crosses the threshold.
4. The notice on **Capture** names the folder for your recordings. Choose **Keep**, or pick another one with **Change…**. The folder is also under **Settings › Storage**.
5. Open **Settings › Transcription**. Tiny ASR is in use and ready. To use another model, go to **Choose a model**, then download one in **On this Mac** or choose a configured one in **Cloud**.
6. Return to **Capture**. With Recording and Transcription enabled, crossing the threshold creates a recording and queues it for transcription.

The initial defaults are `~/Documents/WakeNote`, Tiny ASR, Korean transcription, M4A at 96 kbps, and automatic live input on launch.

### Grant app-list permissions

Accessibility and Screen Recording use an app-list workflow. **Settings › Audio** shows a row for each permission that is missing. Press the button in that row, **Open System Settings** or **Allow Screen Recording**. WakeNote opens the matching Privacy & Security pane and places a small native shelf beside the System Settings window. Drag the WakeNote icon from the shelf into the open list, then enable its switch. macOS remains the authority that adds and grants the permission; WakeNote does not edit the TCC database.

The shelf follows System Settings and closes when the permission is granted, System Settings closes, or you close the helper. Microphone permission continues to use the standard macOS request prompt. The drag shelf is available only when WakeNote is running from an installed `.app` bundle; a direct development executable still opens the correct settings pane but cannot provide an application drag item.

### Workspace

| Screen | Use it for |
| --- | --- |
| Capture | Live microphone state, recording waveform, microphone and model choice, sensitivity, and the newest decoded phrases |
| Transcripts | Per-day capture history, text search in one day or all, source filter, newest/oldest ordering, pages, playback, selection, bundle Trash, transcribing again, export, and report creation |
| Meetings | Manual long-form recording, audio import, resumable transcription, a reader that follows playback, optional speaker labels, and a summary or detailed report of one meeting |
| Reports | Summary or detailed-report composition, progress, history, and rendered Markdown |
| Activity | Per-day queue status, an all-dates review of failures and warnings, audio import, retry, skip, safe running-job cancellation, transcribing again in bulk, and Trash actions |
| Webhooks | Webhook deliveries from the last 24 hours and retries |
| Settings | General, Audio, Transcription, Dictation, Dictionary, Subtitles, Storage, and Integrations |

**Search** at the top of the sidebar (**Command+K**) opens the command palette. It opens any page or setting, finds meetings by title and both meetings and transcripts by what was said on any day, and runs actions such as **New report**, **Record meeting**, and **Start input** or **Stop input**. Inside Settings, **Search settings** finds a section or an option by its name or by what it is about, in English or Korean, and jumps to it. You can also type what you want to do, such as `change microphone`.

The status at the bottom of the sidebar shows the recording state on every screen, with a button to start or stop input. Outside Capture it also shows the latest text.

To give the page the whole window, hide the sidebar with the button beside the window buttons or with **Control+Command+S**; the same button or keys bring it back. While it is hidden, the recording state and its button stand beside the window buttons. It stays hidden in Settings, at every window width, and the next time WakeNote opens. In a window narrower than 900 points the sidebar shows only icons, and its button is below the window buttons.

**Settings › General › Theme** offers **Light**, **Dark**, and **System**, which follows macOS.

**App language**, at the top of **Settings › General**, switches the whole app between English and Korean: its pages, menus, menu bar menu, dictation bubble, and messages. It applies at once. **System** follows the first language in the macOS settings and uses English when that is neither of the two. What you say, your transcripts and your reports keep their own language, which **Transcription language** and **Dictation language** set. Names in this guide are the English ones. macOS shows its own file dialogs and the items it adds to menus in the language of your Mac.

**Text size**, under **Appearance**, shows the whole window at 50 to 300% in steps of 10. Drag the slider, press the small or the large **A** beside it, or click the percentage to return to 100%. **Command++**, **Command+-**, and **Command+0** do the same on any screen, and so does the **View** menu. The default window has room for 300%. A narrower one shows the largest size that fits, says so in the setting, and grows when you widen it. Subtitles and the dictation bubble keep their own sizes. With **Increase contrast** turned on in the Accessibility settings of macOS, borders, fields, and quiet text become stronger.

**Density**, right below, switches between **Comfortable** and **Compact**. Compact tightens the margins, gaps, and controls of the whole window and gives each row of a list less height, so more of it shows at once. **Capture › Latest** then lists the newest 20 phrases instead of 5; **Command+K** finds it as **Use compact layout**.

Every list with checkboxes has **Select all** above it: Transcripts, Meetings, Reports, Activity, Webhooks, and the days in **New report**. It takes every row that matches the current search and filters, on all pages. In Webhooks it takes the rows of the page that can be retried. A dash in its box means that only some rows are selected; one click completes the selection and the next clears it.

### Capture lifecycle

The speech gate starts a chunk only after the input remains above Threshold for the **Start after speech of** duration. It closes only after the input remains below Threshold for **End after silence of**, while **Keep before the start**, **Silence added at the start**, and **Keep after the end** protect the edges. **Longest recording** splits continuous audio into bounded recordings. These timing values are under **Settings › Audio › Recording timing**.

With two configured microphones, **Microphone processing** offers three modes. **Keep separate** writes independent Primary and Secondary artifacts. **Blend both** is the default and writes one recording of everyone that either microphone hears. A wireless microphone delivers sound later than a wired one, so WakeNote lines the two up before it mixes them. Until it has heard enough speech for that, usually one to three seconds, it records the louder one, and again after an interruption. **Use the clearest** writes one recording from one microphone and stays with it until the other is clearly better for about half a second. A change of mode applies at once, also while you record: the recording in progress is saved and the next one uses the new mode. Every mode retains physical-device identity in metadata and transcript filters. Either slot may follow System Default, and both slots may name the same physical microphone. That device is opened and leveled once, and both slots use that capture.

**Recording**, **Transcription**, and **Pause all** in **Settings › General** are independent controls. You can retain audio without creating new transcription jobs, process an existing backlog without recording, or pause both.

Click the menu bar icon for the same controls without opening the window. The first line says what WakeNote is doing. Below it, **Recording**, **Transcription**, **Subtitles**, **Auto-type**, and **Dictation** each say **On** with a check mark or **Off** without one, and choosing one switches it. **Output Mode** names the [mode](#output-modes) Dictation writes in and lists the others. Below it, **Translate Dictation** names the language and switches [Dictation translation](#translation-and-enhanced-prompt), the same setting as in the window; switching it here while you record applies to that recording, once text processing is set up. **Copy Last Dictation** puts your last dictation on the clipboard, for when its text went to the wrong place, and the bubble confirms it. Next come the microphone, the model, and the threshold in use. **Pause All** becomes **Resume All** while everything is paused. **Cancel Transcription** stops the running transcription, reads **Cancel Dictation** while you dictate, and is dimmed when there is nothing to cancel.

**Command+H** hides the window, also while the Dock icon is hidden. Recording and Dictation continue, and subtitles and the dictation bubble still appear. Bring the window back with **Open WakeNote** in the menu bar menu or by opening the app again.

To watch the input without opening WakeNote, turn on **Settings › General › Show input level in menu bar**. While input is running, the Primary input level appears in dBFS beside the menu bar icon and refreshes about four times a second. The number always takes the width of a sign and three digits, so the menu bar does not shift as the level moves between two and three digits. It is off by default and unavailable while the menu bar icon is hidden. Two options below it refine the readout: **Show dB unit**, on by default, follows the number with dB; turn it off to show the number alone. **Color the level instead of the status dot**, off by default, hides the colored dot while the level shows and draws the number in the dot's color: green while recording, amber while transcribing, red for errors, and the usual text color otherwise. The dot returns whenever no level is shown, such as after input stops. To move the icon, hold Command and drag it along the menu bar; WakeNote keeps that position after relaunch.

### Output layout

The default save folder is `~/Documents/WakeNote`. WakeNote shows only what is in the current save folder. Changing the folder moves nothing: earlier recordings stay where they are, and choosing that folder again shows them.

```text
~/Documents/WakeNote/
├── 20260805/
│   ├── 260805-091530-mic-merged.m4a
│   ├── 260805-091530-mic-merged.json
│   ├── 260805-091530-mic-merged.txt
│   ├── 260805-092201.json
│   ├── 260805-092201.mp3
│   ├── 260805-092201.error.txt
│   └── all.json
├── uploaded/20260805/
├── meetings/<meeting-id>/
│   ├── audio.m4a
│   └── meeting.json
├── logs/2026/08/260805.log
└── reports/
```

| Artifact | Meaning |
| --- | --- |
| `*.m4a`, `*.mp3`, `*.wav` | Captured or copied audio. With **Settings › Storage › Don't keep audio files** on, a captured clip's audio is deleted once its transcript is saved; failed or flagged clips and imported files keep theirs |
| `*.json` beside a chunk | Model, device, timing, source, status, and provenance metadata |
| `*.txt` | Successful transcript |
| `*.error.txt` | Recoverable transcription error |
| `YYYYMMDD/all.json` | Derived transcript-day index; individual sidecars remain authoritative |
| `uploaded/YYYYMMDD/` | Audio imported into the normal transcription queue |
| `meetings/<id>/audio.m4a` | Durable audio created by manual Meeting recording; imported meeting audio keeps its original supported codec |
| `meetings/<id>/meeting.json` | Long-form meeting state, segments, progress, optional speaker turns, and the names given to speakers |
| `reports/*.md` and `*.json` | Persisted report body and metadata |
| `reports/.runs/*.json` | Active and terminal report-run state |
| `logs/YYYY/MM/YYMMDD.log` | Error and event lines, written only while **Settings › Storage › Diagnostic logs** is on |

WakeNote never overwrites an existing basename. A collision adds `-2`, then `-3`, and so on.

## Command reference

### Project commands

| Command | Purpose |
| --- | --- |
| `pnpm install` | Install locked JavaScript dependencies |
| `pnpm dev` | Run browser-only Vite UI with fixtures |
| `pnpm native:preflight` | Check the native build tools and fetch the Tiny ASR model files |
| `pnpm tauri dev` | Run the native app in development |
| `pnpm build` | Run TypeScript compilation and build the frontend bundle |
| `pnpm build release` | Build the release macOS app bundle |
| `pnpm build debug` | Build the debug macOS app bundle |
| `pnpm build install` | Build and install the release app |
| `pnpm build install open` | Build, install, and launch the release app |
| `pnpm dmg` | Build a release DMG |
| `pnpm dmg:debug` | Build a debug DMG |
| `pnpm dmg:downloads` | Build a release DMG and move it to `~/Downloads` |
| `pnpm release:build` | Build and verify a local DMG, checksum file and source manifest under `release/` |
| `pnpm release:build --dry-run` | Validate source/version prerequisites and show the local output path without building |
| `pnpm release:publish --dry-run` | Validate publication prerequisites and report build/reuse without building or publishing |
| `pnpm release:publish` | Reuse verified current artifacts or build first, then create a GitHub Release |
| `pnpm release:publish --draft` | Reuse verified current artifacts or build first, then upload a draft GitHub Release |
| `pnpm preview` | Preview the already-built frontend bundle |
| `pnpm test` | Run the complete frontend Vitest suite once |
| `pnpm exec tsc --noEmit` | Type-check without emitting files |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Run the default-feature Rust test suite |
| `cargo test --manifest-path src-tauri/Cargo.toml --all-features` | Run Rust tests including bundled sherpa-onnx integration |
| `cargo fmt --manifest-path src-tauri/Cargo.toml --check` | Check Rust formatting |

### Build options

`scripts/build.mjs` accepts these positional arguments and flags through `pnpm build`:

| Argument | Effect |
| --- | --- |
| `debug`, `--debug` | Use the Tauri debug profile |
| `release`, `--release` | Use the release profile; this is the default when packaging |
| `app` | Package the `.app` bundle |
| `dmg` | Package a DMG |
| `install` | Copy the built app into the installation directory |
| `open`, `--open`, `--launch` | Install and launch the app |
| `no-build`, `--no-build` | Install an already-built bundle |
| `--path <dir>` | Override the installation directory |
| `-h`, `--help`, `help` | Print build help |

Examples:

```bash
pnpm build release app
pnpm build debug install open
pnpm build --no-build --path "$HOME/Applications"
```

## Configuration

### Settings and private state

Use the Settings UI for normal configuration. The backend persists non-secret settings and queue state in Tauri's app-data directory for `com.chann.wakenote`, normally:

```text
~/Library/Application Support/com.chann.wakenote/
```

| File | Purpose |
| --- | --- |
| `settings.json` | Non-secret application settings |
| `transcription-queue.json` | Durable queue and Activity state |
| `dictionary.txt` | Human-editable shared Dictionary |
| `openrouter-secrets.json` | OpenRouter API key |
| `openai-secrets.json` | OpenAI API key |
| `soniox-secrets.json` | Soniox API key |
| `custom-endpoint-secrets.json` | Transcription endpoint URL, model, and optional API key |
| `chat-endpoint-secrets.json` | Chat endpoint URL, model, and optional API key |
| `list-visibility.json` | Hidden-item state without deleting source files |
| `transcription-costs.json` | Bounded provider usage and local estimates |

Do not put API keys in `settings.json`. The frontend receives only a configured/missing boolean for each provider, plus the URL and model of each saved endpoint.

### Capture defaults

Settings patches are clamped or normalized by the Rust backend.

| Setting | Default | Supported range or values |
| --- | --- | --- |
| App language | System | System / English / 한국어; menus and messages only |
| Recording | `on` | `on` / `off` |
| Transcription | `on` | `on` / `off` |
| Transcription language | `ko` | `auto`, `ko`, `en`, `ja`, `zh`, `es`, `fr`, `de` |
| Transcription language hints | English, Korean | Used by Soniox models, and by Tiny ASR when it detects the language. Select several languages in Settings › Transcription. Shared with Dictation; for Soniox, Meetings can override them per transcription. Clear all hints for automatic detection. |
| Transcripts translation language | Not set | Select a target language before turning on **Translate transcripts**. |
| Primary microphone | `System Default` | one available input |
| Secondary microphone | none | one input, including the same physical microphone as Primary |
| Microphone processing | Blend both | Blend both / Use the clearest / Keep separate |
| Threshold | `-40 dBFS` | `-90 … -10` |
| Voice-aware auto level | `on` | Local RNN speech detection, adaptive digital gain, and digital peak limiting |
| Primary / Secondary input volume | Current macOS value | `0 … 100%`; system-authoritative and not reset with recording defaults |
| Start after speech of | `200 ms` | `50 … 2,000 ms` |
| End after silence of | `1,000 ms` | `250 … 5,000 ms` |
| Keep before the start | `400 ms` | `0 … 1,500 ms` |
| Silence added at the start | `200 ms` | `0 … 2,000 ms` |
| Keep after the end | `400 ms` | `0 … 2,000 ms` |
| Shortest recording | `800 ms` | `100 … 5,000 ms` |
| Longest recording | `180 sec` | `10 … 900 sec` |
| Audio format | `m4a` | `m4a`, `mp3`, `wav` |
| Compressed bitrate | `96 kbps` | `64`, `96`, `128 kbps`; ignored for WAV |
| Save folder | `~/Documents/WakeNote` | user-selected directory |
| Model in use | `tiny-asr` | compatible ready model |
| Fallback model | `tiny-asr` | ready model that transcribes files, or none |
| Model folder | `~/Library/Application Support/WakeNote/models` | user-selected directory |
| Enable shared Dictionary | `on` | `on` / `off` |
| Hide low-confidence transcripts | `on` | `on` / `off` |
| Start input on launch | `on` | `on` / `off` |
| Show input level in menu bar | `off` | `on` / `off`; needs the menu bar icon |
| Show dB unit | `on` | `on` / `off`; while the menu bar level is on |
| Color the level instead of the status dot | `off` | `on` / `off`; while the menu bar level is on |
| Monitor input audio | `off` | `on` / `off`; Primary only |
| Auto-type transcripts into cursor | `off` | `on` / `off`; Primary or merged microphones only |
| Type final transcripts only | `off` | Auto-type always waits for the final text while **Transcript output mode** edits the text |
| Transcript output mode | `Keep as transcribed` | Any [output mode](#output-modes); edits final recordings and imported files |
| Output mode | `As spoken` | Any [output mode](#output-modes); rewrites dictated text before typing |
| Next mode shortcut | `Control+Option+M` | a key with modifiers, or none |
| Dictate with a shortcut | `off` | `on` / `off` |
| Hold-to-dictate shortcut | `Control+Shift` | a supported key, a key with modifiers, or modifiers alone |
| Toggle dictation shortcut | not set | optional separate shortcut; press to start, press again to finish |
| Dictation language | `auto` | same language set as archival transcription |
| Bubble position | top center | top/bottom × left/center/right |
| Bubble style | Translucent | Translucent / Opaque / Liquid Glass |
| Bubble background | black at `88%` | black/white, `0 … 100%` while Translucent |
| Bubble text outline | None, `#000000` | None / Thin / Thick, six-digit hex color |
| Show subtitles | `off` | `on` / `off` |
| Subtitle position | top center | top/bottom × left/center/right |
| Subtitle font size | `24 px` | `10 … 48 px` |
| Subtitle box style | Translucent | Translucent / Opaque / Liquid Glass |
| Subtitle background | black at `82%` | black/white, `0 … 100%` while Translucent |
| Subtitle text outline | `0 px`, `#000000` | `0 … 6 px`, six-digit hex color |
| Subtitle horizontal padding | `18 px` | `0 … 64 px` |
| Subtitle vertical padding | `14 px` | `0 … 64 px` |
| Subtitle border | `1 px`, `#ffffff` | `0 … 8 px`, six-digit hex color |
| Subtitle corner radius | `8 px` | `0 … 48 px` |
| Subtitle maximum width | `720 px` | `0 … 1,600 px` |
| Subtitle height | `58 … 1,000 px` | minimum/maximum `0 … 1,200 px`; normalized so minimum ≤ maximum |
| Minimum subtitle duration | `5 sec` | `1 … 10 sec` |
| Subtitle animation | fade | instant / fade / dissolve |
| Theme | dark | light / dark / system |
| Text size | `100%` | 50–300% |
| Density | comfortable | comfortable / compact |
| Text processing, summary, and detailed report providers | OpenRouter | OpenRouter or Chat server, selected independently |
| OpenRouter report model | `deepseek/deepseek-v4.1-flash-1214` | provider model ID |
| Maximum report passes | `3` | `1 … 30` |

### Model capabilities

The model picker filters by context. A model that is valid for a saved file is not automatically valid for realtime preview or diarization.

| WakeNote model | Runtime | Selectable contexts | Setup |
| --- | --- | --- | --- |
| Tiny ASR | built-in engine on the CPU | File, Dictation, Meeting | Included in the app |
| Whisper Small / Medium / Turbo / Large | `whisper-rs` with Metal on macOS | File, Dictation, Meeting | **Download** in Transcription |
| Parakeet TDT 0.6B V3 | bundled sherpa-onnx | File, Dictation, Meeting | **Download** in Transcription |
| SenseVoice Small | bundled sherpa-onnx | File, Dictation, Meeting | **Download** in Transcription |
| Nemotron 3.5 ASR Streaming 0.6B | bundled sherpa-onnx | File, Realtime, Dictation, Meeting | **Download** in Transcription |
| Qwen3-ASR 0.6B / 1.7B | isolated Transformers runtime | File, Dictation, Meeting | **Download** in Transcription, which also sets up the runtime |
| OpenRouter · Qwen3 ASR Flash | `qwen/qwen3-asr-flash-2026-02-10` | File, Dictation, Meeting | OpenRouter key |
| OpenAI · GPT Transcribe | `gpt-transcribe` | File, Realtime, Dictation, Meeting | OpenAI key |
| OpenAI · GPT Live Transcribe | `gpt-live-transcribe` | Realtime, Dictation | OpenAI key; streaming required |
| OpenAI · GPT-4o Transcribe Diarize | `gpt-4o-transcribe-diarize` | File, Meeting | OpenAI key; supports speaker labels |
| Soniox · Async V6 | `stt-async-v6` | File, Dictation, Meeting | Soniox key; supports speaker labels |
| Soniox · Real-time V6 | `stt-rt-v6` | Realtime, Dictation | Soniox key; streaming required |
| OpenAI-compatible speech server | the model name you enter | File, Dictation, Meeting | Base URL and model in Integrations |

Tiny ASR ships inside the app: there is nothing to download, it works offline, and the audio stays on your Mac. It is the default model for recordings, and Dictation and Meetings follow that choice until you give them a model of their own. It transcribes Korean, English, Japanese, Chinese, Spanish, Vietnamese, French, and German. Each recording is recognized in one language. With automatic detection, the first 30 seconds of speech decide which one, and when the detector is unsure, it chooses among the **Transcription language hints**. For a word too short to tell, it tries the two likeliest of them. Tiny ASR can be the **Auto-type model**, and it writes the live text while someone speaks when the model in use cannot.

On an Apple silicon Mac, Tiny ASR had a 5.4% character error rate (13.7% word error rate) on Korean FLEURS test clips and an 8.3% word error rate on English ones, and transcribed an hour of speech in under a minute.

Plain `cargo test` leaves the optional `asr-sherpa` feature disabled to keep local Rust iteration lighter, and does not fetch the Tiny ASR models. The repository packaging path enables and bundles `asr-sherpa` automatically.

### Fallback model

**Fallback model**, under **Settings › Transcription › Model in use**, names the model that takes over when the chosen one cannot transcribe: the server is unreachable, the provider returns an error, a rate or billing limit is reached, the API key is missing, or a local model is not downloaded or does not load. It covers recordings, Dictation, and meetings. The default is **Tiny ASR**, and **None, show the error** turns it off. It does not take over for unreadable audio, silence, or cancelled work.

- A local model never falls back to a cloud model.
- A cloud fallback must use another provider than the chosen model, because one account usually fails for all of its models.
- For a meeting with **Speaker labels** on, only a model that labels speakers too takes over.
- A queued recording whose own model is being downloaded waits for it.
- A waiting recording follows the fallback as it is set when its turn comes.

The list offers the ready models that transcribe files. Each job checks the choice against the model that runs it, so the same fallback can apply to one job and not to another. When it cannot take over for the model in use, or for a cloud model that Dictation or Meetings uses, a note under the row says why, with a **Set up** button if its key or server is missing.

Activity shows a job the fallback transcribed as, for example, **Tiny ASR, in place of** the chosen model, and the meeting reader shows the chosen model followed by **or Tiny ASR where it failed**. The app also shows a notice with the reason, at most once an hour per model. Transcript metadata stores the requested, effective, and fallback model IDs. If the fallback fails too, the error names it.

### Cloud credentials and network behavior

Add or remove keys in **Settings › Integrations › AI providers**:

| Provider | Used for |
| --- | --- |
| OpenRouter | Qwen3 ASR Flash, text processing, summaries, and detailed reports |
| OpenAI-compatible chat server | Text processing, summaries, and detailed reports |
| OpenAI | GPT file, realtime, and diarization transcription |
| Soniox | Async V6 and Real-time V6 transcription |
| OpenAI-compatible speech server | File, Dictation, and Meeting transcription on a server you choose |

Selecting a cloud transcription model sends audio and supported context to that provider. Connectivity, retention, rate limits, privacy, and billing follow the provider account. When a cloud model fails, the [fallback model](#fallback-model) takes over; without one, the error stays on the job. Audio goes to a second cloud provider only if you choose it as the fallback.

### OpenAI-compatible endpoint

Use this to transcribe on your own server, or on any service that implements OpenAI's `POST /v1/audio/transcriptions`.

1. Open **Settings › Integrations › AI providers** and choose **Set up** beside **OpenAI-compatible speech server**.
2. Enter the **Base URL**, such as `https://api.example.com/v1`. Include the version path. A pasted URL that ends in `/audio/transcriptions` is shortened to the base URL. `http://` is accepted for servers on your own network, but it sends the audio and key unencrypted.
3. Enter the **Model** name exactly as the server expects it.
4. Enter the **API key** if the server needs one, then choose **Save server**. Saving does not contact the server.
5. Choose **Use for transcription** in the same row. The server is also under **Settings › Transcription › Cloud** by the same name.

When you edit a saved endpoint, a blank API key keeps the saved key only if the scheme, host, and port stay the same. Pointing the endpoint at a different server clears the key, so enter the new server's key when you change the URL. To remove only the key, choose **Remove server…** and save the server again without one.

WakeNote sends each audio file, or each section of a long meeting, as a `multipart/form-data` request to `{Base URL}/audio/transcriptions`:

| Part | Value |
| --- | --- |
| `Authorization` header | `Bearer <API key>`; omitted when no key is saved |
| `Content-Length` header | Always sent; the upload is not chunked |
| `file` | The recorded audio |
| `model` | The model name you entered |
| `language` | The selected language code; omitted for automatic detection |

The server must answer with JSON that contains a `text` field. WakeNote waits up to 10 minutes for each request.

The endpoint handles transcription only. It does not support realtime preview, streaming, or speaker labels. Text processing and reports use the providers selected under **Integrations**. Dictionary terms are not sent to the server, but WakeNote still applies Dictionary correction to the returned text. Its requests appear as **Not priced** in **Cloud usage**. It can also be the [fallback model](#fallback-model) for another cloud provider. If it forwards to that provider, such as OpenAI, it shares the account's limits and fails along with it.

### OpenAI-compatible chat server

You can register one chat model separately from the audio transcription endpoint. For example, use a local model for dictation and summaries while keeping detailed reports on OpenRouter.

1. Open **Settings › Integrations › AI providers** and choose **Set up** beside **OpenAI-compatible chat server**.
2. Enter **Base URL** (for example, `https://api.example.com/v1`) and the exact **Model** ID. Include the version or gateway path. You can also paste the full URL ending in `/chat/completions`. Keep credentials, query strings, and fragments out of the URL.
3. Enter the **API key** if required and choose **Save server**. This stores the configuration without sending a test request.
4. In the same settings page, choose **Chat server** for each task that should use this model. The default for all three is **OpenRouter**.

| Control | Applies to |
| --- | --- |
| **Text processing › Text processing provider** | Automatic editing of transcriptions and dictation, Enhanced Prompt, and translation in Dictation, Transcripts, and Subtitles |
| **Reports › Summary provider** | Summaries from Reports, Transcripts, or Meetings |
| **Reports › Detailed report provider** | Detailed reports from Reports, Transcripts, or Meetings |

The selected chat server receives text and instructions through `POST {Base URL}/chat/completions`. It must return text in `choices[0].message.content`. Reports also send drafts for evaluation and may send feedback for revision. The model must be able to return a JSON evaluation with a boolean `success` and a string `feedback`. The report history records the model used.

Use HTTPS for remote servers. Plain HTTP exposes the text and key in transit. WakeNote sends a Bearer header only when a key is saved and refuses redirects. A blank key keeps the saved key on the same scheme, host, and port. Changing any of those drops the old key. To remove a key, choose **Remove server…** and save the chat server again without one.

Removing the chat server leaves its selections in place. Those tasks stay unavailable until you save another server or select **OpenRouter** and configure its key. A retry uses the current provider for that report type.

### Transcription API usage and cost

**Settings › Transcription › Cloud usage** shows the estimated cost of today, this
week, and this month. Choose **View usage** there for the **Cloud usage** page.
Pick a period, from **Last 7 days** to **Last year** or **Custom dates**, then a
model or all models of one provider, and group the result by **Day**, **Week**, or
**Month**. Weeks start on Monday in this Mac's time zone; a period can span up to
732 days.

One chart switches between **Cost**, stacked by provider, **Running total**, and
**Audio**. The **By model** table shows requests, audio time, cost per audio hour,
and estimated cost. **Daily values** (or weekly, monthly) below it holds the exact
numbers behind the chart.

**Include Soniox reference estimates**, under **Estimate options**, starts on. It
estimates missing Soniox prices from saved duration using the published approximate
equivalents of $0.10/hour for async and $0.12/hour for realtime, checked November
21, 2026. Soniox bills by tokens, so these are comparison estimates rather than
invoices. Turn it off to match the recorded-only costs in Settings. Original usage
records are never rewritten. Unsupported or missing prices remain **Not priced**,
and a total that lacks some prices says how many requests are **without a price**.
Cost per audio hour is omitted when a model still contains unpriced requests.

WakeNote retains up to 10,000 local usage records. The page warns when the selected
period reaches the oldest day of a full ledger. Other applications, unrecorded
failures and charges without usage records are excluded.

### Shared Dictionary

When a name or term comes out wrong, right-click the word in **Transcripts** and choose **Correct a word…**. The dialog opens with that word under **Heard as** and asks for the **Correct spelling**. The menu button of the row, and the one of an open meeting, do the same with a word you selected, and **Command+K** finds **Correct a word…** from any page. If the Dictionary has that spelling already, the heard form is added to it. The correction applies to what WakeNote transcribes from now on, in dictation, transcripts, meetings and subtitles; text you already have stays as it is. When the Dictionary is off, the dialog says so and offers **Save and turn on**.

All entries are in **Settings › Dictionary**, where **Add entry** adds one and a click on an entry changes it or turns it off. To edit `dictionary.txt` directly, open **Edit as a text file** there and choose **Open dictionary.txt**; saved changes load by themselves. In the file, the correct spelling comes first and the heard forms are its aliases. The text format is:

```text
# Canonical term = aliases
WakeNote = wake note, 웨이크 노트
Qwen3-ASR = qwen 3 asr
Soniox
```

Blank lines and `#` comments are ignored. The file accepts at most 1 MiB and 1,000 active lines. A malformed edit reports the line and keeps the last valid Dictionary active.

WakeNote sends canonical terms as native provider context where supported, then performs deterministic alias-to-canonical correction before saving, captioning, or typing. ASCII aliases match case-insensitively at alphanumeric boundaries; non-ASCII aliases match exactly. There is no fuzzy replacement.

### Subtitle presentation

Turn on **Settings › Subtitles › Show subtitles** and choose any top/bottom × left/center/right **Subtitle position**. Corner positions use a smaller display-edge margin than the recording waveform, while the centered positions keep their existing anchor.

**Subtitle box style** sets what the text sits on. **Translucent** lets the screen show through as far as **Subtitle background opacity** says, **Opaque** hides it, and **Liquid Glass** is the glass of macOS, which bends and blurs what is behind it. Where macOS has no Liquid Glass, a blur takes its place. The glass is tinted black or white after **Subtitle background** so the text stays readable, and the opacity has no effect on it. **Subtitle text outline** draws a line around each letter in the color of **Subtitle outline color**; it helps most when the box is nearly clear. It is never wider than a quarter of the font size, so that lines do not cover each other. Changing the background to black or white also sets the text to the opposite color and the outline to the same color as the background.

Padding, border width/color/radius, maximum width, and minimum/maximum height are numeric pixel settings. Short subtitles remain content-sized; long subtitles never grow beyond the configured maximum width. **Reset subtitle style**, at the end of **Style**, restores size, box style, colors, opacity, outline, animation, and the layout and border values. The backend balances long lines from the current full caption, softly preferring sentence endings when the visual result is otherwise similar. The same explicit lines size the native window and render in the web content. Unbreakable URLs and long tokens remain intact and may wrap anywhere only as an overflow safeguard.

The example at the top of the page follows each change, and changing a presentation option also shows the real overlay as a preview. **Show on screen** repeats that preview. Each edit restarts the preview for at least the configured 1–10 second minimum. Longer live, dictation, and preview text stays visible for its estimated reading time, capped at 30 seconds. All caption sources share the same generation-safe expiry, so an older timer cannot hide newer text and a final subtitle does not remain on screen indefinitely.

### History navigation and Trash

**Transcripts** and **Activity** open newest-first and can switch to oldest-first. Both navigate one local calendar day at a time. In Transcripts, **Today** at the top returns to today whenever another day or week is shown, and **More day actions** holds **Order** and **Per page**, which is 50 rows unless you choose 30, 100, or 200. Changing the day, source, order, or page size returns to the first page and clears the selection. Rows keep their place while new sentences arrive: the first page always begins with the newest one, and what you are reading, a selection, or an open menu does not move. At the top of the list, new rows push the others down, but they wait while the pointer or the keyboard is on a button of a row. **Transcripts**, **Activity**, **Webhooks**, **Meetings**, and **Reports** open again where you left them until WakeNote quits; click the page's name in the sidebar once more to go back to the list of meetings or reports.

To select transcripts, click anywhere on a row, also on its text; click again to clear it. **Shift**-click takes every row since the last one, and dragging down the times in the margin takes each row you pass. Dragging over text, or a double click on a word, still selects the words themselves and leaves the row as it is. **Select all** above the list, or **Command+A**, takes every transcript of the day that the source filter shows, on every page. **Escape** clears the selection.

**Find in this day** (**Command+F**) searches the text of the open day. **Enter** goes to the next match and **Escape** to the row of the current one, where **Tab** reaches its checkbox, **Play**, and **Copy**; **Escape** once more ends the search. The row below the field names the other days whose transcripts have the same words, with the number of matches; choose one to open it at the first match.

To search every day at once, press **Command+K** and type what was said. It lists the 5 newest meetings and the 12 newest transcripts, and **Show all** opens Meetings or Transcripts with the same words. A meeting shows the day and the words around the match, and opens at that place. Both search the transcripts that are on this Mac, without hidden ones. Transcripts that iCloud has removed from it are not downloaded for a search; when there are any, the result says how many were not searched.

Activity's **Needs attention** tab, and **Warnings and errors** and **Resolved** under **Filters › Status**, review outcomes rather than one day's work, so they gather every match across all dates and hide the date picker. Canceled and skipped jobs do not count as needing attention. Rows keep a day heading. **Select all** above the list takes every match across dates and pages, and **Move to Trash** acts on that whole selection.

Playing a recording in Transcripts, Activity, or Meetings opens a player at the bottom of the page. Click its waveform to seek, or use its buttons to skip 5 seconds back or forward, change the speed from 0.75× to 2×, and mute.

Selected Transcript rows can be moved to Trash together. WakeNote stages every exact-stem audio, `.txt`, `.json`, and `.error.txt` sibling, rolls the bundle back if a move fails, then refreshes that day's `all.json`. Activity uses the same bundle transaction. Cancelling a running Activity job is idempotent and suppresses late partial/final writes; deleting one requests cancellation and waits for its worker to exit before moving the bundle and removing the queue record. Trash remains recoverable through macOS Finder. Meetings move as whole folders; see [Import and transcribe a meeting](#import-and-transcribe-a-meeting).

### Shortcut dictation

Turn on **Settings › Dictation › Dictate with a shortcut**, choose a **Dictation model** and **Dictation language**, then keep the cursor in the destination application:

1. Use **Hold-to-dictate shortcut** (default **Control+Shift**) to record while holding the keys; release to stop and transcribe.
2. Alternatively, set **Toggle dictation shortcut**. Press it once to start recording, release the keys while speaking, then press it again to stop and transcribe.
3. WakeNote saves the dictation and types non-empty final text at the focused cursor. Choose an [output mode](#output-modes) to have it rewritten first.

To cancel, press **Escape**, also from the app you dictate into and while you still hold the shortcut. Nothing is typed. While an earlier dictation is still being transcribed, this cancels only the last one; press Escape again for the earlier one. When you had spoken for 30 seconds or more, the recording is not lost: the bubble says "Canceled · kept in Activity", and **Retry** there transcribes it into **Transcripts**. Until you do, it is not transcribed or sent anywhere. WakeNote does not keep it when **Don't keep audio files** is on. A shorter recording is dropped, or stays in your save folder without a transcript if transcription had already started. If you cancel while the text is being rewritten or translated, what you said is already saved in **Transcripts**. Until the text is typed, WakeNote takes Escape for this, so the other app does not receive it; before and after a dictation, Escape works as usual. **Cancel Dictation** in the menu bar does the same. A shortcut that you set with Escape in it keeps its own action, and while you hold a shortcut with both **Option** and **Command**, let go before you press Escape, because Option+Command+Escape opens Force Quit.

Choose **Change** (or **Set**) beside a shortcut and press the desired keys. A combination of modifiers alone is saved when you release it; **Escape** cancels. A letter, digit, **Space**, arrow, or another key used for typing needs **Control**, **Option**, or **Command** with it, because the shortcut takes that key away from every app. Function keys, **Home**, **End**, **Page Up**, and **Page Down** work alone. The two dictation shortcuts, the enabled Enhanced Prompt shortcut, and the [mode shortcuts](#output-modes) must not overlap, except that the Enhanced Prompt shortcut can be the hold shortcut plus one main key. **Reset** returns the hold shortcut to its default, and **Clear** removes the optional toggle shortcut. Updating WakeNote keeps the shortcuts you saved. A modifier-only shortcut such as Control+Shift starts recording as soon as those keys are held, including when they begin another shortcut such as Control+Shift+T; choose a key chord instead if that gets in the way.

Dictation uses the Primary and optional Secondary microphones selected in **Settings › Audio** and automatically selects the cleanest signal. Its stream is independent from voice-activated archival capture. VOR keeps recording during Dictation, but overlapping VOR chunks stay audio-only and skip transcription to avoid saving the same speech twice. Each Dictation attempt is stored with a `dictation` source label. Very quiet or empty output is not typed, and recording stops automatically after ten minutes: during the last minute the bubble counts down, such as "0:59 left", and what you said until then is typed. If you press the toggle shortcut just after that to finish, nothing else happens. You do not have to wait for the text: press the shortcut while it is still transcribed or rewritten to speak the next one. Both texts are typed in the order you said them, the first one as soon as you let go of a hold shortcut. A third dictation has to wait until one of the two is done. **Copy result to clipboard** keeps the inserted result by default; turn it off to restore the previous clipboard after insertion.

A feedback bubble shows dictation progress even when subtitles are off. It appears at the top center; **Settings › Dictation › Bubble position** moves it, and **Bubble appearance** below it has the same box styles and text outline as the [subtitles](#subtitle-presentation), set apart from theirs. While recording and rewriting it also names the output mode, unless that is **As spoken** or, while rewriting, **Clean up**, and the language when **Translate dictation** is on, such as "Business, to English". When three seconds pass without any sound at all, for example because a headset is muted, the bubble says "No sound" with the name of the microphone until it hears something; a quiet room does not count. If a dictation fails, the bubble gives a short reason for a few seconds, such as "Microphone not connected" or "No connection to the provider", and the app window has the full message. When you have already spoken the next one, the bubble waits for that and begins with "Earlier dictation". A recording that could not be transcribed waits in **Activity** as a failed job; **Retry** there puts its text in **Transcripts** and types nothing. You can start the next dictation right away. Microphone permission is required for capture; Accessibility permission is required for focused-cursor typing.

### Recent dictations

**Settings › Dictation › Recent dictations** shows the five latest dictations across dates as they were typed. When an output mode or a translation changed the words, the entry names the mode and the language. Its copy button copies the typed text; for the latest one, so do **Copy last dictation** in the command palette (**Command+K**) and **Copy Last Dictation** in the menu bar menu. Click an entry to read it in full; for changed words, **You said** below it shows the original with its own copy button. Hidden transcripts are excluded.

The arrow button of an entry opens its date in **Transcripts** with the dictation filter selected. **View all** opens the same daily browser at the latest result. You can also choose **Dictations** in the source menu on the **Transcripts** page. The filter stays selected while changing dates or switching visible/hidden records, including days with no dictations. Choose **All sources** to show other captures again.

### Live transcription webhook

Use **Settings › Integrations › Webhook** to send newly finalized live transcript
chunks to one HTTP(S) endpoint. Enter the **Endpoint URL**, choose **Text only** or
**JSON** as the **Payload format**, and turn on **Enable webhook**. Changes save
automatically. URL edits save after a 700ms
pause; successive settings writes are spaced at least one second apart. JSON shares the saved
recording metadata format; neither mode uploads audio. The feature starts off,
does not send test requests on save, and never automatically replays past transcripts.
The status indicates pending, saving, saved, or failed changes. Failed edits stay
available with **Retry saving**. Valid pending edits are queued when leaving the page.

Delivery runs in the background with a 15-second timeout per attempt and up to
three retries after 1, 2, and 4 seconds. Up to four requests can be sent at once
across new deliveries and all retries; additional requests wait in the queue.
HTTPS is recommended. Delivery may fail,
arrive out of order, or be duplicated; receivers can deduplicate using
`X-Transcription-Event-Id`. Disabling or changing the endpoint/format cancels
unfinished deliveries.

Open **Webhooks**, below **Activity**, to review the last 24 hours of delivery
results. The tabs **All**, **Failed**, **In progress**, **Delivered**, and
**Canceled** show their counts, with 50 requests per page. Each request shows its
time, a one-line transcription preview, and the result. Click a row for the full
text with its original line breaks, the response, attempts, creation time,
destination, format, and event ID. JSON requests also show the saved
**Request body**, with a copy button.

**Retry** sends one failed request again. In the **Failed** tab, **Retry all** sends
every failed request on the current page. You can also select several requests on
the page and retry them together.
Retries preserve the original request content and event ID; enable the webhook with
the original endpoint and format before retrying.

**Automatically delete old webhook history**, in the same Webhook settings,
defaults to on and removes history and saved request content after 24 hours.
Turn it off to retain older records locally. Results at least 24 hours
old are always hidden and cannot be retried; manual retry does not reset their
age. Changing automatic deletion does not interrupt delivery.

### Realtime auto-type

Turn on **Settings › Dictation › Auto-type transcripts into cursor** to type microphone transcripts at the focused cursor. Imports, system/app audio, and a separate Secondary stream never type into the cursor. Dictation temporarily suppresses auto-type to avoid duplicate input, and starting it skips phrases that are still waiting to be typed; they stay in Transcripts. Keep the destination focused and grant Accessibility permission before enabling auto-type.

By default, auto-type streams partial results: it appends the stable shared prefix of successive partials, then the remaining final text. To keep that fast, microphone chunks roll over within five seconds, release after at most 750 ms, skip the pre-roll overlap between chunks, and are transcribed with the **Auto-type model**: Tiny ASR, an installed Whisper model, or a configured compatible realtime cloud model, where the default follows the transcription model. These limits also apply to the saved recordings, so **Capture › Latest** can show different text than the same speech produces with auto-type off. Actual latency depends on the selected model and provider. WakeNote does not backspace over text already inserted. If a model revises that prefix or native typing fails, an error is shown and the corrected source remains available in Activity/Transcripts.

Turn on **Type final transcripts only** to type exactly the final text that **Capture › Latest** shows. Partial results are not typed, and Capture keeps its usual chunk length, release, pre-roll overlap, and transcription model, so recordings and transcripts match auto-type off and the **Auto-type model** is not used. Each chunk's final text is typed once, in recording order: a later chunk waits until the earlier chunk's text is typed, or until its transcription fails, is cancelled, or comes back empty. Typing starts only after a chunk is transcribed, so long chunks take longer to appear. If typing fails, an error is shown and phrases still waiting are skipped; every transcript stays in Transcripts.

### Output modes

An output mode is a set of instructions for rewriting what was said. In **Settings › Integrations › Text processing**, choose **OpenRouter** or a [Chat server](#openai-compatible-chat-server) as the **Text processing provider** that does the rewriting. Dictation and transcripts each have their own mode, so switching one leaves the other alone.

- **Output mode**, in **Settings › Dictation**, rewrites dictated text before typing it or copying it to the clipboard. **Transcripts**, search, and reports keep the original; [Recent dictations](#recent-dictations) shows both. The recording's `.json` file holds the typed text with the names of the mode and the language in `typed`, until the recording is transcribed again.
- **Transcript output mode**, in **Settings › Transcription**, names the current mode; click it to unfold every mode with its example and pick one. It edits the final text of each recording or imported file before saving it to `.txt`. When a recording has a WakeNote `.json` file, it also stores the text before editing in `original_transcript_text` if the model changed it. Imports without this metadata keep the source audio but have no separate copy of the original text. Auto-type waits for the final result.

A fresh install uses **As spoken** and **Keep as transcribed**, which call no model. Existing transcripts stay as they are.

| Mode | Result |
| --- | --- |
| **As spoken** | Your words, unchanged. |
| **Clean up** | Your own words without fillers and repetition. Sentence endings stay as you said them, so 반말 stays 반말. |
| **Business** | A courteous message to a client or a senior, in 합니다체 for Korean. |
| **Casual** | A relaxed message to a colleague, in 해요체 for Korean. |
| **Friend** | A warm chat message to a friend, in 반말 for Korean. |
| **Prompt** | An instruction for an AI assistant. |
| **Writing** | Connected prose in paragraphs, keeping your voice and point of view. |
| **Concise** | The main points, kept short. |
| **Unslop** | Plain wording without padded, machine-like phrasing. |
| **Robot** | A clipped status report. |

**Switch while you work.** Press **Control+Option+M** in any app to select the next mode in the list; the bubble names it. To jump straight to one mode, open its **⋯** menu, choose **Edit…**, and set **Mode shortcut**. The shortcuts work while **Dictate with a shortcut** is on. A mode chosen this way or in the menu bar while you are recording applies to that recording; one chosen in Settings applies to the next. Once transcription has started, it applies to the next one. With a hold shortcut made of modifiers alone, such as the default Control+Shift, pressing a mode shortcut ends the recording instead, so switch before you speak or record with the **Toggle dictation shortcut**. Mode shortcuts need a main key, and if a dictation shortcut you choose needs Control+Option+M, that default is cleared.

**Make a mode your own.** **Edit…** opens a mode's instructions, and **Reset to default** brings the original back. **Add mode** creates one from your own instructions, such as "Rewrite the text as short meeting notes." The **⋯** menu also duplicates a mode, moves it up or down, and deletes one you added. Whatever the instructions say, WakeNote tells the model to treat your words as text to rewrite rather than answer, and to keep names, code, numbers, and the languages you mixed. Instructions that name a language, such as "Write in English", decide the language, so one mode can write in another language while the rest keep yours.

**Natural wording** is off by default. Turn it on to simplify stiff phrases and remove unnecessary introductions and closing summaries. It applies to every mode except **As spoken** and **Clean up**, which keep your wording, in dictation and in **Transcript output mode**. When **Translate dictation** is on as well, WakeNote combines the instructions in one request, and the translation language takes priority for dictation only.

**Try a mode** lets you test a mode without enabling shortcuts or recording audio. Pick the mode, enter **Sample text**, then select **Run preview**. WakeNote applies the shared Dictionary and sends the corrected sample to the model shown in the panel. It displays the result without typing it, copying it to the clipboard or adding a transcript. **Cancel preview** stops the request.

**What leaves your Mac.** Manual previews, translation, and every mode except **As spoken** send text to your **Text processing provider**, even if speech recognition runs locally. The request includes the instructions of the mode and can include a list of fixed spellings found in the corrected text. Unrelated Dictionary entries and alias lists stay out of the request. Provider charges may apply. OpenRouter may receive a second request if it rejects the option to disable reasoning.

**If editing fails.** WakeNote rejects responses marked as truncated, filtered or interrupted by a provider error. If editing fails or takes more than 45 seconds, WakeNote saves the original transcription or types the original dictation. A failed translation or a failed Enhanced Prompt shortcut types nothing. The bubble says so, the app window gives the reason, and what you said is in **Transcripts**. Press **Escape** during editing to cancel without typing.

Translation and the Enhanced Prompt shortcut work with any mode, including **As spoken**. The shortcut always writes a prompt. Modes skip partial results and Subtitles.

### Translation and Enhanced Prompt

Choose the **Text processing provider** under **Settings › Integrations › Text processing**. For OpenRouter, save its API key and optionally enter a **Text processing model** ID. Leaving it blank uses the OpenRouter report model. For **Chat server**, [save a chat model](#openai-compatible-chat-server). These features are off by default. Enabling them can send text off your device even when transcription runs locally.

- **Subtitles:** turn on **Translate subtitles** and choose **Subtitles translation language** in Settings › Subtitles. Original captions appear while translation is pending or unavailable. Requests are coalesced and stale results discarded; a completed translated caption receives its normal reading time.
- **Transcripts:** choose **Transcripts translation language** in Settings › Transcription, then turn on **Translate transcripts** for automatic translation of displayed rows. The target defaults to **Not set**; choosing **Not set** again turns translation off and cancels pending requests. Existing saved targets are preserved. Translation is shown separately with its own copy/retry controls. Audio and original transcript files are never replaced; translations are cached only for the current app session.
- **Dictation:** turn on **Translate dictation** in Settings › Dictation, or **Translate Dictation** in the menu bar menu. WakeNote types the translation at the cursor and applies the output mode too. If translation fails, WakeNote keeps the original transcript and types nothing.
- **Enhanced Prompt:** turn on **Use the Enhanced Prompt shortcut** in Settings › Dictation and hold its separate shortcut (default **Control+Option+Space**) while speaking. Release to rewrite the draft as a usable prompt without executing it. The prompt is written in the language you speak. Normal Dictation keeps its own shortcut and behavior. It can also be the hold shortcut plus one main key, such as **Control+Shift+Space** when you hold **Control+Shift** to dictate: press **Space** while you dictate, and that dictation becomes a prompt. Other overlapping shortcuts are rejected. If Dictation translation is enabled, the enhanced prompt uses that target language too.

The shortcut uses the instructions of the **Prompt** mode, which **Edit instructions** opens. They keep short requests brief and group longer ones only when useful. For a spoken request to send someone a message, they ask the assistant to draft that message. Native automation can use `enhanced_dictation_event` with a `pressed` boolean, while `transform_text` and `cancel_text_transform` expose cancellable text processing.

### Editing prompts and settings

Prompt editors keep a local draft. **Save** persists the complete value; **Cancel** restores the saved value; **Reset to default** loads the default into the draft for review before saving. Background refreshes do not overwrite an unsaved draft, and failed saves retain it with an error. API keys and Dictionary dialogs also retain failed drafts. Sliders persist on release; numeric fields persist on blur/Enter and cancel with Escape.

### Reports

Choose **Summary provider** and **Detailed report provider** independently under **Settings › Integrations › Reports**. The selected model handles drafting, evaluation, and revisions. **Report settings**, the button beside **Refresh** on **Reports**, opens these settings. Start from **Reports › New report**, pick **Summary** or **Detailed report** and the days to cover, then choose **Write summary** or **Write report**. You can also open the menu of a transcript or of a whole day in **Transcripts** and choose **Summarize** or **Create detailed report**. When a run started there finishes, a notice links to the result with **Open summary** or **Open report**. The days in **New report** hold transcripts only; for a meeting, choose **Summarize** [in the meeting itself](#import-and-transcribe-a-meeting).

- Summary produces a concise Markdown structure with key points, decisions, actions, and open questions.
- Detailed report adds context, chronology, risks, and evidence notes, with grading/refinement up to **Maximum report passes**.
- Reports are written one at a time, and you can start more while one is being written. The others are marked **Waiting** and start in order, each with the provider and model chosen at that moment. **Cancel** takes one out of the line or stops the one being written; **Run again** repeats a finished, failed, or cancelled one.
- Quitting WakeNote ends the report being written and the ones that wait. They are then listed as failed, and **Run again** starts them over.
- When a report ends while you are on another page, a message says so and **Open** leads to it.
- In an open report, **Find in report** (**Command+F**) searches the text and **Escape** returns to the list. On the list, **Command+F** goes to the search field.
- Report Markdown and metadata remain in `reports/` inside the save folder. Hiding a report changes list visibility and does not delete files.

The templates under **Settings › Integrations › Prompts** support `{{transcripts}}`, `{{date_range}}`, and `{{selected_count}}`.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `WAKENOTE_INSTALL_PATH` | Default app installation directory for the build script |
| `WAKENOTE_QWEN3_ASR_UV` | Explicit `uv` executable for Qwen setup |
| `WAKENOTE_QWEN3_ASR_PYTHON` | Explicit Python executable for Qwen setup |

Advanced external-command models receive runtime variables from WakeNote rather than reading global configuration. See the example below.

## Examples

### Develop the workspace without rebuilding Rust

```bash
pnpm dev
```

The browser fixture includes captures, reports, runs, queue outcomes, and installed models so the main UI is populated. It does not exercise native behavior.

### Keep two microphone identities separate

1. Select Primary and Secondary devices in **Settings › Audio**. Either slot may follow **System Default**, and the same physical microphone may fill both slots.
2. Choose **Keep separate** under **Microphone processing**.
3. Record normally.

Each microphone gets its own recordings and transcripts. In **Transcripts**, every entry names its microphone, and the source filter shows one microphone alone. Playback that goes on to the next entry stays with the microphone it started on, so you do not hear each sentence twice. **Monitor input audio** still plays Primary only.

### Import and transcribe a meeting

1. Open **Meetings**, choose **Import meeting**, and pick an `mp3`, `m4a`, or `wav` file. Leave the source file in place until WakeNote has copied it into the meeting directory.
2. Choose **Transcribe** in the meeting's row, then a **Model**. **Default model for meetings**, the button beside **Import meeting**, sets the one offered first; **Settings › Transcription › Meeting model** is the same setting. It starts as **Same as transcription**.
3. **Speaker labels**, under **More options**, marks who is speaking with a letter. It is on from the start for OpenAI GPT-4o Transcribe Diarize and off for Soniox Async V6. No other model has it. See [Speaker labels](#speaker-labels).
4. Choose **Start transcription**.

Progress is checkpointed to `meeting.json` after each segment so **Resume** can continue interrupted work. When a transcription ends while you are on another page, a message says so and **Open** leads to the meeting.

Open a finished meeting to read it. The transcript follows playback. Click in the text to play from about that place: WakeNote estimates the time from where you clicked in the passage and starts a few seconds early. The time beside a passage plays it from its exact start; while it plays, the time pauses it, and goes on when you press it again. **K** plays and pauses from anywhere on the page, while **Space** scrolls. If you scroll away, **Back to now** returns to the spoken line. **Find in transcript** (**Command+F**) searches the text. **Escape** returns to the list, where **Command+F** goes to the search field.

**Name the speakers.** In a finished meeting whose speakers all come from one part, each name above a passage is a button. Click **Speaker A**, type a name, and press **Return**: every passage of that speaker changes, on the page, in copied text, and in summaries you create from then on. **Reset to Speaker A** brings the letter back. Two speakers can have the same name, which helps when one person was taken for two. `transcript.txt` keeps the letters, and transcribing the meeting again clears the names. When a recording was transcribed in several parts and the letters start over after each divider, the page says so and offers no names.

**Copy transcript** copies the text as the page shows it: a paragraph for each passage, with the name of the speaker in front when there are speakers. **Copy with times** in the page's menu also puts the time of each passage first, such as `[4:16]`. A line `---` in the copy stands where speaker letters start over.

**Summarize** at the top of a finished meeting turns it into a summary with key points, decisions, and action items. The menu of the meeting, on its page and in the list, also has **Create detailed report**. A notice above the transcript shows the progress, and the result is kept in **Reports**. Once a meeting has a summary, its row says **Summary** and the button becomes **Open summary**. The menu then has **Summarize again**, which keeps the earlier one, and **Open detailed report** if there is one. WakeNote asks the model to end each decision, action item, and key point with the time of the passage it rests on, such as `[4:16]`. In the report, a time that matches a passage is a button: it opens the meeting there, ready to play, and **Report** at the top leads back. A model can leave times out or cite the wrong one, so listen before you rely on a point. The times stay in copied and downloaded reports as text. This sends the meeting's title and text, with the time of each passage, to the provider chosen under [Reports](#reports). A meeting is sent in one request, so a long one needs a model whose context can hold all of it. When speaker letters start over in each part of a recording, the report cannot tell who is who across parts, so check who said what before you rely on it. If you correct `transcript.txt` by hand, the corrected text is used.

To summarize several meetings, select their rows and choose **Summarize … meetings** in the bar that appears. Meetings that already have a summary are left out, unless all the selected ones have one. The bar offers **Transcribe** instead while a selected meeting still has to be transcribed.

The search field above the list finds meetings by title, file name, day, and what was said. A meeting found by its words shows them in its row and opens where they were said. Hidden meetings are found only in the **Hidden** list.

To name a meeting, click its title when it is open, or choose **Rename…** in the menu of its row. An empty name keeps the old one. Only the name shown in WakeNote changes; the files keep theirs. You can rename a meeting while it is transcribed.

**Move to Trash…**, in the same menus and in the bar that appears once rows are selected, moves the whole meeting folder: the recording, the transcript, and everything else WakeNote saved for it. A meeting that is recorded, waits to be transcribed, or is being transcribed stays where it is, and the dialog says why. Cancel the transcription, then move it. Until you empty the macOS Trash, you can take the folder out of it and put it back into `meetings` in the save folder.

Manual Meeting recording is streamed through a hidden temporary WAV and finalized as `audio.m4a` with the configured compressed bitrate. The temporary file is removed after successful encoding. If finalization fails, WakeNote keeps recoverable audio instead of discarding the recording. Quitting WakeNote saves a meeting, call or dictation that is still being recorded. A dictation that is being transcribed when you quit keeps its recording, and **Find missing transcripts…** in the menu of **Activity** transcribes it. After a crash or a forced quit, the next launch lists the audio up to that moment as **Recovered meeting**. Imported meeting files keep their original `mp3`, `m4a`, or `wav` codec.

#### Speaker labels

- **OpenAI GPT-4o Transcribe Diarize** gets the recording in parts, and the letters start over in each part. Speaker A can be someone else further down.
- **Soniox Async V6** gets the whole recording at once, so everyone keeps the same letter from start to end. A meeting can be up to 5 hours long. WakeNote shows the time that has passed instead of a percentage, and the transcript appears when the whole meeting is done. **Cancel** works at any time. **Resume** sends the whole recording again.

WakeNote deletes the recording and the transcript at Soniox after success, failure, or cancellation. If you quit WakeNote before that, Soniox deletes them after 30 days.

### Add an external-command model

Place a command in `<model_directory>/<model-id>.command`. WakeNote passes:

- `WAKENOTE_AUDIO_PATH`
- `WAKENOTE_MODEL_ID`
- `WAKENOTE_MODEL_DIRECTORY`
- `WAKENOTE_LANGUAGE`
- `WAKENOTE_DICTIONARY_TERMS`
- `WAKENOTE_DICTIONARY_JSON`

The command must write only the final transcript to stdout and exit successfully. Treat every path and Dictionary value as untrusted input, and never print credentials.

### Verify a packaged DMG

After `pnpm dmg:downloads`:

```bash
hdiutil verify "$HOME/Downloads/WakeNote_<version>_aarch64.dmg"
shasum -a 256 "$HOME/Downloads/WakeNote_<version>_aarch64.dmg"
```

Use the actual generated filename for `<version>`.

## Troubleshooting

### macOS will not open a downloaded WakeNote

A copy installed from a DMG downloaded in a web browser keeps the macOS quarantine flag, and Gatekeeper blocks quarantined apps that are ad-hoc signed and not notarized. After checking the download against `SHA256SUMS.txt`, run once:

```bash
xattr -dr com.apple.quarantine /Applications/WakeNote.app
```

Use the actual path if WakeNote is installed somewhere other than `/Applications`.

### The app cannot hear a microphone

- Confirm the microphone is allowed at the top of **Settings › Audio**. A missing permission shows a **Microphone permission** row there.
- Verify that the chosen device is present. Microphone lists read the devices again each time they open. WakeNote reconnects to the same device rather than silently replacing it with another physical input.
- Both slots may use the same physical microphone. WakeNote opens that device once and feeds both slots from that capture. `System Default` is supported as Primary even when it routes to the Secondary device.
- Read the line under each microphone. It says whether WakeNote is listening, reconnecting, or waiting for the device.
- The input-volume slider sets the macOS input level from 0 to 100% on supported devices. Capture also works with read-only microphones.
- Some USB interfaces manage gain with a physical knob and do not expose a macOS input-volume property.
- **Voice-aware auto level** adjusts captured audio digitally and uses the macOS volume you set. Slots that share a microphone use the same processing pass.
- If the microphone clips at the chosen volume, lower the input slider or the microphone's physical gain.

### The level moves but no chunk starts

- Choose **Calibrate** in **Settings › Audio** and compare your speech level with **Room noise**.
- A more negative Threshold is more sensitive and may capture background noise.
- In **Settings › General**, confirm **Recording** is on and **Pause all** is off.
- Check **Start after speech of** and **Shortest recording** under **Recording timing** if short utterances are missing.

### A queue job stays pending

- In **Settings › General**, confirm **Transcription** is on and **Pause all** is off.
- Open **Settings › Transcription**. When a job's local model is not installed or verified, the [fallback model](#fallback-model) transcribes it. The job waits if no fallback can take over, or while its own model is downloading.
- A cloud job without its provider key or speech server does not wait: the fallback model transcribes it, or it fails. Add the key or server in **Settings › Integrations**.
- Activity jobs retain the model chosen when they were queued; selecting a different global model does not rewrite existing jobs. To use another model for a waiting job, choose **Skip** on it, then **Transcribe again with** in its menu.

### Activity shows a warning instead of an error

No-speech and empty-transcript outcomes leave Activity immediately. Low-confidence and transcript-artifact outcomes stay as completed quality warnings so they can be reviewed or transcribed again. WakeNote removes those warning jobs from Activity after 3 days and keeps the recording and transcript files. **Mark all resolved** acknowledges remaining warnings without deleting history.

### A running Activity job does not disappear immediately after Move to Trash

Deletion waits until the active transcription worker acknowledges cancellation so it cannot recreate a transcript or metadata sidecar after the bundle reaches Trash. A non-interruptible cloud request may therefore leave the row visible briefly. Do not force-quit the app during that handoff; WakeNote removes the queue record only after worker exit and a successful recoverable bundle move.

### Cloud transcription failed

- Verify the matching provider key and account status without pasting the key into logs or issue reports.
- Check network connectivity, provider rate limits, request-size limits, and billing state.
- An error that ends in `transcription request failed`, with no HTTP status, means WakeNote could not complete the connection. Behind a proxy that inspects HTTPS, the proxy's certificate authority must be trusted in the macOS keychain. Restart WakeNote after adding one.
- Retry explicitly from Activity after correcting the cause.
- When the [fallback model](#fallback-model) can take over, the job completes with it and Activity names both models. A job ends in an error when there is no such fallback or it fails too; check that model's key or server as well.

For an OpenAI-compatible speech server, the HTTP status in the error narrows the cause:

| Status | Check |
| --- | --- |
| 301, 302, 307, 308 | The server redirects to another address, which WakeNote does not follow. Enter the final URL, usually the `https://` one. |
| 401, 403 | The API key is missing or wrong. It is cleared when you change to a different server. |
| 404 | The Base URL lacks its version path, such as `/v1`, or the server does not know the model. |
| 413 | The recording exceeds the server's upload limit. Use a shorter recording or raise the limit. |
| 502, 503, 504 | The server is down, at capacity, or took too long. Retry later from Activity. |

### Dictation records but does not type

- Grant **Accessibility** permission for WakeNote/System Events in **System Settings › Privacy & Security › Accessibility**.
- Keep the destination cursor focused until transcription finishes.
- Empty or low-signal results are deliberately not inserted.
- **No sound** with the name of a microphone means that it sends nothing at all. Check its mute switch, or choose another one in **Settings › Audio**.
- Pressing **Escape** during transcription cancels processing; wait for completion if you want the result inserted. A dictation shortcut starts the next dictation instead, and the text still comes.

### MP3 recording fails

Install `ffmpeg` and ensure it is available in `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`, or `PATH`. MP3 encoding uses `libmp3lame`. Select M4A or WAV if MP3 is not required.

### M4A recording fails

Confirm `/usr/bin/afconvert` is available. It is provided by macOS/Xcode Command Line Tools. WAV bypasses the native compressed-audio encoder.

### The browser UI works but native behavior does not

`pnpm dev` uses fixtures. Reproduce through `pnpm tauri dev` or an installed app before drawing conclusions about microphones, ScreenCaptureKit, filesystem writes, permissions, the tray, focused-cursor insertion, or real provider calls.

### DMG packaging reports an unknown argument

Run `pnpm dmg:downloads` directly. `pnpm build dmg:downloads` is invalid because `dmg:downloads` is a package script, not a build CLI argument.

### Known limitations

- The product and packaging workflow are macOS-specific.
- MP3 depends on `ffmpeg`; M4A depends on `/usr/bin/afconvert`.
- Tiny ASR covers seven languages and recognizes each recording in one of them.
- Large Whisper and Qwen models can be slow or memory-heavy on lower-end Macs.
- Whisper loads only the official model bytes pinned by WakeNote. Custom or modified `.bin` files are rejected before native parsing; a local registry checksum cannot override this check. Initial loading temporarily uses additional memory equal to the model file size.
- Cloud models send audio to their provider and are subject to external availability, retention, rate-limit, and billing policies.
- Browser fixtures prove frontend behavior only.
- WakeNote is licensed under the [MIT License](LICENSE). Bundled third-party components retain their own licenses.
