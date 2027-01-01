# WakeNote Architecture

## Overview

WakeNote is a Tauri 2 application for macOS and Windows, with two user interfaces and one Rust backend:

- the main React workspace for capture, history, reports, queue activity, and settings;
- a separate click-through React overlay for live Subtitle text and dictation feedback;
- the Rust process that owns audio devices, recording, transcription runtimes, persistence, permissions, tray behavior, and Tauri commands.

The central architectural boundary is the filesystem. A capture becomes useful only after its audio and metadata are committed. Transcription then adds a success or error sidecar, while the persistent queue records processing state. This keeps recordings recoverable even if transcription, a cloud provider, or the UI fails.

## Components

### Frontend workspace

`src/main.tsx` applies the remembered theme before the first paint and mounts `src/App.tsx`. Outside Tauri it also installs the browser-only fixtures from `src/lib/dev-fixtures.ts`; inside Tauri all state comes through `src/lib/tauri-client.ts`.

`App.tsx` holds the open route, connects backend state to the pages, and builds only the open page through `components/AppPageRouter.tsx`, so the other pages keep no state, media, or listeners. `components/shell/` holds the frame around every page: `AppFrame.tsx`, `AppSidebar.tsx` with the recording status in `LiveCapsule.tsx`, `CommandPalette.tsx`, and the shared page layout in `Page.tsx`.

The routes and the settings sections are defined in `src/lib/navigation.ts`:

| Route | Responsibility |
| --- | --- |
| Capture | Live levels, recorder state, microphone and model choice, sensitivity, and recent partial/final text |
| Transcripts | Day-indexed archive, text search, source filter, order, pages, playback, recoverable bundle deletion, and report entry points |
| Meetings | Imported or manually recorded long-form audio, resumable transcription, and a reader that follows playback |
| Reports | Report composition, run progress, history, and rendered Markdown |
| Activity | Day-indexed persistent queue, warnings/errors, running cancellation, retry, reprocessing, and recoverable bundle deletion |
| Webhooks | Delivery results of the last 24 hours and manual retry |
| Settings | General, Audio, Transcription (section id `models`), Dictation, Subtitles, Storage, and Integrations |
| Cloud usage (`costs`) | Estimated cloud transcription cost, opened from Settings › Transcription and loaded on demand |

Two hooks connect the backend. `hooks/use-app-snapshot.ts` owns the application snapshot: it is the only code that polls it, it serializes settings writes, and it drops the settings of a snapshot that was loaded before a write. Its polling plan comes from `src/lib/app-state.ts`, and `src/lib/reconcile.ts` keeps unchanged parts identical so only screens whose data changed render again. Levels change many times a second, so `src/lib/live-levels.ts` publishes them outside the snapshot. `hooks/use-backend-events.ts` listens to Tauri events for the life of the window and reduces live transcript events through `src/lib/transcript-log.ts`.

`src/i18n/` holds the Korean of the app, in one dictionary per area under `ko/`. The English text is the key, so `t("Theme")` reads as what it shows, and TypeScript rejects text that has no Korean. Settings keep `app_language`, and `useLanguage` draws the page again when it changes. The backend writes errors, job states and dictation messages in English, because code compares them and saves them; `backend.ts` translates them where they are shown. Menus and permission prompts drawn by Rust take their text from `app_language.rs`. `coverage.test.ts` fails on shown text that skips the dictionary.

The settings pages in `components/settings/` have a search index in `components/settings/search/`, one file per section. An entry's label is the label of its row, which is how Settings search and the command palette jump to a setting. Playback in Transcripts, Activity, and Meetings shares `components/audio/AudioPlayer.tsx` and its waveform seek bar, `WaveformSeek.tsx`.

Domain helpers in `src/lib/` keep capability filtering, queue presentation, meeting progress, report composition, and browser mocks out of page components. `components/DatePagePicker.tsx` supplies the shared local-day navigation used by Transcripts and Activity; each view owns its order, filter, selection, and page-reset semantics. Activity's issue views bypass that day scope so warnings and errors are reviewed and cleared across every date.

### Subtitle overlay

`src/overlay/main.tsx` mounts `RecordingOverlay.tsx` into the separate Tauri overlay window. The backend emits Subtitle and dictation state events; `overlay-events.ts` listens to them and `overlay-state.ts` reduces them into one visible layer, either the subtitle in `Caption.tsx` or the dictation bubble in `DictationCapsule.tsx`. `level-meter.ts` draws the bubble's level bars on a canvas and requests frames only while something moves. When the overlay empties it asks WebKit to collect, because each level event leaves a finished script behind and WebKit otherwise lets tens of megabytes build up. The overlay never owns capture or transcription state. It is a click-through presentation surface, while the main window remains the control surface. One normalized style contract carries pixel padding, border, radius, and width/height bounds through settings, native window sizing, and `overlay.css`. The box of a subtitle and of the bubble is translucent, opaque, or Liquid Glass. WebKit draws the system glass for the private CSS property `-apple-visual-effect`, and only in a web view with its system appearance turned on, so `overlay.rs` turns that on for this window alone where the setter exists; otherwise the page falls back to a backdrop blur. The window keeps a light appearance, because WebKit ignores the page's choice of light glass in a dark one. Generation-tagged expiry timers give both previews and live text the configured lifetime without allowing stale timers to hide newer content.

### Tauri command and event bridge

`src-tauri/src/main.rs` builds the Tauri application, manages shared runtime state, registers commands, starts background workers, and emits events. `src/lib/tauri-client.ts` is the frontend adapter for those commands and provides a compatible in-memory backend for browser development.

Commands cover settings, credentials, permissions, models, queue actions, capture, transcript indexes, reports, costs, source capture, and meetings. Events carry high-frequency or asynchronous updates such as live transcript partials, report runs, meeting progress, source detection, audio merge progress, and cost snapshots.

### Permission drag shelf

`permission_drag.rs` exposes a closed `PermissionDragTarget` boundary for Accessibility and Screen & System Audio Recording. The `open_permission_drag_shelf` Tauri command accepts only that enum, opens the corresponding System Settings deep link, and returns the existing permission snapshot shape. Browser development treats both assistant actions as no-ops, while Microphone keeps its native request path.

On macOS, `permission_drag/macos.rs` validates the running `.app` ancestor before publishing it as a native file drag. A main-thread AppKit controller owns one non-activating `NSPanel`; Window Server metadata locates and tracks System Settings without requiring Accessibility access. Generation tokens cancel stale trackers, and the panel tears down on a grant, either window closing, replacement, or process exit. System Settings performs the actual drop and remains the only component that changes TCC state.

### Audio capture and recording

| Module | Responsibility |
| --- | --- |
| `audio.rs` | Speech gate, level monitoring, calibration inputs, and capture timing |
| `live_capture.rs` | CPAL input runtime and bounded frame dispatch |
| `multi_capture.rs` | Independent Primary/Secondary streams, recovery, resampling, blending of two inputs that hear a voice at different times, and clearest-input selection |
| `system_audio.rs` | ScreenCaptureKit on macOS, WASAPI loopback on Windows |
| `source_watcher.rs` / `sources.rs` | Recognized application/window sources and lifecycle detection |
| `capture.rs` | Converts gated frames into completed chunks |
| `recorder.rs` | Writes WAV directly, M4A through `afconvert` or `ffmpeg`, MP3 through `ffmpeg`, plus metadata and sidecars |
| `storage.rs` | Allocates dated, collision-safe output paths and uploaded-audio paths |
| `trash.rs` | Stages exact-stem artifact bundles, moves them to recoverable macOS Trash or the Windows Recycle Bin, and rolls back partial failures |
| `audio_analysis.rs` / `audio_merge.rs` | Waveform analysis and non-destructive audio merge operations |

Live callbacks push frames into bounded queues so filesystem or inference work does not block the audio callback. Each selected microphone has its own stream and health state. **Keep separate** preserves both streams. **Blend both** holds 220 ms of sound and compares all pitches of the last two seconds of both inputs to find out how much later the second microphone hears the same voices, and whether it is wired the other way round. It lines the two up and mixes each by how loud it is, so a voice comes from where it is heard. Two microphones that hear different people are mixed as they are. Until it is clear which of the two applies, one microphone is recorded, because a mix that is not lined up sounds like an echo. **Use the clearest** records one microphone and stays with it: it compares windows of 100 ms, skips pauses, and changes only after the other microphone was clearly better, 1.5 times, in four compared windows in a row. The change is a 50 ms linear crossfade. Metadata retains both physical devices.

### Transcription runtimes

`src-tauri/src/models.rs` is the capability registry and local model store. A descriptor declares whether a model supports file transcription, realtime use, streaming, diarization, cost reporting, request-size limits, and each selectable context.

`src-tauri/src/transcription.rs` routes a request by `provider_runtime` and returns a common `TranscriptionExecution` with text, requested/effective model provenance, optional fallback provenance, provider usage, and typed failures. The available runtime families are:

- the built-in Tiny ASR engine (`vendor/tinyasr`) on the CPU, the default;
- local `whisper-rs` with Metal on macOS;
- bundled sherpa-onnx models;
- isolated Qwen3-ASR Python environments;
- advanced external commands;
- OpenRouter file transcription;
- OpenAI file, realtime, and diarization endpoints;
- one user-configured OpenAI-compatible file transcription endpoint;
- Soniox async REST and realtime WebSocket endpoints.

`tiny_asr.rs` loads the model files from the app bundle's `Resources/tinyasr`; debug builds outside a bundle read `src-tauri/resources/tinyasr`. The files are too large for Git, so `scripts/fetch-tinyasr-models.mjs` downloads and checksums them during `pnpm native:preflight`. A recognition runs in one language, so automatic detection first asks the bundled language detector; when that is a guess, a second language is tried if the first yields no text. At most two recognizer models stay loaded. `live_transcription.rs` also uses the engine for live partials.

`FallbackTranscriber` repeats a failed recording or Dictation request once on the fallback model. `validate_model_options` in `models.rs` decides whether that model may take over for the chosen one, and `src/lib/models.ts` mirrors the rule for the UI.

`cloud_transcription.rs` owns shared cloud credentials and failure categories. `openai_realtime.rs` and `soniox_realtime.rs` keep provider protocols separate while sharing the provider-neutral request, partial, and final-result store in `cloud_realtime.rs`. `soniox_async.rs` owns Soniox upload, polling, result retrieval, and best-effort remote cleanup. For a meeting with speaker labels it streams the saved file from disk, with an upload timeout that grows with the file, and keeps retrying the cleanup in the background, because Soniox refuses to delete a transcription that it is still processing.

### Queue and Activity

`queue.rs` defines the durable queue, job lifecycle, issue severity, acknowledgement state, and history pruning. `commands.rs` connects captures and imports to the queue and persists every meaningful transition.

The production worker runs at most one transcription job at a time. A job retains its chosen model and streaming option, and uses the fallback chosen when it starts. A pending job whose model is not installed still starts when a fallback can take over, unless that model is being downloaded, and `effective_model_id` names the fallback when it wrote the transcript. On startup, a persisted `running` job is rewritten to `pending`, allowing the worker to retry work interrupted by an app exit. Completed no-speech, empty, low-confidence, and artifact outcomes can carry warnings without being represented as processing failures. Low-confidence and artifact warning jobs stay in Activity for 3 days, then the queue drops them and leaves the recording files in place.

Running cancellation is cooperative at the worker boundary and idempotent at the queue boundary. Once cancelled, partial events, sidecar commits, and late final outcomes are suppressed. Running deletion is two-phase: mark the job cancelled and pending deletion, wait for the active worker to acknowledge exit, then move the exact audio/text/metadata/error bundle to Trash and remove the queue record. A failed move rolls the staged bundle back and keeps the record recoverable.

Activity acknowledgement is separate from job lifecycle: marking an outcome resolved sets its read state but does not delete the queue record or its audio. Reprocessing creates a new pending attempt with the selected model.

### Dictionary

`dictionary.rs` compiles enabled canonical terms and aliases into provider context plus deterministic post-transcription correction. `dictionary_file.rs` synchronizes the same entries through `dictionary.txt`, preserving the last valid configuration when a file edit is invalid.

Provider-native context is used only when supported. Deterministic correction remains the common final step, so local and cloud results follow the same canonical-term contract.

### Dictation

`dictation.rs` owns shortcut validation, independent hold/toggle event handling, dedicated microphone capture, the ten-minute guard, and temporary inference audio. The existing `dictation_shortcut` setting remains the hold hotkey; `dictation_toggle_shortcut` defaults to empty. Repeated key events are ignored, and only the hotkey that started a recording can finish it, unless Enhanced Prompt takes it over. Active shortcuts, including Enhanced Prompt and the mode shortcuts, are validated together for overlaps. The one overlap allowed is an Enhanced Prompt shortcut that adds a main key to the hold hotkey: the modifiers start a dictation, and the main key turns it into an Enhanced Prompt. Each registers a `ShortcutAction`: dictate, select the next mode, or select one mode. Shortcut capture suspends native handlers until editing completes. `text_input.rs` inserts a non-empty final transcript into the focused macOS application and follows the configured clipboard retention policy.

`output_modes.rs` owns the output modes: the built-in ones, whose prompts are the files in `src/assets/modes/` that the settings screen reads too, and the user's edits, additions, order and shortcuts. `dictation_mode` and `transcription_mode` hold one mode id each, and `standard` calls no model. Only a prompt that differs from its default is stored. The module also moves settings saved with writing styles to the matching mode. A mode selected while recording changes the settings snapshot of that recording.

`text_transform.rs` sends the common rewriting rules, the mode's prompt, natural wording and translation as the system prompt of one request to the text processing provider, and the spoken text inside `<text>` as the user message. The built-in prompts give their rules in Korean and English, so for text without Korean the system prompt also names the language that macOS recognizes in it. The transcript sidecar is written before editing. A failed mode types the original. A failed translation or Enhanced Prompt shortcut types nothing. Only OpenRouter rewriting requests disable reasoning and retry with standard settings when the model rejects that option.

The `dictation` preview in `transform_text` corrects the sample with the shared Dictionary and resolves the same saved settings as a recording, in the requested mode. A recording already has dictionary corrections. The editing prompt can list up to 2,000 characters of enabled spellings present in that text. The preview uses the cancellable text job registry and never enters the audio, history, clipboard or typing paths. The shared chat parser rejects responses with a finish reason of `length`, `content_filter` or `error` before extracting content.

Dictation selects the cleanest signal from the configured Primary and optional Secondary microphones without interrupting archival voice-activated recording. VOR chunks that overlap Dictation remain as audio-only records and skip live/final transcription so the same speech is not stored twice. Dictation audio, metadata, transcript, or recoverable error sidecar is stored like any other capture; only temporary inference files are discarded.

The `recent_dictations` command scans daily transcript storage on a blocking worker, filtering microphone entries with a case-insensitive `dictation` label and excluding hidden records before applying the limit. Settings requests five entries and links them into the Transcripts daily browser with the selected date and source filter. The Dictations source option remains available with a zero count so changing dates cannot silently clear the filter.

### Meetings

`meeting.rs` keeps long-form work separate from short capture chunks. Imported `mp3`, `m4a`, or `wav` files are copied into `meetings/<id>/` without changing their durable codec, normalized for inference, split into bounded segments, and checkpointed to `meeting.json` after each segment. A segment the meeting's model cannot transcribe goes to the fallback model, and the record keeps its ID in `fallback_model_id`. Manual Meeting capture streams PCM into a hidden WAV, finalizes `audio.m4a` through the same native encoder and configured bitrate as transcript recordings, and removes the temporary file after success. Encoding failure preserves recoverable audio. `RunEvent::Exit` finishes active recordings for every way the app can quit, and startup turns a hidden WAV without `meeting.json` into a listed meeting. Interrupted transcription work can resume from persisted progress.

OpenAI GPT-4o Transcribe Diarize and Soniox Async can persist speaker turns when **Speaker labels** is requested. Other compatible models use the standard segment transcript path. OpenAI labels each segment on its own. Soniox tells speakers apart over a whole recording, so such a meeting is one segment that covers its full length, and the saved audio file is uploaded as it is. A fallback that takes over transcribes in the usual segments, and once it has finished some, a resumed run goes on in segments too.

### Reports

`text_transform_provider`, `summary_provider`, and `detailed_report_provider` independently select OpenRouter or a shared custom chat endpoint. `commands.rs` loads only the selected chat credentials. `llm.rs` uses the same target for drafting, evaluation, and revision, then atomically writes Markdown and metadata with the model ID. A retry resolves the saved request kind against the current settings. `llm_runs.rs` persists active and terminal run state under `reports/.runs/`, enabling cancellation, retry, and startup reconciliation.

The frontend renders report Markdown without enabling raw HTML. Hiding a report changes list visibility only; it does not remove the report files.

## Data flow

### Voice-activated capture and queued transcription

```text
physical microphones / supported system source
  -> one capture runtime per physical microphone and bounded frame queues
  -> level monitor + SpeechGate
  -> keep separate / blend both / use the clearest
  -> Recorder
  -> YYYYMMDD audio + metadata sidecar
  -> persistent TranscriptionQueue
  -> capability-selected RuntimeTranscriber, then the fallback model if it cannot
  -> Dictionary correction + quality classification
  -> transcript or recoverable error sidecar
  -> snapshot/events -> Transcripts and Activity
```

The audio and metadata are committed before the queue processes them. The transcript sidecar is therefore additive rather than the only durable representation of a capture.

### Realtime Subtitles

```text
cumulative live samples
  -> selected OpenAI or Soniox realtime manager
  -> send only unseen PCM samples
  -> provider partials -> shared callback -> overlay event
  -> capture commit -> provider final result
  -> path-keyed shared result store
  -> normal transcription worker and artifact pipeline
```

Provider-specific protocol state does not leak into the recorder or frontend. A final result still goes through the common provenance, Dictionary, warning/error, and sidecar contracts.

### Shortcut dictation

```text
global shortcut pressed
  -> dedicated microphone capture + feedback overlay
  -> hold released or toggle pressed again -> saved dictation artifact
  -> selected dictation model
  -> non-empty final text -> transcript sidecar
  -> focused-cursor insertion + configured clipboard retention
```

### Meetings

```text
imported audio (original supported codec) or manual PCM capture
  -> imported audio.* or finalized meetings/<id>/audio.m4a + meeting.json
  -> normalization and segmentation
  -> compatible model per segment or provider request
  -> atomic meeting.json progress checkpoints
  -> completed transcript / speaker turns -> Meetings UI
```

### Reports

```text
selected transcript evidence
  -> persisted report run
  -> draft from the selected chat model
  -> grading and bounded refinement
  -> reports/*.md + reports/*.json
  -> rendered document and run history
```

## Persistence boundaries

WakeNote deliberately separates private application state from the user-visible archive.

### Private app-data directory

Tauri resolves the platform app-data directory for `com.chann.wakenote`. On macOS this is normally under `~/Library/Application Support/com.chann.wakenote/`.

| File | Contents |
| --- | --- |
| `settings.json` | Non-secret application settings |
| `transcription-queue.json` | Queue jobs, status, issues, selected model/options, and read state |
| `openrouter-secrets.json` | OpenRouter API key only |
| `openai-secrets.json` | OpenAI API key only |
| `soniox-secrets.json` | Soniox API key only |
| `custom-endpoint-secrets.json` | Transcription endpoint URL, model, and optional API key |
| `chat-endpoint-secrets.json` | Chat endpoint URL, model, and optional API key |
| `dictionary.txt` | Human-editable canonical terms and aliases |
| `list-visibility.json` | Non-destructive hidden-item state per normalized save root |
| `transcription-costs.json` | Bounded provider usage and local cost estimates |

Secret values are loaded only for backend dispatch. Frontend snapshots expose configured booleans and each endpoint's URL and model, never the stored keys.

### User-selected save root

The default is `~/Documents/WakeNote`.

```text
<save_root>/
├── YYYYMMDD/
│   ├── YYMMDD-HHMMSS[-source][-N].{m4a|mp3|wav}
│   ├── YYMMDD-HHMMSS[-source][-N].json
│   ├── YYMMDD-HHMMSS[-source][-N].txt
│   ├── YYMMDD-HHMMSS[-source][-N].error.txt
│   └── all.json
├── uploaded/YYYYMMDD/
├── meetings/<meeting-id>/
│   ├── audio.m4a or imported audio.*
│   └── meeting.json
├── logs/YYYY/MM/YYMMDD.log
└── reports/
    ├── *.md
    ├── *.json
    └── .runs/*.json
```

`all.json` is a derived per-day transcript index; audio and individual sidecars remain the source artifacts. `logs/` exists only after **Diagnostic logs** is turned on: `debug_log` appends timestamped `EVENT`/`ERROR` lines from a bounded background writer, collapses consecutive duplicates, and records panics synchronously. Collisions use `-2`, `-3`, and so on rather than overwriting an existing basename.

## Directory structure

```text
wakenote/
├── README.md / README.en.md    Project front doors
├── USAGE.md                    Operational and development reference
├── ARCHITECTURE.md             This document
├── package.json                pnpm scripts and frontend dependencies
├── scripts/                    Build, install, DMG orchestration, and model download
├── src/
│   ├── App.tsx                 Main workspace composition
│   ├── main.tsx                Main browser/Tauri frontend entry
│   ├── styles.css              Stylesheet entry: Tailwind, font, tokens, base rules
│   ├── assets/                 App icon, dictation sounds, and the output mode prompts
│   ├── components/             Product pages, settings, shell, audio, and UI primitives
│   ├── hooks/                  Backend snapshot and events, shortcuts, and shared UI state
│   ├── lib/                    State rules, Tauri adapter, fixtures, and domain helpers
│   ├── overlay/                Separate caption/dictation window
│   ├── styles/                 Design tokens (theme.css) and base rules (base.css)
│   └── test-fixtures/          Shared test data and the settings test harness
└── src-tauri/
    ├── Cargo.toml              Rust dependencies and optional asr-sherpa feature
    ├── tauri.conf.json         Window, bundle, resources, and macOS minimum version
    ├── tauri.windows.conf.json Windows decorations and NSIS/MSI bundle targets
    ├── src/                    Backend domains and Tauri runtime
    ├── resources/              Dictation cues and the Tiny ASR model files
    ├── tests/                  Rust integration tests
    └── vendor/                 Tiny ASR engine; patched sherpa-rs / sherpa-rs-sys / coreaudio-rs
```

## Design decisions

### Files before inference

WakeNote commits recoverable audio and metadata before transcription. Queue or provider failure cannot erase the original recording, and reprocessing can reuse the same artifact.

### Capabilities, not provider-name conditionals in the UI

Model descriptors define selectable contexts, streaming, diarization, and fallback compatibility. The frontend filters by those capabilities, and the backend normalizes unsupported options again before dispatch.

### Explicit network use

Local models are the default, and Tiny ASR ships inside the app. Cloud runtimes require a saved provider key, or a saved endpoint for the OpenAI-compatible runtime, and a job retains its selected model. The fallback model, Tiny ASR unless the user chooses another or none, takes over when the selected model cannot transcribe: an unreachable server, a provider error, a rate or billing limit, a missing key, or a local model that is missing or does not load. Unreadable audio, silence, and cancellation do not trigger it, because another model would not help. A local model never falls back to a cloud one, so audio is not uploaded unasked. A cloud fallback for a cloud model must be a different provider, because one account usually fails for all of its models; the provider is the first segment of the descriptor's `provider_runtime`, such as `openai` in both `openai-stt` and `openai-realtime`. For a meeting with speaker labels, only a model that labels speakers too takes over; `meeting.rs` checks this per request. The job, transcript metadata, and meeting record keep the fallback's ID.

### Provider isolation with shared result contracts

OpenAI and Soniox protocols have separate adapters and error parsing. They converge only at credential redaction, typed failures, realtime partial/final contracts, usage accounting, Dictionary correction, and artifact persistence.

The OpenAI-compatible transcription endpoint reuses the OpenAI multipart request but sends only `file`, `model`, and `language`, because compatible servers may reject fields they do not know. Its API key is stored with the URL it belongs to and is dropped when the URL's origin changes, so a key is never sent to a server it was not entered for. The chat endpoint follows the same key policy in its own file. Cloud file transcription and chat requests refuse redirects.

### Recoverable history controls

Resolved Activity outcomes and hidden transcripts, meetings, or reports remain stored. Deletion is explicit and separate from acknowledgement or visibility state. Transcript and Activity deletion operates on exact-stem bundles, moves audio plus `.txt`, `.json`, and `.error.txt` siblings to macOS Trash or the Windows Recycle Bin, rolls back on failure, and rebuilds the affected per-day index. Running Activity deletion also waits for worker acknowledgement so late output cannot recreate the bundle.

Transcripts and Activity both navigate at the existing local-day index boundary and default to newest-first with an oldest-first option. Transcripts renders one page of results, 50 rows unless the user picks another size, and clears the selection when the day, source, order, or page size changes. This bounds DOM and audio-control work; `all.json` still loads one day at a time, so the design does not claim backend cursor pagination.

Activity's issue views are the exception: they select on outcome rather than date, so they page over every matching warning and error with day headings, and the select-all and bundle Trash actions apply to that whole cross-date set. Canceled and skipped jobs are the user's own decisions, so they do not count as needing attention. The queue snapshot is already fully in memory, so this adds no additional disk read.

### Atomic small-state writes

Settings, queue state, meeting progress, report metadata, Dictionary synchronization, and visibility registries use temporary-file replacement patterns. Startup repair is bounded to known recoverable states such as `running` queue jobs, meeting audio cut off by a crash, and interrupted report/meeting work.

### Browser development is a UI simulator

The browser fallback intentionally uses fixtures and a mock Tauri adapter. It is useful for visual and interaction development but cannot prove microphone capture, filesystem behavior, permissions, native focused-cursor insertion, or provider networking.
