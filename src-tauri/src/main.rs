#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::{BTreeSet, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::{
    Arc, Condvar, Mutex, PoisonError,
    atomic::{AtomicBool, AtomicU16, AtomicU64, AtomicUsize, Ordering},
};
use std::thread;
use std::time::{Duration, Instant};

use chrono::{DateTime, Local, Utc};
#[cfg(target_os = "macos")]
use objc2_core_graphics::{CGEventFlags, CGEventSource, CGEventSourceStateID};
use serde::{Deserialize, Serialize};
use tauri::image::Image;
use tauri::menu::{
    AboutMetadata, CheckMenuItem, HELP_SUBMENU_ID, Menu, MenuItem, PredefinedMenuItem, Submenu,
    WINDOW_SUBMENU_ID,
};
use tauri::path::BaseDirectory;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, LogicalSize, Manager, State, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use wakenote::app_language::Language;
use wakenote::audio::{MicHealthAction, list_input_devices};
use wakenote::audio_analysis::AudioWaveform;
use wakenote::audio_merge::{AudioMergeResult, MergeAudioRequest, merge_audio_to_m4a};
use wakenote::caption_layout::StableCaptionPager;
use wakenote::cloud_realtime::{RealtimePartial, RealtimeSamplesRequest};
use wakenote::cloud_transcription::{
    CUSTOM_ENDPOINT_PROVIDER, CustomEndpointStatus, EndpointKind, TranscriptionCredentials,
};
use wakenote::commands::{
    AppBackend, AppStatus, LiveEventHandler, LiveTranscriptEvent, MainWindowCloseAction,
    MicrophoneDevice, RecentTranscript, StartedTranscriptionJob, TrashActivityJobsResult,
    TrashTranscriptsResult, TrayMenuPresentation, TrayRuntimePresentation, TrayState,
    UploadedAudio, live_preview_model_id, main_window_close_action,
    microphone_devices_from_input_devices, model_registry_snapshot, open_containing_folder_request,
    recorded_at_for_audio_path, refresh_transcript_day_index_for_recording_path,
    reveal_save_folder_request, tray_icon_image_for_presentation, tray_level_color,
    tray_level_replaces_icon, tray_level_title, tray_menu_presentation,
    tray_presentation_for_dictation, tray_presentation_for_state, tray_runtime_presentation,
    validate_audio_playback_file, with_live_runtime_warning,
};
use wakenote::dictation::{
    CanceledDictation, DICTATION_MAX_RECORDING_DURATION, DICTATION_STATE_EVENT, DictationAction,
    DictationCancelKeys, DictationCaptureHealth, DictationCaptureResult, DictationFailure,
    DictationHotkeyMode, DictationMicrophoneInput, DictationModifierShortcuts, DictationRecording,
    DictationRuntime, DictationShortcutEvent, DictationSlotFailure, DictationStage,
    DictationStatePayload, ModifierShortcut, PhysicalModifierKey, ShortcutAction,
    active_dictation_shortcuts, archive_dictation_recording, candidate_dictation_settings,
    dictation_cancel_shortcuts, modifier_shortcut, normalize_dictation_patch,
    prepare_dictation_audio, transcribe_dictation_recording_execution, validate_dictation_shortcut,
};
use wakenote::dictionary::DictionaryContext;
use wakenote::dictionary_file::{
    DictionaryFileError, DictionaryFileStatus, DictionaryFileStore, DictionaryPoll,
};
use wakenote::input_monitor::InputMonitorRuntime;
use wakenote::live_capture::{
    AudioFrame, AudioInputBackend, AudioInputConfig, AudioStreamHandle, CpalAudioInput,
    LiveCaptureError, LiveCaptureRuntime, ResolvedCpalInputDevice, microphone_labels_match,
};
use wakenote::live_transcription::{
    LivePartialEvent, LivePartialRequest, LiveTranscriptionService,
};
use wakenote::live_webhook::history::{HistoryDetail, HistoryFilter, HistoryPage, RetryResult};
use wakenote::live_webhook::{LiveWebhookTranscript, WebhookService, WebhookStats};
use wakenote::llm::ReqwestChatClient;
use wakenote::llm_runs::{LlmReportRunSnapshot, LlmRunRuntime, LlmRunStore, llm_now};
use wakenote::manual_meeting_capture::{
    MANUAL_MEETING_SAMPLE_RATE, ManualMeetingSource, ManualMeetingWriter,
};
use wakenote::meeting::{
    MeetingDetail, MeetingEvent, MeetingFinishedEvent, MeetingRealtimeReplay,
    MeetingRealtimeReplayRequest, MeetingStatus, MeetingSummary, MeetingTranscriptionRequest,
    cancel_pending_meeting, start_manual_recorded_meeting_capture,
    start_recorded_meeting_transcription,
};
use wakenote::microphone_level::macos::PlatformVolumeBackend;
use wakenote::microphone_level::{
    MicrophoneInputLevel, MicrophoneLevelService, MicrophoneVolumeBackend,
};
use wakenote::models::{
    ModelDescriptor, ModelStatus, ModelStore, StreamingCapability, TranscriptionContext,
    model_supports_context, validate_model_options,
};
use wakenote::multi_capture::MultiCaptureRuntime;
use wakenote::openai_realtime::OpenAiRealtimeManager;
use wakenote::overlay;
use wakenote::overlay_caption::{
    OVERLAY_CAPTION_HIDDEN_EVENT, OVERLAY_CAPTION_UPDATED_EVENT, OverlayCaptionRuntime,
    OverlayCaptionSnapshot, OverlayCaptionSource, adaptive_caption_hold,
};
use wakenote::permission_drag::{self, PermissionDragTarget};
use wakenote::permissions::{
    self, AppPermissions, PERMISSION_GUIDANCE_EVENT, PermissionGrantStatus,
    PermissionGuidancePayload,
};
use wakenote::persistence::{
    ListVisibilityKind, ListVisibilityState, ListVisibilityTarget, SetListVisibilityRequest,
};
use wakenote::queue::{QueueIssueCode, QueueJobIssue, QueueSnapshot};
use wakenote::recorder::{ChunkMetadata, RecordedChunk, TranscriptionSidecar};
use wakenote::settings::{
    AppSettings, CaptureMicrophoneEntry, DictationCueSound, DictationCueVolume,
    FloatingOverlayPosition, INTERFACE_ZOOM_MAX, INTERFACE_ZOOM_MIN, LaunchAtLoginAction,
    LiveCaptureRuntimeAction, MicrophoneSlot, SettingsPatch, SubtitleAnimation,
    TranscriptionLanguage, TrayClickAction, clamp_llm_max_iterations, expand_user_path,
    launch_at_login_action_for_patch, live_capture_runtime_action_for_patch,
    live_capture_should_start_on_launch, microphone_source_key, resolve_auto_prompt,
    stepped_interface_zoom,
};
use wakenote::soniox_realtime::SonioxRealtimeManager;
use wakenote::source_watcher::{
    DetectedSource, SOURCE_MISSING_GRACE_POLLS, SourceTransition,
    compute_source_transition_with_missing_grace_and_auto_preemption, should_auto_capture_source,
    should_defer_source_end_for_recent_sound,
};
use wakenote::sources::source_definitions;
use wakenote::system_audio::{PIPELINE_SAMPLE_RATE, SystemAudioInput, enumerate_windows};
use wakenote::transcription::{
    FallbackNotice, FallbackTranscriber, RuntimeTranscriber, TranscriptionExecution,
    TranscriptionJobOutcome, TranscriptionJobStatus, TranscriptionPartialCallback,
    TranscriptionWorker, TranscriptionWorkerOptions, model_supports_live_partials,
};
use wakenote::transcription_cost::{
    TranscriptionCostDetails, TranscriptionCostEntry, TranscriptionCostLedger,
    TranscriptionCostSnapshot, estimated_provider_cost_usd, ledger_path,
};
use wakenote::updater::RESTART_GATE;
use wakenote::voice_leveling::{VoiceAwareMicrophoneProcessor, VoiceLevelingPolicy};
use wakenote::{debug_log, log_error, log_event};

mod app_updater;

type BackendState = Arc<Mutex<AppBackend>>;
type DictionaryFileState = Arc<Mutex<DictionaryFileStore>>;
type LiveCaptureState = Mutex<MultiCaptureRuntime<CpalAudioInput>>;
const UPDATE_PAUSE_MEETING_MIC_WAIT: Duration = Duration::from_secs(10);
type DictationState = Arc<Mutex<DictationRuntime<CpalAudioInput>>>;
type DictationShortcutDispatcher = mpsc::Sender<(DictationShortcutEvent, ShortcutAction)>;
type ModifierShortcutState = Arc<Mutex<DictationModifierShortcuts>>;
type DictationCancelKeyDispatcher = mpsc::Sender<DictationCancelKeyEvent>;
#[derive(Default)]
struct DictationShortcutSuspension(AtomicBool);
type InputMonitorState = Arc<Mutex<InputMonitorRuntime>>;
type AutoTranscriptionState = Arc<AtomicBool>;
type LiveTranscriberState = Arc<Mutex<Option<Arc<LiveTranscriptionService>>>>;
type AutoTypeState = Mutex<wakenote::auto_type::AutoTypeSession>;
type SubtitleTranslationState =
    Arc<Mutex<wakenote::subtitle_translation::SubtitleTranslationQueue>>;

fn apply_subtitle_translation(
    app: &AppHandle,
    snapshot: &mut OverlayCaptionSnapshot,
    max_width: Option<f64>,
) {
    let Some(state) = app.try_state::<SubtitleTranslationState>() else {
        return;
    };
    let settings = app
        .state::<BackendState>()
        .lock()
        .map(|backend| backend.settings())
        .unwrap_or_default();
    let request =
        wakenote::subtitle_translation::CaptionTranslationRequest::new(snapshot, &settings);
    let (start, translated, waiting) = {
        let Ok(mut queue) = state.lock() else {
            return;
        };
        if let Some(request) = request {
            let start = queue.submit(request.clone());
            (
                start,
                queue.translated_text(&request).map(str::to_string),
                queue.is_waiting(&request),
            )
        } else {
            queue.clear();
            (false, None, false)
        }
    };
    if let Some(captions) = app.try_state::<OverlayCaptionState>()
        && let Ok(mut runtime) = captions.lock()
        && runtime.set_translation_pending(waiting)
        && snapshot.source != OverlayCaptionSource::Preview
    {
        *snapshot = runtime.snapshot();
    }
    if let Some(text) = translated {
        snapshot.text = StableCaptionPager::default()
            .update_for_max_width(
                &text,
                &snapshot.style,
                max_width.unwrap_or(snapshot.style.max_width_px as f64),
            )
            .text;
    }
    if start {
        let app = app.clone();
        let state = state.inner().clone();
        tauri::async_runtime::spawn(async move {
            let client = ReqwestChatClient::default();
            loop {
                tokio::time::sleep(Duration::from_millis(350)).await;
                let next = state.lock().ok().and_then(|mut queue| queue.take_next());
                let Some((request, cancellation)) = next else {
                    break;
                };
                let target = app
                    .state::<BackendState>()
                    .lock()
                    .map_err(|error| error.to_string())
                    .and_then(|backend| {
                        backend.chat_target(request.settings.text_transform_provider)
                    });
                let result = match target {
                    Ok(target) => wakenote::text_transform::transform_text_with_client(
                        &client,
                        &request.settings,
                        &target,
                        &wakenote::text_transform::TextTransformRequest {
                            kind: wakenote::text_transform::TextTransformKind::Translate,
                            text: request.text.clone(),
                            target_language: Some(request.settings.subtitle_translation_language),
                            mode: None,
                        },
                        &cancellation,
                    )
                    .await
                    .map(|result| result.text),
                    Err(error) => Err(error),
                };
                let accepted = state
                    .lock()
                    .map(|mut queue| queue.complete(&request, result.clone()))
                    .unwrap_or(false);
                if accepted {
                    if let Err(error) = result {
                        let _ = app.emit("text-transform-error", format!("Subtitle translation failed: {error}. The original text remains available."));
                    }
                    if let Some(snapshot) = current_caption_snapshot(&app) {
                        publish_overlay_caption_snapshot(&app, snapshot, "subtitle translation");
                    }
                }
            }
        });
    }
}
type TextTransformJobs =
    Mutex<std::collections::HashMap<String, tokio_util::sync::CancellationToken>>;

#[tauri::command]
async fn transform_text(
    state: State<'_, BackendState>,
    jobs: State<'_, TextTransformJobs>,
    request_id: String,
    request: wakenote::text_transform::TextTransformRequest,
) -> Result<wakenote::text_transform::TextTransformResult, String> {
    let _update_activity = RESTART_GATE.activity()?;
    if request_id.is_empty() || request_id.len() > 128 {
        return Err("Invalid text-processing request id".into());
    }
    let (settings, target) = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        let settings = backend.settings();
        let target = backend.chat_target(settings.text_transform_provider)?;
        (settings, target)
    };
    let cancellation = tokio_util::sync::CancellationToken::new();
    {
        let mut pending = jobs.lock().map_err(|error| error.to_string())?;
        if pending.contains_key(&request_id) {
            return Err("This text-processing request is already running".into());
        }
        if pending.len() >= 8 {
            return Err("Too many text-processing requests. Try again shortly.".into());
        }
        pending.insert(request_id.clone(), cancellation.clone());
    }
    let result = wakenote::text_transform::transform_text_with_client(
        &ReqwestChatClient::default(),
        &settings,
        &target,
        &request,
        &cancellation,
    )
    .await;
    if let Ok(mut pending) = jobs.lock() {
        pending.remove(&request_id);
    }
    result
}

#[tauri::command]
fn cancel_text_transform(
    jobs: State<'_, TextTransformJobs>,
    request_id: String,
) -> Result<(), String> {
    if let Some(token) = jobs
        .lock()
        .map_err(|error| error.to_string())?
        .get(&request_id)
    {
        token.cancel();
    }
    Ok(())
}

enum AutoTypeUpdate {
    Started,
    Partial(String),
    Final(String),
    Failed,
}

fn clear_auto_type(app: &AppHandle) {
    if let Some(state) = app.try_state::<AutoTypeState>()
        && let Ok(mut session) = state.lock()
    {
        session.clear();
    }
}

fn dispatch_auto_type(
    app: &AppHandle,
    source_key: &str,
    slot: Option<MicrophoneSlot>,
    chunk_id: u64,
    update: AutoTypeUpdate,
) {
    if !source_key.starts_with("microphone") || slot == Some(MicrophoneSlot::Secondary) {
        return;
    }
    let input_app = app.clone();
    let scheduled = app.run_on_main_thread(move || {
        let Some(state) = input_app.try_state::<AutoTypeState>() else {
            return;
        };
        let Ok(mut session) = state.lock() else {
            return;
        };
        let settings = input_app
            .try_state::<BackendState>()
            .and_then(|backend| backend.lock().ok().map(|backend| backend.settings()))
            .unwrap_or_default();
        if !settings.auto_transcript_input_enabled
            || settings.pause_all
            || !settings.recording_enabled
            || !settings.transcription_enabled
            || dictation_suppresses_vor_live_transcription(&input_app)
        {
            session.clear();
            return;
        }
        session.set_final_only(!settings.auto_type_streams_partials());
        let observed = match update {
            AutoTypeUpdate::Started => session.start(chunk_id),
            AutoTypeUpdate::Partial(text) => {
                session.partial(chunk_id, &text);
                Ok(())
            }
            AutoTypeUpdate::Final(text) => {
                session.finish(chunk_id, &text);
                Ok(())
            }
            AutoTypeUpdate::Failed => {
                session.discard(chunk_id);
                Ok(())
            }
        };
        let result = observed.and_then(|()| {
            session
                .flush(settings.auto_transcript_input_trailing_space, |text| {
                    wakenote::text_input::type_text_into_focused_cursor_with_clipboard(
                        text,
                        wakenote::text_input::ClipboardAfterInput::PreservePrevious,
                    )
                })
                .map_err(|error| {
                    if !settings.auto_type_streams_partials() {
                        format!(
                            "Auto-type could not type the final transcript ({error}). The transcript is saved in Transcripts."
                        )
                    } else {
                        error
                    }
                })
        });
        if let Err(error) = result {
            session.clear();
            debug_log::error(format!("[auto-type] {error}"));
            let _ = input_app.emit("auto-type-error", error);
        }
    });
    if let Err(error) = scheduled {
        clear_auto_type(app);
        let _ = app.emit(
            "auto-type-error",
            format!("Could not schedule auto-type: {error}"),
        );
    }
}
type OverlayCaptionState = Arc<Mutex<OverlayCaptionRuntime>>;
type SubtitlePreviewState = Arc<AtomicU64>;
type IntentionalQuitState = Arc<AtomicBool>;
/// Open system-audio stream handle (dropping it stops capture). Held alongside
/// the mic runtime so the two capture paths are independent. Managed as an
/// `Arc<Mutex<…>>` so the watcher thread and IPC commands share one handle.
type SystemCaptureState = Arc<Mutex<Option<Box<dyn AudioStreamHandle>>>>;
type SourceCaptureLifecycleState = Arc<Mutex<SourceCaptureLifecycle>>;
/// The recognized source currently detected on screen, threaded across polls by
/// the watcher and read by the capture commands.
type DetectedSourceState = Arc<Mutex<Option<DetectedSource>>>;
/// Source ids the user paused manually while the source remains detected.
type SourceCapturePauseState = Arc<Mutex<HashSet<String>>>;
type SourceMeetingMicrophoneLeaseState = Arc<Mutex<Option<SourceMeetingMicrophoneLease>>>;
/// Tracks the single in-flight long-form meeting job and its cancel flag.
/// Only one meeting transcribes at a time (one shared GPU context).
type MeetingState = Arc<Mutex<MeetingRuntime>>;
type ManualMeetingRecordingState = Arc<Mutex<ManualMeetingRecordingRuntime>>;

#[derive(Debug, Clone, PartialEq, Eq)]
struct SourceMeetingMicrophoneLease {
    source_id: String,
    generation: u64,
    auto_started: bool,
    user_owned: bool,
}
type TranscriptionCostState = Arc<Mutex<TranscriptionCostLedger>>;
type LlmRunState = Arc<Mutex<LlmRunRuntime>>;
type MicrophoneLevelState = Arc<MicrophoneLevelService<PlatformVolumeBackend>>;
type TrayPresentationCache = Mutex<Option<TrayPresentationSnapshot>>;
type TrayLevelTitleState = Mutex<TrayLevelTitle>;

const EVENT_DICTIONARY_CHANGED: &str = "dictionary-changed";
const EVENT_DICTIONARY_FILE_ERROR: &str = "dictionary-file-error";
const MICROPHONE_INPUT_LEVELS_CHANGED_EVENT: &str = "microphone-input-levels-changed";
#[derive(Debug, Clone, PartialEq)]
enum DictionaryApplyOutcome {
    Unchanged,
    Changed(Box<AppSettings>),
    Invalid(DictionaryFileError),
}

fn apply_dictionary_poll(backend: &mut AppBackend, poll: DictionaryPoll) -> DictionaryApplyOutcome {
    match poll {
        DictionaryPoll::Unchanged => DictionaryApplyOutcome::Unchanged,
        DictionaryPoll::Changed(dictionary) => {
            let settings = backend.update_settings(SettingsPatch {
                dictionary: Some(dictionary),
                ..Default::default()
            });
            DictionaryApplyOutcome::Changed(Box::new(settings))
        }
        DictionaryPoll::Invalid(error) => DictionaryApplyOutcome::Invalid(error),
    }
}

fn initialize_dictionary_file(
    backend: &mut AppBackend,
    path: PathBuf,
) -> (DictionaryFileStore, DictionaryApplyOutcome) {
    let mut store = DictionaryFileStore::new(path);
    let current = backend.settings().dictionary;
    let outcome = match store.ensure(&current) {
        Ok(poll) => apply_dictionary_poll(backend, poll),
        Err(error) => DictionaryApplyOutcome::Invalid(error),
    };
    (store, outcome)
}

fn emit_dictionary_outcome(
    app: &AppHandle,
    outcome: &DictionaryApplyOutcome,
    status: &DictionaryFileStatus,
) {
    let event = match outcome {
        DictionaryApplyOutcome::Unchanged => return,
        DictionaryApplyOutcome::Changed(_) => EVENT_DICTIONARY_CHANGED,
        DictionaryApplyOutcome::Invalid(_) => EVENT_DICTIONARY_FILE_ERROR,
    };
    if let Err(error) = app.emit(event, status.clone()) {
        log_error!("[dictionary-file] could not emit {event}: {error}");
    }
}

fn spawn_dictionary_file_watcher(
    app: AppHandle,
    backend_state: BackendState,
    dictionary_state: DictionaryFileState,
) {
    thread::spawn(move || {
        loop {
            thread::sleep(Duration::from_secs(1));
            let current = match backend_state.lock() {
                Ok(backend) => backend.settings().dictionary,
                Err(error) => {
                    log_error!("[dictionary-file] backend lock failed: {error}");
                    continue;
                }
            };
            let (poll, status) = match dictionary_state.lock() {
                Ok(mut store) => {
                    let poll = store.poll(&current);
                    let status = store.status();
                    (poll, status)
                }
                Err(error) => {
                    log_error!("[dictionary-file] store lock failed: {error}");
                    continue;
                }
            };
            let outcome = match backend_state.lock() {
                Ok(mut backend) => apply_dictionary_poll(&mut backend, poll),
                Err(error) => {
                    log_error!("[dictionary-file] backend apply lock failed: {error}");
                    continue;
                }
            };
            emit_dictionary_outcome(&app, &outcome, &status);
        }
    });
}

#[derive(Default)]
struct MeetingRuntime {
    /// Id of the meeting currently being processed, if any.
    current: Option<String>,
    /// Cancel flag for the current job, checked between segments.
    cancel: Option<Arc<AtomicBool>>,
    /// Meeting jobs waiting for the shared transcription worker.
    queued: VecDeque<MeetingJobSpec>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum ManualMeetingRecordingPhase {
    Off,
    Recording,
    Error,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum ManualMeetingStopReason {
    Manual,
    MaximumDuration,
    ApplicationQuit,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
struct ManualMeetingRecordingStatus {
    generation: u64,
    state: ManualMeetingRecordingPhase,
    meeting_id: Option<String>,
    started_at: Option<String>,
    elapsed_ms: u64,
    remaining_ms: u64,
    inputs: Vec<String>,
    stop_reason: Option<ManualMeetingStopReason>,
    error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
struct StartMeetingTranscriptionRequest {
    model_id: String,
    language: TranscriptionLanguage,
    #[serde(default)]
    language_hints: Option<Vec<TranscriptionLanguage>>,
    streaming_enabled: bool,
    speaker_separation_enabled: bool,
}

#[derive(Default)]
struct ManualMeetingRecordingRuntime {
    generation: u64,
    session: Option<ManualMeetingSession>,
    last_meeting_id: Option<String>,
    last_stop_reason: Option<ManualMeetingStopReason>,
    error: Option<String>,
}

struct ManualMeetingSession {
    generation: u64,
    meeting_id: String,
    started_at: DateTime<Utc>,
    started_instant: Instant,
    microphone: LiveCaptureRuntime<CpalAudioInput>,
    system: LiveCaptureRuntime<SystemAudioInput>,
    writer: Option<ManualMeetingWriter>,
    /// Dropping it ends the thread that waits for the maximum duration.
    _deadline: mpsc::Sender<()>,
}

impl ManualMeetingRecordingRuntime {
    fn status(&self, now: Instant) -> ManualMeetingRecordingStatus {
        let (state, meeting_id, started_at, elapsed_ms, remaining_ms) =
            if let Some(session) = self.session.as_ref() {
                let elapsed = now.saturating_duration_since(session.started_instant);
                (
                    if session
                        .writer
                        .as_ref()
                        .is_some_and(ManualMeetingWriter::overflowed)
                    {
                        ManualMeetingRecordingPhase::Error
                    } else {
                        ManualMeetingRecordingPhase::Recording
                    },
                    Some(session.meeting_id.clone()),
                    Some(session.started_at.to_rfc3339()),
                    elapsed.as_millis().min(u64::MAX as u128) as u64,
                    MAX_MANUAL_MEETING_DURATION
                        .saturating_sub(elapsed)
                        .as_millis()
                        .min(u64::MAX as u128) as u64,
                )
            } else {
                (
                    if self.error.is_some() {
                        ManualMeetingRecordingPhase::Error
                    } else {
                        ManualMeetingRecordingPhase::Off
                    },
                    self.last_meeting_id.clone(),
                    None,
                    0,
                    MAX_MANUAL_MEETING_DURATION.as_millis() as u64,
                )
            };
        ManualMeetingRecordingStatus {
            generation: self.generation,
            state,
            meeting_id,
            started_at,
            elapsed_ms,
            remaining_ms,
            inputs: vec!["Microphone".to_string(), "System Audio".to_string()],
            stop_reason: self.last_stop_reason,
            error: self.error.clone(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct MeetingJobSpec {
    id: String,
    save_root: PathBuf,
    model_directory: PathBuf,
    model_id: String,
    fallback_model_id: Option<String>,
    suppress_low_confidence: bool,
    dictionary: DictionaryContext,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum MeetingJobScheduleOutcome {
    Started,
    Queued,
    AlreadyScheduled,
}

fn schedule_meeting_job(
    runtime: &mut MeetingRuntime,
    job: MeetingJobSpec,
    queue_if_busy: bool,
) -> Result<(MeetingJobScheduleOutcome, Option<Arc<AtomicBool>>), String> {
    if runtime.current.as_deref() == Some(job.id.as_str())
        || runtime.queued.iter().any(|queued| queued.id == job.id)
    {
        return Ok((MeetingJobScheduleOutcome::AlreadyScheduled, None));
    }

    if let Some(current) = runtime.current.as_ref() {
        if !queue_if_busy {
            return Err(format!(
                "Another meeting ({current}) is being processed. Try again after it finishes."
            ));
        }
        runtime.queued.push_back(job);
        return Ok((MeetingJobScheduleOutcome::Queued, None));
    }

    let cancel = Arc::new(AtomicBool::new(false));
    runtime.current = Some(job.id);
    runtime.cancel = Some(cancel.clone());
    Ok((MeetingJobScheduleOutcome::Started, Some(cancel)))
}

fn complete_meeting_job(
    runtime: &mut MeetingRuntime,
    completed_id: &str,
) -> Option<(MeetingJobSpec, Arc<AtomicBool>)> {
    if runtime.current.as_deref() != Some(completed_id) {
        return None;
    }

    let Some(next_job) = runtime.queued.pop_front() else {
        runtime.current = None;
        runtime.cancel = None;
        return None;
    };
    let next_cancel = Arc::new(AtomicBool::new(false));
    runtime.current = Some(next_job.id.clone());
    runtime.cancel = Some(next_cancel.clone());
    Some((next_job, next_cancel))
}

#[derive(Debug, Clone)]
struct TrayPresentationUpdate {
    settings: AppSettings,
    status: AppStatus,
    dictation_stage: DictationStage,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct TrayPresentationSnapshot {
    runtime: TrayRuntimePresentation,
    menu: TrayMenuPresentation,
    show_menu_on_left_click: bool,
    dictation_stage: DictationStage,
    level_replaces_icon: bool,
}

/// Menu bar level readout requested by the latest audio status.
#[derive(Debug, Default)]
struct TrayLevelTitle {
    desired: Option<String>,
    changed_at: Option<Instant>,
    /// Status color while the level stands in for the dot; `None` keeps the label color.
    color: Option<[u8; 3]>,
}

impl TrayLevelTitle {
    /// Records `title` and reports whether the menu bar must be updated.
    /// Showing and hiding apply at once; level changes are throttled.
    fn advance(&mut self, title: Option<String>, now: Instant) -> bool {
        if self.desired == title {
            return false;
        }
        let throttled = self.desired.is_some()
            && title.is_some()
            && self.changed_at.is_some_and(|changed_at| {
                now.duration_since(changed_at) < TRAY_LEVEL_TITLE_INTERVAL
            });
        if throttled {
            return false;
        }
        self.desired = title;
        self.changed_at = Some(now);
        true
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
enum SourceCaptureLifecycle {
    #[default]
    Idle,
    Starting {
        source_id: String,
        attempt: u8,
    },
    Running {
        source_id: String,
    },
    Stopping {
        source_id: String,
    },
    Failed {
        source_id: String,
        failed_at: Instant,
        attempts: u8,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum SourceCaptureStartDecision {
    Start { attempt: u8 },
    AlreadyStarting,
    AlreadyRunning,
    Stopping,
    BackingOff { retry_after: Duration },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SourceCaptureAttemptOutcome {
    Started,
    AlreadyCapturing,
    Deferred,
}

#[derive(Debug, Clone, PartialEq)]
struct SourceCaptureAttemptResult {
    status: AppStatus,
    outcome: SourceCaptureAttemptOutcome,
}

trait SourceCaptureStreamStarter {
    fn start_source_capture_stream(
        &mut self,
        source: &DetectedSource,
        sample_rate: u32,
        on_frame: Arc<dyn Fn(AudioFrame) + Send + Sync>,
    ) -> Result<Box<dyn AudioStreamHandle>, LiveCaptureError>;
}

struct SystemAudioStreamStarter;

impl SourceCaptureStreamStarter for SystemAudioStreamStarter {
    fn start_source_capture_stream(
        &mut self,
        source: &DetectedSource,
        sample_rate: u32,
        on_frame: Arc<dyn Fn(AudioFrame) + Send + Sync>,
    ) -> Result<Box<dyn AudioStreamHandle>, LiveCaptureError> {
        let mut input = SystemAudioInput::new();
        input.set_target_app(source.pid, source.app_name.clone());
        let mut runtime = LiveCaptureRuntime::new(input);
        runtime.start(
            AudioInputConfig {
                device_id: source.source_id.clone(),
                sample_rate: Some(sample_rate),
                label_hint: None,
                core_audio_uid: None,
            },
            move |frame| on_frame(frame),
        )?;
        Ok(Box::new(runtime))
    }
}

const EVENT_LIVE_STARTED: &str = "live-transcript-started";
const EVENT_LIVE_PARTIAL: &str = "live-transcript-partial";
const EVENT_LIVE_COMMITTED: &str = "live-transcript-committed";
const EVENT_LIVE_FINAL: &str = "live-transcript-final";
const EVENT_LIVE_FAILED: &str = "live-transcript-failed";
const EVENT_TRANSCRIPTION_MODEL_FALLBACK: &str = "transcription-model-fallback";
const EVENT_TRANSCRIPTION_COST_UPDATED: &str = "transcription-cost-updated";
const EVENT_MANUAL_MEETING_RECORDING_STATE: &str = "manual-meeting-recording-state";
const MAX_MANUAL_MEETING_DURATION: Duration = Duration::from_secs(5 * 60 * 60);
const ACTIVITY_DELETE_WORKER_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const EVENT_SOURCE_DETECTED: &str = "source-detected";
const EVENT_SOURCE_ENDED: &str = "source-ended";
const EVENT_SOURCE_CAPTURE_STARTED: &str = "source-capture-started";
const EVENT_SOURCE_CAPTURE_STOPPED: &str = "source-capture-stopped";
const EVENT_SOURCE_CAPTURE_ERROR: &str = "source-capture-error";
const EVENT_MEETING_PROGRESS: &str = "meeting-progress";
const EVENT_MEETING_SEGMENT: &str = "meeting-segment-committed";
const EVENT_MEETING_FINISHED: &str = "meeting-finished";
const EVENT_LLM_REPORT_RUN_UPDATED: &str = "llm-report-run-updated";
/// How often the watcher re-enumerates windows while the feature is enabled.
const SOURCE_WATCH_INTERVAL: Duration = Duration::from_secs(5);
const SOURCE_WATCH_DIAGNOSTIC_INTERVAL: Duration = Duration::from_secs(60);
const MAIN_WINDOW_LABEL: &str = "main";
const CLOSE_SETTINGS_WINDOW_MENU_ID: &str = "close-settings-window";
const ZOOM_IN_MENU_ID: &str = "zoom-in";
const ZOOM_OUT_MENU_ID: &str = "zoom-out";
const ACTUAL_SIZE_MENU_ID: &str = "actual-size";
/// The narrowest page every row still fits in. The default window shows 300%.
const MAIN_WINDOW_NARROWEST_PAGE: f64 = 340.0;
const MAIN_WINDOW_WIDTH: f64 = 1040.0;
const MAIN_WINDOW_HEIGHT: f64 = 922.0;
const MAIN_WINDOW_MIN_WIDTH: f64 = 760.0;
const MAIN_WINDOW_MIN_HEIGHT: f64 = 640.0;
/// How long we wait for cpal's `host.input_devices()` enumeration to
/// finish before giving up with "audio device lookup did not finish
/// within N seconds". cpal blocks on CoreAudio on macOS, which can
/// take several seconds the first time after a sleep/wake cycle or
/// when many Bluetooth devices are advertising. 2s was too aggressive
/// — bumped to 5s.
const AUDIO_DEVICE_RESOLVE_TIMEOUT: Duration = Duration::from_secs(5);
const LAUNCH_AUTO_START_RETRY_DELAY_SECS: [u64; 6] = [2, 5, 10, 20, 30, 60];
const OVERLAY_LEVEL_EMIT_INTERVAL: Duration = Duration::from_millis(50);
const TRAY_LEVEL_TITLE_INTERVAL: Duration = Duration::from_millis(250);
const MAX_PARALLEL_TRANSCRIPTIONS: usize = 1;
const MIC_RECOVERY_TICK_INTERVAL: Duration = Duration::from_millis(500);
const SOURCE_CAPTURE_RETRY_DELAYS: [Duration; 3] = [
    Duration::from_secs(2),
    Duration::from_secs(5),
    Duration::from_secs(10),
];
/// A call window is also gone while another tab is in front, so recording goes
/// on until neither side has been heard for this long.
const SOURCE_CAPTURE_SOUND_HOLD: Duration = Duration::from_secs(120);
/// Sleep inserted between a watchdog-driven `stop` and the immediately
/// following `start`. macOS CoreAudio occasionally retains wedged state
/// when a device is reopened the instant after it's released; a brief
/// pause lets the driver drop its handles and avoids re-opening into the
/// same wedged stream.
const MIC_RECOVERY_SETTLING_DELAY: Duration = Duration::from_millis(200);
/// After this many consecutive watchdog escalations without a single
/// non-silent frame, surface a UI warning so the user knows the watchdog
/// is fighting (and that pressing Refresh or changing priority may help).
const MIC_WEDGE_WARNING_THRESHOLD: u32 = 4;
const DEFAULT_RECENT_TRANSCRIPT_LIMIT: usize = 50;
const MAX_RECENT_TRANSCRIPT_LIMIT: usize = 5_000;

#[derive(Debug, Clone, Serialize)]
struct LiveStartedPayload {
    source_key: String,
    source_label: String,
    microphone_slot: Option<MicrophoneSlot>,
    chunk_id: u64,
    started_at: String,
}

#[derive(Debug, Clone, Serialize)]
struct LivePartialPayload {
    source_key: String,
    source_label: String,
    microphone_slot: Option<MicrophoneSlot>,
    chunk_id: u64,
    text: String,
}

#[derive(Debug, Clone, Serialize)]
struct LiveCommittedPayload {
    source_key: String,
    source_label: String,
    microphone_slot: Option<MicrophoneSlot>,
    chunk_id: u64,
    audio_path: String,
    will_transcribe: bool,
}

#[derive(Debug, Clone, Serialize)]
struct LiveFinalPayload {
    source_key: String,
    source_label: String,
    microphone_slot: Option<MicrophoneSlot>,
    chunk_id: Option<u64>,
    audio_path: String,
    recorded_at: String,
    text: String,
}

#[derive(Debug, Clone, Serialize)]
struct LiveFailedPayload {
    source_key: String,
    source_label: String,
    microphone_slot: Option<MicrophoneSlot>,
    chunk_id: Option<u64>,
    audio_path: String,
    recorded_at: String,
    error: String,
}

#[derive(Debug, Clone, Serialize)]
struct TranscriptionModelFallbackPayload<'a> {
    requested_model_id: &'a str,
    effective_model_id: &'a str,
    reason: QueueIssueCode,
}

fn emit_transcription_model_fallback(
    app: &AppHandle,
    requested_model_id: &str,
    effective_model_id: &str,
    reason: QueueIssueCode,
) {
    log_event!(
        "[wakenote] model fallback requested={requested_model_id} effective={effective_model_id} reason={reason:?}"
    );
    if let Err(error) = app.emit(
        EVENT_TRANSCRIPTION_MODEL_FALLBACK,
        TranscriptionModelFallbackPayload {
            requested_model_id,
            effective_model_id,
            reason,
        },
    ) {
        log_error!("[wakenote] WARN emit model fallback failed: {error}");
    }
}

fn fallback_notice(app: AppHandle) -> FallbackNotice {
    Arc::new(move |requested, effective, reason| {
        emit_transcription_model_fallback(&app, requested, effective, reason);
    })
}

/// Requests to show the overlay window. A delayed hide compares this count, so
/// it never hides something that was shown after it was scheduled.
static OVERLAY_SHOW_REQUESTS: AtomicU64 = AtomicU64::new(0);
/// What the Dictation bubble shows now.
static DICTATION_BUBBLE: Mutex<Option<(overlay::DictationOverlayState, Option<String>)>> =
    Mutex::new(None);
/// The Dictation bubble fades out in 160 ms after Dictation ends.
const DICTATION_BUBBLE_EXIT: Duration = Duration::from_millis(180);

/// Whether a caption may move, resize, or hide the overlay window. The bubble
/// shares that window, so only Dictation's own text may take its place, and
/// nothing may hide the window under it.
fn caption_may_change_overlay_window(
    stage: DictationStage,
    source: OverlayCaptionSource,
    caption_visible: bool,
    bubble_shown: bool,
) -> bool {
    match stage {
        DictationStage::Idle => !bubble_shown,
        DictationStage::Transcribing => {
            caption_visible && source == OverlayCaptionSource::Dictation
        }
        DictationStage::Recording => false,
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum DictationCaptionUpdate {
    Partial(String),
    Final { audio_path: PathBuf, text: String },
}

fn apply_dictation_caption_update<B: AudioInputBackend + Default>(
    dictation_state: &Arc<Mutex<DictationRuntime<B>>>,
    caption_state: &OverlayCaptionState,
    operation_id: u64,
    update: DictationCaptionUpdate,
    settings: &AppSettings,
) -> Option<OverlayCaptionSnapshot> {
    if !settings.dictation_subtitles_enabled() {
        return None;
    }
    let update_has_text = match &update {
        DictationCaptionUpdate::Partial(text) | DictationCaptionUpdate::Final { text, .. } => {
            text.split_whitespace().next().is_some()
        }
    };
    if !update_has_text {
        return None;
    }
    let dictation = dictation_state.lock().ok()?;
    if dictation.stage() != DictationStage::Transcribing
        || dictation.current_operation_id() != Some(operation_id)
    {
        return None;
    }

    let position = settings.effective_dictation_subtitle_position();
    let style = settings.floating_overlay_caption_style();
    let mut runtime = caption_state.lock().ok()?;
    let changed = match update {
        DictationCaptionUpdate::Partial(text) => runtime.show_partial_for_source(
            OverlayCaptionSource::Dictation,
            operation_id,
            text,
            position,
            style,
        ),
        DictationCaptionUpdate::Final { audio_path, text } => runtime.show_final_for_source(
            OverlayCaptionSource::Dictation,
            Some(operation_id),
            audio_path,
            text,
            position,
            style,
        ),
    };
    changed.then(|| runtime.snapshot())
}

fn current_dictation_caption_settings(app: &AppHandle, fallback: &AppSettings) -> AppSettings {
    app.try_state::<BackendState>()
        .and_then(|state| state.lock().ok().map(|backend| backend.settings()))
        .unwrap_or_else(|| fallback.clone())
}

fn publish_dictation_partial(
    app: &AppHandle,
    operation_id: u64,
    text: impl Into<String>,
    fallback_settings: &AppSettings,
) -> bool {
    let Some(dictation_state) = app.try_state::<DictationState>() else {
        return false;
    };
    let Some(caption_state) = app.try_state::<OverlayCaptionState>() else {
        return false;
    };
    let settings = current_dictation_caption_settings(app, fallback_settings);
    let snapshot = apply_dictation_caption_update(
        dictation_state.inner(),
        caption_state.inner(),
        operation_id,
        DictationCaptionUpdate::Partial(text.into()),
        &settings,
    );
    let Some(snapshot) = snapshot else {
        return false;
    };
    publish_overlay_caption_snapshot(app, snapshot, "Dictation partial caption");
    true
}

fn publish_dictation_final(
    app: &AppHandle,
    operation_id: u64,
    audio_path: PathBuf,
    text: impl Into<String>,
    fallback_settings: &AppSettings,
) -> bool {
    let Some(dictation_state) = app.try_state::<DictationState>() else {
        return false;
    };
    let Some(caption_state) = app.try_state::<OverlayCaptionState>() else {
        return false;
    };
    let settings = current_dictation_caption_settings(app, fallback_settings);
    let snapshot = apply_dictation_caption_update(
        dictation_state.inner(),
        caption_state.inner(),
        operation_id,
        DictationCaptionUpdate::Final {
            audio_path,
            text: text.into(),
        },
        &settings,
    );
    let Some(snapshot) = snapshot else {
        return false;
    };
    publish_overlay_caption_snapshot(app, snapshot, "Dictation final caption");
    true
}

fn hide_dictation_caption(app: &AppHandle) -> bool {
    let Some(caption_state) = app.try_state::<OverlayCaptionState>() else {
        return false;
    };
    let snapshot = caption_state.lock().ok().and_then(|mut runtime| {
        runtime
            .hide_source(OverlayCaptionSource::Dictation)
            .then(|| runtime.snapshot())
    });
    let Some(snapshot) = snapshot else {
        return false;
    };
    publish_overlay_caption_snapshot(app, snapshot, "Dictation caption cleanup");
    true
}

fn begin_subtitle_preview(state: &AtomicU64) -> u64 {
    loop {
        let current = state.load(Ordering::SeqCst);
        let token = (current & !1).wrapping_add(2) | 1;
        if state
            .compare_exchange(current, token, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
        {
            return token;
        }
    }
}

fn finish_subtitle_preview(state: &AtomicU64, token: u64) -> bool {
    state
        .compare_exchange(
            token,
            token.wrapping_add(1),
            Ordering::SeqCst,
            Ordering::SeqCst,
        )
        .is_ok()
}

fn subtitle_preview_is_active(state: &AtomicU64) -> bool {
    state.load(Ordering::SeqCst) & 1 == 1
}

fn caption_snapshot_for_publication(
    requested: OverlayCaptionSnapshot,
    current: Option<OverlayCaptionSnapshot>,
) -> OverlayCaptionSnapshot {
    if requested.source == OverlayCaptionSource::Preview {
        requested
    } else {
        current.unwrap_or(requested)
    }
}

fn current_caption_snapshot(app: &AppHandle) -> Option<OverlayCaptionSnapshot> {
    app.try_state::<OverlayCaptionState>()
        .and_then(|state| state.lock().ok().map(|runtime| runtime.snapshot()))
}

fn latest_caption_snapshot_for_publication(
    app: &AppHandle,
    requested: OverlayCaptionSnapshot,
) -> OverlayCaptionSnapshot {
    if requested.source == OverlayCaptionSource::Preview {
        requested
    } else {
        caption_snapshot_for_publication(requested, current_caption_snapshot(app))
    }
}

fn publish_overlay_caption_snapshot(
    app: &AppHandle,
    snapshot: OverlayCaptionSnapshot,
    context: &'static str,
) {
    let app_for_task = app.clone();
    if let Err(error) = app.run_on_main_thread(move || {
        let mut snapshot = latest_caption_snapshot_for_publication(&app_for_task, snapshot);
        let needs_caption_layout = snapshot.visible
            && !snapshot.text.is_empty()
            && !matches!(snapshot.position, FloatingOverlayPosition::Off);
        let layout_context = needs_caption_layout
            .then(|| overlay::resolve_caption_layout_context(&app_for_task, &snapshot.style))
            .flatten();

        if needs_caption_layout && snapshot.source == OverlayCaptionSource::Preview {
            let mut pager = StableCaptionPager::default();
            snapshot.text = pager
                .update_for_max_width(
                    &snapshot.text,
                    &snapshot.style,
                    layout_context
                        .map(|context| context.effective_max_width_px)
                        .unwrap_or(snapshot.style.max_width_px as f64),
                )
                .text;
        } else if needs_caption_layout
            && let Some(state) = app_for_task.try_state::<OverlayCaptionState>()
            && let Ok(mut runtime) = state.lock()
        {
            runtime.set_effective_max_width(
                layout_context.map(|context| context.effective_max_width_px),
            );
            snapshot = runtime.snapshot();
        }

        snapshot = latest_caption_snapshot_for_publication(&app_for_task, snapshot);

        apply_subtitle_translation(&app_for_task, &mut snapshot,
            layout_context.map(|context| context.effective_max_width_px));

        let preview_protects_visible_window = !snapshot.visible
            && app_for_task
                .try_state::<SubtitlePreviewState>()
                .is_some_and(|state| subtitle_preview_is_active(state.inner()));
        if preview_protects_visible_window {
            return;
        }

        let expiry = app_for_task.try_state::<OverlayCaptionState>().and_then(|state| {
            let runtime_state = state.inner().clone();
            let generation = runtime_state
                .lock()
                .ok()
                .and_then(|mut runtime| runtime.take_expiry_generation_to_schedule());
            generation.map(|generation| (runtime_state, generation))
        });
        if let Some((runtime_state, generation)) = expiry {
            schedule_overlay_caption_hide(app_for_task.clone(), runtime_state, generation);
        }
        let is_visible = snapshot.visible
            && !snapshot.text.is_empty()
            && !matches!(snapshot.position, FloatingOverlayPosition::Off);
        let event_name = if is_visible {
            OVERLAY_CAPTION_UPDATED_EVENT
        } else {
            OVERLAY_CAPTION_HIDDEN_EVENT
        };
        let _ = app_for_task.emit(event_name, snapshot.clone());

        let dictation_stage = app_for_task
            .try_state::<DictationState>()
            .and_then(|state| state.lock().ok().map(|runtime| runtime.stage()))
            .unwrap_or(DictationStage::Idle);
        if !caption_may_change_overlay_window(
            dictation_stage,
            snapshot.source,
            is_visible,
            dictation_bubble().is_some(),
        ) {
            return;
        }

        if is_visible {
            OVERLAY_SHOW_REQUESTS.fetch_add(1, Ordering::SeqCst);
            if let Err(error) = overlay::show_caption_overlay(
                &app_for_task,
                snapshot.position,
                &snapshot.text,
                &snapshot.style,
                layout_context.map(|context| context.target_monitor),
            ) {
                log_error!("[overlay-caption] {context} show failed: {error}");
                if let Err(hide_error) = overlay::hide_overlay(&app_for_task) {
                    log_error!(
                        "[overlay-caption] {context} cleanup after show failure failed: {hide_error}"
                    );
                }
            }
        } else {
            let exit_duration = subtitle_exit_duration(snapshot.style.animation);
            if exit_duration.is_zero() {
                if let Err(error) = overlay::hide_overlay(&app_for_task) {
                    log_error!("[overlay-caption] {context} hide failed: {error}");
                }
            } else {
                schedule_overlay_window_hide(app_for_task.clone(), exit_duration, context);
            }
        }
    }) {
        log_error!("[overlay-caption] {context} schedule failed: {error}");
        if let Err(hide_error) = overlay::hide_overlay_on_main_thread(app, context) {
            log_error!(
                "[overlay-caption] {context} cleanup after schedule failure failed: {hide_error}"
            );
        }
    }
}

fn subtitle_exit_duration(animation: SubtitleAnimation) -> Duration {
    match animation {
        SubtitleAnimation::Instant => Duration::ZERO,
        SubtitleAnimation::Fade => Duration::from_millis(180),
        SubtitleAnimation::Dissolve => Duration::from_millis(240),
    }
}

/// Hides the overlay window once its content has faded out, unless something was
/// shown in the meantime.
fn schedule_overlay_window_hide(app: AppHandle, delay: Duration, context: &'static str) {
    let requests = OVERLAY_SHOW_REQUESTS.load(Ordering::SeqCst);
    thread::spawn(move || {
        thread::sleep(delay);
        let app_for_task = app.clone();
        if let Err(error) = app.run_on_main_thread(move || {
            if OVERLAY_SHOW_REQUESTS.load(Ordering::SeqCst) != requests {
                return;
            }
            if let Err(error) = overlay::hide_overlay(&app_for_task) {
                log_error!("[overlay-caption] {context} delayed hide failed: {error}");
            }
        }) {
            log_error!("[overlay-caption] {context} delayed hide schedule failed: {error}");
        }
    });
}

fn schedule_overlay_caption_hide(
    app: AppHandle,
    overlay_caption_state: OverlayCaptionState,
    generation: u64,
) {
    thread::spawn(move || {
        loop {
            let delay = overlay_caption_state
                .lock()
                .ok()
                .and_then(|runtime| runtime.hide_delay_for_generation(generation, Instant::now()));
            let Some(delay) = delay else {
                return;
            };
            if !delay.is_zero() {
                thread::sleep(delay);
                continue;
            }
            break;
        }
        let snapshot = overlay_caption_state.lock().ok().and_then(|mut runtime| {
            runtime
                .hide_if_generation(generation)
                .then(|| runtime.snapshot())
        });
        if let Some(snapshot) = snapshot {
            publish_overlay_caption_snapshot(&app, snapshot, "final hold elapsed");
        }
    });
}

/// Emitted on `source-detected` / `source-ended`, and reused inside the capture
/// status snapshot to describe the recognized source on screen.
#[derive(Debug, Clone, Serialize)]
struct SourcePayload {
    source_id: String,
    label: String,
    app_name: String,
}

impl From<&DetectedSource> for SourcePayload {
    fn from(source: &DetectedSource) -> Self {
        Self {
            source_id: source.source_id.clone(),
            label: source.label.clone(),
            app_name: source.app_name.clone(),
        }
    }
}

fn recording_source_label(source: &DetectedSource) -> String {
    if source.source_id.starts_with("custom-source-") {
        source.label.clone()
    } else {
        source.source_id.clone()
    }
}

fn source_capture_scope(_source: &DetectedSource) -> &'static str {
    "target-app"
}

/// Emitted on `source-capture-started` / `source-capture-stopped`.
#[derive(Debug, Clone, Serialize)]
struct SourceCapturePayload {
    source_id: String,
    label: String,
}

/// Emitted on `source-capture-error`.
#[derive(Debug, Clone, Serialize)]
struct SourceCaptureErrorPayload {
    source_id: String,
    error: String,
}

/// One recognized source returned by `list_recognized_sources`, with its
/// effective auto-prompt preference resolved against current settings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
struct RecognizedSourceInfo {
    id: String,
    label: String,
    description: String,
    auto_prompt: bool,
    title_patterns: Vec<String>,
    custom: bool,
}

/// Snapshot returned by `source_capture_status`.
#[derive(Debug, Clone, Serialize)]
struct SourceCaptureStatus {
    detected: Option<SourcePayload>,
    capturing: bool,
}

/// Map the built-in recognized sources to `RecognizedSourceInfo`, resolving each
/// source's effective auto-prompt against the given settings. Pure so it can be
/// unit-tested without a backend.
fn recognized_source_infos(settings: &AppSettings) -> Vec<RecognizedSourceInfo> {
    source_definitions(settings)
        .into_iter()
        .map(|source| RecognizedSourceInfo {
            auto_prompt: resolve_auto_prompt(settings, &source.id),
            id: source.id,
            label: source.label,
            description: source.description,
            title_patterns: source.title_patterns,
            custom: source.custom,
        })
        .collect()
}

struct TrayMenuItems {
    /// What the menu shows now, so an unchanged mode list is left alone.
    shown: Mutex<Option<TrayMenuPresentation>>,
    status: MenuItem<Wry>,
    recording: CheckMenuItem<Wry>,
    transcription: CheckMenuItem<Wry>,
    subtitles: CheckMenuItem<Wry>,
    auto_type: CheckMenuItem<Wry>,
    dictation: CheckMenuItem<Wry>,
    output_mode: Submenu<Wry>,
    dictation_translation: CheckMenuItem<Wry>,
    microphone: MenuItem<Wry>,
    model: MenuItem<Wry>,
    threshold: MenuItem<Wry>,
    pause: MenuItem<Wry>,
    cancel: MenuItem<Wry>,
    open: MenuItem<Wry>,
    copy_dictation: MenuItem<Wry>,
    reveal_save_folder: MenuItem<Wry>,
    quit: MenuItem<Wry>,
}

#[derive(Debug, Clone, Serialize)]
struct OpenRouterKeyStatus {
    configured: bool,
}

#[derive(Debug, Clone, Serialize)]
struct OpenAiKeyStatus {
    configured: bool,
}

#[derive(Debug, Clone, Serialize)]
struct SonioxKeyStatus {
    configured: bool,
}

#[tauri::command]
fn get_settings(state: State<'_, BackendState>) -> Result<AppSettings, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    Ok(backend.settings())
}

#[tauri::command]
fn get_live_webhook_stats(service: State<'_, Arc<WebhookService>>) -> WebhookStats {
    service.stats()
}

#[tauri::command]
async fn list_webhook_history(
    service: State<'_, Arc<WebhookService>>,
    page: u32,
    filter: HistoryFilter,
) -> Result<HistoryPage, String> {
    service.list_history(page, filter).await
}

#[tauri::command]
async fn get_webhook_history_detail(
    service: State<'_, Arc<WebhookService>>,
    event_id: String,
) -> Result<Option<HistoryDetail>, String> {
    service.history_detail(event_id).await
}

#[tauri::command]
async fn retry_webhook_history(
    service: State<'_, Arc<WebhookService>>,
    event_ids: Vec<String>,
) -> Result<RetryResult, String> {
    service.retry_history(event_ids).await
}

#[tauri::command]
fn dictionary_file_status(
    state: State<'_, DictionaryFileState>,
) -> Result<DictionaryFileStatus, String> {
    state
        .lock()
        .map(|store| store.status())
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn open_dictionary_file(state: State<'_, DictionaryFileState>) -> Result<(), String> {
    state
        .lock()
        .map_err(|error| error.to_string())?
        .open_in_default_editor()
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn reload_dictionary_file(
    app: AppHandle,
    backend_state: State<'_, BackendState>,
    dictionary_state: State<'_, DictionaryFileState>,
) -> Result<DictionaryFileStatus, String> {
    let current = backend_state
        .lock()
        .map_err(|error| error.to_string())?
        .settings()
        .dictionary;
    let (poll, status) = {
        let mut store = dictionary_state.lock().map_err(|error| error.to_string())?;
        let poll = store.reload(&current);
        let status = store.status();
        (poll, status)
    };
    let outcome = {
        let mut backend = backend_state.lock().map_err(|error| error.to_string())?;
        apply_dictionary_poll(&mut backend, poll)
    };
    emit_dictionary_outcome(&app, &outcome, &status);
    Ok(status)
}

#[tauri::command]
fn load_list_visibility(state: State<'_, BackendState>) -> Result<ListVisibilityState, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    backend
        .load_list_visibility()
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn set_list_visibility(
    state: State<'_, BackendState>,
    request: SetListVisibilityRequest,
) -> Result<ListVisibilityState, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    backend
        .set_list_visibility(request)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn openrouter_key_status(state: State<'_, BackendState>) -> Result<OpenRouterKeyStatus, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    Ok(OpenRouterKeyStatus {
        configured: backend.openrouter_api_key_configured()?,
    })
}

#[tauri::command]
fn save_openrouter_api_key(
    state: State<'_, BackendState>,
    api_key: String,
) -> Result<OpenRouterKeyStatus, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    backend.save_openrouter_api_key(&api_key)?;
    Ok(OpenRouterKeyStatus { configured: true })
}

#[tauri::command]
fn delete_openrouter_api_key(
    state: State<'_, BackendState>,
) -> Result<OpenRouterKeyStatus, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    backend.delete_openrouter_api_key()?;
    Ok(OpenRouterKeyStatus { configured: false })
}

#[tauri::command]
fn openai_key_status(state: State<'_, BackendState>) -> Result<OpenAiKeyStatus, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    Ok(OpenAiKeyStatus {
        configured: backend.openai_api_key_configured()?,
    })
}

#[tauri::command]
fn save_openai_api_key(
    state: State<'_, BackendState>,
    api_key: String,
) -> Result<OpenAiKeyStatus, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    backend.save_openai_api_key(&api_key)?;
    Ok(OpenAiKeyStatus { configured: true })
}

#[tauri::command]
fn delete_openai_api_key(state: State<'_, BackendState>) -> Result<OpenAiKeyStatus, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    backend.delete_openai_api_key()?;
    Ok(OpenAiKeyStatus { configured: false })
}

#[tauri::command]
fn soniox_key_status(state: State<'_, BackendState>) -> Result<SonioxKeyStatus, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    Ok(SonioxKeyStatus {
        configured: backend.soniox_api_key_configured()?,
    })
}

#[tauri::command]
fn save_soniox_api_key(
    state: State<'_, BackendState>,
    api_key: String,
) -> Result<SonioxKeyStatus, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    backend.save_soniox_api_key(&api_key)?;
    Ok(SonioxKeyStatus { configured: true })
}

#[tauri::command]
fn delete_soniox_api_key(state: State<'_, BackendState>) -> Result<SonioxKeyStatus, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    backend.delete_soniox_api_key()?;
    Ok(SonioxKeyStatus { configured: false })
}

#[tauri::command]
fn custom_endpoint_status(
    state: State<'_, BackendState>,
) -> Result<Option<CustomEndpointStatus>, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    backend.custom_endpoint_status(EndpointKind::Transcription)
}

#[tauri::command]
fn save_custom_endpoint(
    state: State<'_, BackendState>,
    base_url: String,
    model: String,
    api_key: String,
) -> Result<CustomEndpointStatus, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    backend.save_custom_endpoint(EndpointKind::Transcription, &base_url, &model, &api_key)
}

#[tauri::command]
fn delete_custom_endpoint(state: State<'_, BackendState>) -> Result<(), String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    backend.delete_custom_endpoint(EndpointKind::Transcription)
}

#[tauri::command]
fn chat_endpoint_status(
    state: State<'_, BackendState>,
) -> Result<Option<CustomEndpointStatus>, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    backend.custom_endpoint_status(EndpointKind::Chat)
}

#[tauri::command]
fn save_chat_endpoint(
    state: State<'_, BackendState>,
    subtitles: State<'_, SubtitleTranslationState>,
    base_url: String,
    model: String,
    api_key: String,
) -> Result<CustomEndpointStatus, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    let status = backend.save_custom_endpoint(EndpointKind::Chat, &base_url, &model, &api_key)?;
    subtitles.lock().map_err(|error| error.to_string())?.clear();
    Ok(status)
}

#[tauri::command]
fn delete_chat_endpoint(
    state: State<'_, BackendState>,
    subtitles: State<'_, SubtitleTranslationState>,
) -> Result<(), String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    backend.delete_custom_endpoint(EndpointKind::Chat)?;
    subtitles.lock().map_err(|error| error.to_string())?.clear();
    Ok(())
}

#[tauri::command]
fn overlay_caption_snapshot(state: State<'_, OverlayCaptionState>) -> OverlayCaptionSnapshot {
    state
        .lock()
        .map(|runtime| runtime.snapshot())
        .unwrap_or_else(|_| OverlayCaptionRuntime::default().snapshot())
}

#[tauri::command]
fn preview_subtitle(
    app: AppHandle,
    state: State<'_, OverlayCaptionState>,
    backend_state: State<'_, BackendState>,
    preview_state: State<'_, SubtitlePreviewState>,
    patch: SettingsPatch,
) -> Result<OverlayCaptionSnapshot, String> {
    let mut settings = backend_state
        .lock()
        .map_err(|error| error.to_string())?
        .settings();
    settings.apply_patch(patch);
    let position = match settings.floating_overlay_position {
        FloatingOverlayPosition::Off => FloatingOverlayPosition::Top,
        position => position,
    };
    let style = settings.floating_overlay_caption_style();
    let preview_raw_text = "Subtitle preview · 자막 미리보기";
    let preview_hold = adaptive_caption_hold(preview_raw_text, style.duration_seconds);
    let preview_token = begin_subtitle_preview(preview_state.inner());
    let preview = OverlayCaptionSnapshot {
        generation: preview_token,
        visible: true,
        source: OverlayCaptionSource::Preview,
        phase: wakenote::overlay_caption::OverlayCaptionPhase::Partial,
        chunk_id: None,
        audio_path: None,
        text: preview_raw_text.to_string(),
        position,
        final_hold_ms: Some(preview_hold.as_millis() as u64),
        style,
    };
    publish_overlay_caption_snapshot(&app, preview.clone(), "subtitle preview");

    let app_for_restore = app.clone();
    let state_for_restore = state.inner().clone();
    let preview_state_for_restore = preview_state.inner().clone();
    thread::spawn(move || {
        thread::sleep(preview_hold);
        if !finish_subtitle_preview(&preview_state_for_restore, preview_token) {
            return;
        }
        let snapshot = state_for_restore
            .lock()
            .ok()
            .map(|runtime| runtime.snapshot());
        if let Some(snapshot) = snapshot {
            publish_overlay_caption_snapshot(
                &app_for_restore,
                snapshot,
                "subtitle preview elapsed",
            );
        }
    });

    Ok(preview)
}

#[tauri::command]
fn debug_show_overlay_caption(
    app: AppHandle,
    state: State<'_, OverlayCaptionState>,
    backend_state: State<'_, BackendState>,
    text: String,
) -> Result<OverlayCaptionSnapshot, String> {
    let style = backend_state
        .lock()
        .map_err(|error| error.to_string())?
        .settings()
        .floating_overlay_caption_style();
    let snapshot = {
        let mut runtime = state.lock().map_err(|error| error.to_string())?;
        runtime.show_partial(0, text, FloatingOverlayPosition::Top, style);
        runtime.snapshot()
    };
    publish_overlay_caption_snapshot(&app, snapshot.clone(), "debug show caption");
    Ok(snapshot)
}

#[tauri::command]
fn debug_hide_overlay_caption(
    app: AppHandle,
    state: State<'_, OverlayCaptionState>,
) -> Result<OverlayCaptionSnapshot, String> {
    let snapshot = {
        let mut runtime = state.lock().map_err(|error| error.to_string())?;
        runtime.hide();
        runtime.snapshot()
    };
    publish_overlay_caption_snapshot(&app, snapshot.clone(), "debug hide caption");
    Ok(snapshot)
}

fn maybe_show_debug_overlay_caption_from_env(app: &AppHandle) {
    let Ok(text) = std::env::var("WAKENOTE_DEBUG_OVERLAY_CAPTION") else {
        return;
    };
    let text = text.trim();
    if text.is_empty() {
        return;
    }
    let Some(state) = app.try_state::<OverlayCaptionState>() else {
        return;
    };
    let style = app
        .try_state::<BackendState>()
        .and_then(|state| {
            state
                .lock()
                .ok()
                .map(|backend| backend.settings().floating_overlay_caption_style())
        })
        .unwrap_or_else(|| AppSettings::default().floating_overlay_caption_style());
    let snapshot = state.lock().ok().map(|mut runtime| {
        runtime.show_partial(0, text, FloatingOverlayPosition::Top, style);
        runtime.snapshot()
    });
    if let Some(snapshot) = snapshot {
        publish_overlay_caption_snapshot(app, snapshot, "debug env caption");
    }
}

/// Escape cancels on its own thread, so a step can report itself after it was
/// cancelled. The window must end with the state that is true now.
fn emit_dictation_state(app: &AppHandle, mut payload: DictationStatePayload) {
    loop {
        let emitted = payload.state;
        let _ = app.emit(DICTATION_STATE_EVENT, payload);
        let current = app
            .try_state::<DictationState>()
            .and_then(|state| Some(state.lock().ok()?.payload(None)));
        match current {
            Some(current) if current.state != emitted => payload = current,
            _ => break,
        }
    }
    refresh_dictation_cancel_keys(app);
}

fn emit_permission_guidance(app: &AppHandle, payload: PermissionGuidancePayload) {
    if let Err(error) = app.emit(PERMISSION_GUIDANCE_EVENT, payload) {
        log_error!("[permissions] could not emit guidance: {error}");
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DictationCue {
    Start,
    Stop,
    End,
}

fn dictation_cue_resource_name(cue: DictationCue, sound: DictationCueSound) -> &'static str {
    match (cue, sound) {
        (DictationCue::Start, DictationCueSound::Original) => "dictation-start.wav",
        (DictationCue::Stop, DictationCueSound::Original) => "dictation-stop.wav",
        (DictationCue::End, DictationCueSound::Original) => "dictation-stop.wav",
        (DictationCue::Start, DictationCueSound::Alternative) => "dict-start-0.mp3",
        (DictationCue::Stop, DictationCueSound::Alternative) => "dict-start-0.mp3",
        (DictationCue::End, DictationCueSound::Alternative) => "dict-end-0.mp3",
    }
}

fn dictation_cue_sound(cue: DictationCue, settings: &AppSettings) -> DictationCueSound {
    match cue {
        DictationCue::Start => settings.dictation_start_sound,
        DictationCue::Stop => settings.dictation_stop_sound,
        DictationCue::End => settings.dictation_end_sound,
    }
}

fn dictation_cue_volume_arg(volume: DictationCueVolume) -> Option<&'static str> {
    match volume {
        DictationCueVolume::Muted => None,
        DictationCueVolume::Small => Some("0.55"),
        DictationCueVolume::Medium => Some("1.0"),
        DictationCueVolume::Large => Some("1.45"),
    }
}

fn play_dictation_cue(
    app: &AppHandle,
    cue: DictationCue,
    settings: &AppSettings,
) -> Result<(), String> {
    let Some(volume) = dictation_cue_volume_arg(settings.dictation_cue_volume) else {
        return Ok(());
    };
    let sound = dictation_cue_sound(cue, settings);
    let path = app
        .path()
        .resolve(
            dictation_cue_resource_name(cue, sound),
            BaseDirectory::Resource,
        )
        .map_err(|error| error.to_string())?;
    let volume = volume.parse::<f32>().unwrap_or(1.0);
    wakenote::host::play_audio_file(&path, volume)
}

fn spawn_dictation_cue_task(task: impl FnOnce() + Send + 'static) -> Result<(), String> {
    thread::Builder::new()
        .name("dictation-audio-cue".to_string())
        .spawn(task)
        .map(|_| ())
        .map_err(|error| format!("could not start dictation cue: {error}"))
}

fn play_dictation_cue_nonblocking_on_failure(
    app: &AppHandle,
    cue: DictationCue,
    settings: &AppSettings,
) {
    let app = app.clone();
    let settings = settings.clone();
    if let Err(error) = spawn_dictation_cue_task(move || {
        let cue_name = match cue {
            DictationCue::Start => "start",
            DictationCue::Stop => "stop",
            DictationCue::End => "end",
        };
        match play_dictation_cue(&app, cue, &settings) {
            Ok(()) => debug_log::event(format!("[dictation] cue={cue_name} completed")),
            Err(error) => {
                log_error!("[dictation] cue={cue_name} failed error={error}");
            }
        }
    }) {
        log_error!("[dictation] cue worker failed: {error}");
    }
}

fn dispatch_dictation_shortcut_event(
    app: &AppHandle,
    event: DictationShortcutEvent,
    action: ShortcutAction,
) {
    if app
        .state::<DictationShortcutSuspension>()
        .0
        .load(Ordering::SeqCst)
    {
        return;
    }
    if let Some(dispatcher) = app.try_state::<DictationShortcutDispatcher>()
        && let Err(error) = dispatcher.send((event, action))
    {
        log_error!("[dictation] shortcut dispatcher unavailable: {error}");
    }
}

fn spawn_dictation_shortcut_worker(app: AppHandle) -> Result<DictationShortcutDispatcher, String> {
    let (sender, receiver) = mpsc::channel();
    thread::Builder::new()
        .name("dictation-shortcut-events".to_string())
        .spawn(move || {
            while let Ok((event, action)) = receiver.recv() {
                match action {
                    ShortcutAction::Dictate(mode) => {
                        if let Err(error) = handle_dictation_shortcut_event(&app, event, mode) {
                            show_dictation_failure(&app, None, error);
                        }
                    }
                    _ if event == DictationShortcutEvent::Released => {}
                    ShortcutAction::NextMode => {
                        select_output_mode(&app, AppSettings::next_output_mode);
                    }
                    ShortcutAction::SelectMode(mode) => select_output_mode(&app, |_| mode),
                }
            }
        })
        .map_err(|error| format!("could not start the dictation shortcut worker: {error}"))?;
    Ok(sender)
}

enum DictationCancelKeyEvent {
    /// The dictation, the keys held for it, or the focused window changed.
    Changed,
    Pressed,
    Released,
}

fn refresh_dictation_cancel_keys(app: &AppHandle) {
    send_dictation_cancel_key_event(app, DictationCancelKeyEvent::Changed);
}

fn send_dictation_cancel_key_event(app: &AppHandle, event: DictationCancelKeyEvent) {
    if let Some(dispatcher) = app.try_state::<DictationCancelKeyDispatcher>() {
        let _ = dispatcher.send(event);
    }
}

fn wanted_dictation_cancel_keys(app: &AppHandle) -> Vec<Shortcut> {
    let Some((stage, held)) = app.try_state::<DictationState>().and_then(|state| {
        state
            .lock()
            .ok()
            .map(|runtime| (runtime.stage(), runtime.held_hotkey()))
    }) else {
        return Vec::new();
    };
    if stage == DictationStage::Idle {
        return Vec::new();
    }
    let focused = app
        .get_webview_window(MAIN_WINDOW_LABEL)
        .is_some_and(|window| window.is_focused().unwrap_or(false));
    let settings = app
        .try_state::<BackendState>()
        .and_then(|state| state.lock().ok().map(|backend| backend.settings()))
        .unwrap_or_default();
    dictation_cancel_shortcuts(&settings, stage, focused, held)
}

/// Registers and releases Escape on one thread, which reads the state after
/// every change, so changes that overlap still end with the right keys. Not on
/// the main thread: it would wait there while a microphone opens.
fn spawn_dictation_cancel_key_worker(
    app: AppHandle,
) -> Result<DictationCancelKeyDispatcher, String> {
    let (sender, receiver) = mpsc::channel();
    thread::Builder::new()
        .name("dictation-cancel-key".to_string())
        .spawn(move || {
            let mut keys = DictationCancelKeys::default();
            loop {
                let event = match keys.wait(Instant::now()) {
                    Some(limit) => receiver.recv_timeout(limit),
                    None => receiver
                        .recv()
                        .map_err(|_| mpsc::RecvTimeoutError::Disconnected),
                };
                match event {
                    Ok(DictationCancelKeyEvent::Changed) => {}
                    Ok(DictationCancelKeyEvent::Pressed) => {
                        keys.pressed(Instant::now());
                        if let Err(error) = cancel_dictation_runtime(&app) {
                            log_error!("[dictation] Escape could not cancel: {error}");
                        }
                    }
                    Ok(DictationCancelKeyEvent::Released) => keys.released(),
                    Err(mpsc::RecvTimeoutError::Timeout) => {}
                    Err(mpsc::RecvTimeoutError::Disconnected) => return,
                }
                keys.update(
                    &wanted_dictation_cancel_keys(&app),
                    Instant::now(),
                    |key| register_dictation_cancel_key(&app, key),
                    |key| {
                        app.global_shortcut()
                            .unregister(key)
                            .inspect_err(|error| {
                                log_error!("[dictation] could not release {key}: {error}");
                            })
                            .is_ok()
                    },
                );
            }
        })
        .map_err(|error| format!("could not start the dictation cancel key worker: {error}"))?;
    Ok(sender)
}

fn register_dictation_cancel_key(app: &AppHandle, key: Shortcut) -> bool {
    app.global_shortcut()
        .on_shortcut(key, |app, _, event| {
            send_dictation_cancel_key_event(
                app,
                match event.state {
                    ShortcutState::Pressed => DictationCancelKeyEvent::Pressed,
                    ShortcutState::Released => DictationCancelKeyEvent::Released,
                },
            );
        })
        .inspect_err(|error| {
            log_error!("[dictation] could not use {key} to cancel: {error}");
        })
        .is_ok()
}

enum ParsedDictationShortcut {
    Keyed(Shortcut),
    Modifiers(ModifierShortcut),
}

fn parse_dictation_shortcut(raw: &str) -> Result<(String, ParsedDictationShortcut), String> {
    let normalized = validate_dictation_shortcut(raw)?;
    if let Some(shortcut) = modifier_shortcut(&normalized)? {
        return Ok((normalized, ParsedDictationShortcut::Modifiers(shortcut)));
    }
    let shortcut = normalized
        .parse::<Shortcut>()
        .map_err(|error| format!("invalid dictation shortcut: {error}"))?;
    Ok((normalized, ParsedDictationShortcut::Keyed(shortcut)))
}

fn register_dictation_shortcut(
    app: &AppHandle,
    raw: &str,
    action: ShortcutAction,
) -> Result<(), String> {
    let (normalized, shortcut) = parse_dictation_shortcut(raw)?;
    let shortcut = match shortcut {
        ParsedDictationShortcut::Keyed(shortcut) => shortcut,
        ParsedDictationShortcut::Modifiers(shortcut) => {
            let ShortcutAction::Dictate(
                mode @ (DictationHotkeyMode::Hold | DictationHotkeyMode::Toggle),
            ) = action
            else {
                return Err(format!(
                    "'{normalized}' needs a main key along with the modifiers"
                ));
            };
            return app
                .state::<ModifierShortcutState>()
                .lock()
                .map_err(|error| error.to_string())?
                .register(shortcut, mode)
                .map_err(|error| {
                    format!("could not register dictation shortcut '{normalized}': {error}")
                });
        }
    };
    if app.global_shortcut().is_registered(shortcut) {
        return Err(format!(
            "dictation shortcut '{normalized}' is already registered"
        ));
    }
    app.global_shortcut()
        .on_shortcut(shortcut, move |app, registered, event| {
            if registered != &shortcut {
                return;
            }
            let event = match event.state {
                ShortcutState::Pressed => DictationShortcutEvent::Pressed,
                ShortcutState::Released => DictationShortcutEvent::Released,
            };
            dispatch_dictation_shortcut_event(app, event, action.clone());
        })
        .map_err(|error| format!("could not register dictation shortcut '{normalized}': {error}"))
}

fn unregister_dictation_shortcut(app: &AppHandle, raw: &str) -> Result<(), String> {
    let (normalized, shortcut) = parse_dictation_shortcut(raw)?;
    let shortcut = match shortcut {
        ParsedDictationShortcut::Keyed(shortcut) => shortcut,
        ParsedDictationShortcut::Modifiers(shortcut) => {
            app.state::<ModifierShortcutState>()
                .lock()
                .map_err(|error| error.to_string())?
                .unregister(shortcut);
            return Ok(());
        }
    };
    if !app.global_shortcut().is_registered(shortcut) {
        return Ok(());
    }
    app.global_shortcut()
        .unregister(shortcut)
        .map_err(|error| format!("could not unregister dictation shortcut '{normalized}': {error}"))
}

#[tauri::command]
fn suspend_dictation_shortcut(
    app: AppHandle,
    state: State<'_, BackendState>,
) -> Result<(), String> {
    let settings = state.lock().map_err(|error| error.to_string())?.settings();
    app.state::<DictationShortcutSuspension>()
        .0
        .store(true, Ordering::SeqCst);
    cancel_all_dictations(&app)?;
    for (shortcut, _) in active_dictation_shortcuts(&settings) {
        unregister_dictation_shortcut(&app, &shortcut)?;
    }
    app.state::<DictationState>()
        .lock()
        .map_err(|error| error.to_string())?
        .reset_hotkeys();
    Ok(())
}

#[tauri::command]
fn resume_dictation_shortcut(app: AppHandle, state: State<'_, BackendState>) -> Result<(), String> {
    let settings = state.lock().map_err(|error| error.to_string())?.settings();
    for (shortcut, action) in active_dictation_shortcuts(&settings) {
        if !is_dictation_shortcut_registered(&app, &shortcut)? {
            register_dictation_shortcut(&app, &shortcut, action)?;
        }
    }
    app.state::<DictationShortcutSuspension>()
        .0
        .store(false, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
fn enhanced_dictation_event(app: AppHandle, pressed: bool) -> Result<(), String> {
    let settings = app
        .state::<BackendState>()
        .lock()
        .map_err(|error| error.to_string())?
        .settings();
    if !settings.dictation_enabled || !settings.enhance_prompt_enabled {
        return Err("Enable Dictation and Enhanced Prompt in Settings first".into());
    }
    app.state::<DictationShortcutDispatcher>()
        .send((
            if pressed {
                DictationShortcutEvent::Pressed
            } else {
                DictationShortcutEvent::Released
            },
            ShortcutAction::Dictate(DictationHotkeyMode::Enhanced),
        ))
        .map_err(|error| error.to_string())
}

#[cfg(target_os = "macos")]
fn current_pressed_modifier_shortcut() -> Option<String> {
    let flags = CGEventSource::flags_state(CGEventSourceStateID::CombinedSessionState);
    ModifierShortcut::new(
        flags.contains(CGEventFlags::MaskControl),
        flags.contains(CGEventFlags::MaskAlternate),
        flags.contains(CGEventFlags::MaskShift),
        flags.contains(CGEventFlags::MaskCommand),
    )
    .canonical_string()
}

#[cfg(windows)]
fn current_pressed_modifier_shortcut() -> Option<String> {
    let (control, alt, shift, command) = windows_modifier_flags();
    ModifierShortcut::new(control, alt, shift, command).canonical_string()
}

#[cfg(not(any(target_os = "macos", windows)))]
fn current_pressed_modifier_shortcut() -> Option<String> {
    None
}

#[tauri::command]
fn pressed_modifier_shortcut() -> Option<String> {
    current_pressed_modifier_shortcut()
}

fn is_dictation_shortcut_registered(app: &AppHandle, raw: &str) -> Result<bool, String> {
    let (_, shortcut) = parse_dictation_shortcut(raw)?;
    match shortcut {
        ParsedDictationShortcut::Keyed(shortcut) => {
            Ok(app.global_shortcut().is_registered(shortcut))
        }
        ParsedDictationShortcut::Modifiers(shortcut) => app
            .state::<ModifierShortcutState>()
            .lock()
            .map_err(|error| error.to_string())
            .map(|runtime| runtime.is_registered(shortcut)),
    }
}

#[cfg(target_os = "macos")]
fn handle_modifier_shortcut_event(
    app: &AppHandle,
    runtime: &ModifierShortcutState,
    flags: CGEventFlags,
) {
    let logical = ModifierShortcut::new(
        flags.contains(CGEventFlags::MaskControl),
        flags.contains(CGEventFlags::MaskAlternate),
        flags.contains(CGEventFlags::MaskShift),
        flags.contains(CGEventFlags::MaskCommand),
    );
    let physical = [
        (PhysicalModifierKey::LeftControl, 59_u16),
        (PhysicalModifierKey::RightControl, 62_u16),
        (PhysicalModifierKey::LeftAlt, 58_u16),
        (PhysicalModifierKey::RightAlt, 61_u16),
        (PhysicalModifierKey::LeftShift, 56_u16),
        (PhysicalModifierKey::RightShift, 60_u16),
        (PhysicalModifierKey::LeftCommand, 55_u16),
        (PhysicalModifierKey::RightCommand, 54_u16),
    ]
    .into_iter()
    .filter_map(|(key, key_code)| {
        CGEventSource::key_state(CGEventSourceStateID::CombinedSessionState, key_code)
            .then_some(key)
    })
    .collect::<Vec<_>>();
    let pressed = match physical.as_slice() {
        [key] => ModifierShortcut::Physical(*key),
        _ => logical,
    };
    let events = runtime
        .lock()
        .map(|mut runtime| runtime.handle_modifiers(pressed))
        .unwrap_or_default();
    for (event, mode) in events {
        debug_log::event(format!("[dictation] modifier shortcut event={event:?}"));
        dispatch_dictation_shortcut_event(app, event, ShortcutAction::Dictate(mode));
    }
}

#[cfg(target_os = "macos")]
fn install_modifier_shortcut_monitors(
    app: &AppHandle,
    runtime: ModifierShortcutState,
) -> Result<(), String> {
    let app = app.clone();
    thread::Builder::new()
        .name("dictation-modifier-shortcut".to_string())
        .spawn(move || {
            loop {
                let flags = CGEventSource::flags_state(CGEventSourceStateID::CombinedSessionState);
                handle_modifier_shortcut_event(&app, &runtime, flags);
                thread::sleep(Duration::from_millis(15));
            }
        })
        .map(|_| ())
        .map_err(|error| format!("could not start the modifier shortcut monitor: {error}"))
}

#[cfg(windows)]
fn handle_windows_modifier_shortcut_event(app: &AppHandle, runtime: &ModifierShortcutState) {
    let (control, alt, shift, command) = windows_modifier_flags();
    let logical = ModifierShortcut::new(control, alt, shift, command);
    let physical = [
        (PhysicalModifierKey::LeftControl, 0xA2_i32),
        (PhysicalModifierKey::RightControl, 0xA3_i32),
        (PhysicalModifierKey::LeftAlt, 0xA4_i32),
        (PhysicalModifierKey::RightAlt, 0xA5_i32),
        (PhysicalModifierKey::LeftShift, 0xA0_i32),
        (PhysicalModifierKey::RightShift, 0xA1_i32),
        (PhysicalModifierKey::LeftCommand, 0x5B_i32),
        (PhysicalModifierKey::RightCommand, 0x5C_i32),
    ]
    .into_iter()
    .filter_map(|(key, vk)| windows_key_down(vk).then_some(key))
    .collect::<Vec<_>>();
    let pressed = match physical.as_slice() {
        [key] => ModifierShortcut::Physical(*key),
        _ => logical,
    };
    let events = runtime
        .lock()
        .map(|mut runtime| runtime.handle_modifiers(pressed))
        .unwrap_or_default();
    for (event, mode) in events {
        debug_log::event(format!("[dictation] modifier shortcut event={event:?}"));
        dispatch_dictation_shortcut_event(app, event, ShortcutAction::Dictate(mode));
    }
}

#[cfg(windows)]
fn windows_modifier_flags() -> (bool, bool, bool, bool) {
    (
        windows_key_down(0x11),
        windows_key_down(0x12),
        windows_key_down(0x10),
        windows_key_down(0x5B) || windows_key_down(0x5C),
    )
}

#[cfg(windows)]
fn windows_key_down(vk: i32) -> bool {
    unsafe { windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState(vk) as u16 & 0x8000 != 0 }
}

#[cfg(windows)]
fn install_modifier_shortcut_monitors(
    app: &AppHandle,
    runtime: ModifierShortcutState,
) -> Result<(), String> {
    let app = app.clone();
    thread::Builder::new()
        .name("dictation-modifier-shortcut".to_string())
        .spawn(move || {
            loop {
                handle_windows_modifier_shortcut_event(&app, &runtime);
                thread::sleep(Duration::from_millis(15));
            }
        })
        .map(|_| ())
        .map_err(|error| format!("could not start the modifier shortcut monitor: {error}"))
}

#[cfg(not(any(target_os = "macos", windows)))]
fn install_modifier_shortcut_monitors(
    _app: &AppHandle,
    _runtime: ModifierShortcutState,
) -> Result<(), String> {
    Ok(())
}

fn reconcile_dictation_shortcut_registration(
    app: &AppHandle,
    previous: &AppSettings,
    next: &AppSettings,
) -> Result<(), String> {
    let old = active_dictation_shortcuts(previous);
    let new = active_dictation_shortcuts(next);
    if old == new {
        return Ok(());
    }
    app.state::<DictationState>()
        .lock()
        .map_err(|error| error.to_string())?
        .reset_hotkeys();
    let mut installed: Vec<String> = Vec::new();
    let result = (|| {
        for (shortcut, _) in &old {
            unregister_dictation_shortcut(app, shortcut)?;
        }
        for (shortcut, action) in &new {
            register_dictation_shortcut(app, shortcut, action.clone())?;
            installed.push(shortcut.clone());
        }
        Ok(())
    })();
    if let Err(error) = result {
        for shortcut in installed {
            let _ = unregister_dictation_shortcut(app, &shortcut);
        }
        let mut failures = Vec::new();
        for (shortcut, action) in old {
            if !is_dictation_shortcut_registered(app, &shortcut).unwrap_or(false)
                && let Err(restore_error) = register_dictation_shortcut(app, &shortcut, action)
            {
                failures.push(restore_error);
            }
        }
        return Err(if failures.is_empty() {
            error
        } else {
            format!("{error}; shortcut restore failed: {}", failures.join("; "))
        });
    }
    Ok(())
}

fn dictation_bubble()
-> std::sync::MutexGuard<'static, Option<(overlay::DictationOverlayState, Option<String>)>> {
    DICTATION_BUBBLE
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
}

fn show_dictation_overlay(
    app: &AppHandle,
    state: overlay::DictationOverlayState,
    message: Option<String>,
) {
    {
        let mut bubble = dictation_bubble();
        // Escape cancels on its own thread, so a step can get here after it.
        let is_late = match state {
            overlay::DictationOverlayState::Recording => {
                dictation_stage(app) != DictationStage::Recording
            }
            overlay::DictationOverlayState::Transcribing => {
                dictation_stage(app) != DictationStage::Transcribing || is_bubble_message(&bubble)
            }
            _ => false,
        };
        if is_late {
            return;
        }
        OVERLAY_SHOW_REQUESTS.fetch_add(1, Ordering::SeqCst);
        *bubble = Some((state, message.clone()));
    }
    let (position, style) = app
        .try_state::<BackendState>()
        .and_then(|state| {
            state.lock().ok().map(|backend| {
                let settings = backend.settings();
                (
                    settings.dictation_bubble_position,
                    settings.dictation_overlay_style(),
                )
            })
        })
        .unwrap_or_default();
    let app_for_task = app.clone();
    if let Err(error) = app.run_on_main_thread(move || {
        // The bubble may have changed or ended while this waited.
        if *dictation_bubble() != Some((state, message.clone())) {
            return;
        }
        if let Err(error) =
            overlay::show_dictation_overlay(&app_for_task, state, message, position, style)
        {
            log_error!("[dictation] overlay update failed: {error}");
        }
    }) {
        log_error!("[dictation] overlay scheduling failed: {error}");
    }
}

/// A message stays in the bubble until it has been read, while the texts are
/// worked on.
fn is_bubble_message(bubble: &Option<(overlay::DictationOverlayState, Option<String>)>) -> bool {
    matches!(
        bubble,
        Some((
            overlay::DictationOverlayState::Error | overlay::DictationOverlayState::Notice,
            _
        ))
    )
}

fn dictation_stage(app: &AppHandle) -> DictationStage {
    app.try_state::<DictationState>()
        .and_then(|state| Some(state.lock().ok()?.stage()))
        .unwrap_or(DictationStage::Idle)
}

fn dictation_is_idle(app: &AppHandle) -> bool {
    dictation_stage(app) == DictationStage::Idle
}

fn dictation_is_newest(app: &AppHandle, operation_id: u64) -> bool {
    app.try_state::<DictationState>().is_some_and(|state| {
        state
            .lock()
            .is_ok_and(|runtime| runtime.current_operation_id() == Some(operation_id))
    })
}

fn dictation_operation_is_active(app: &AppHandle, operation_id: u64) -> bool {
    app.try_state::<DictationState>()
        .and_then(|state| {
            state
                .lock()
                .ok()
                .map(|runtime| runtime.is_operation_active(operation_id))
        })
        .unwrap_or(false)
}

fn dictation_suppresses_vor_live_transcription(app: &AppHandle) -> bool {
    app.try_state::<DictationState>()
        .and_then(|state| state.lock().ok().map(|runtime| runtime.stage()))
        .is_some_and(|stage| {
            matches!(
                stage,
                DictationStage::Recording | DictationStage::Transcribing
            )
        })
}

fn set_vor_live_transcription_suspended_for_dictation(app: &AppHandle, suspended: bool) {
    let source_keys = app
        .try_state::<BackendState>()
        .and_then(|state| {
            state.lock().ok().map(|mut backend| {
                backend.set_live_transcription_suspended_for_dictation(suspended)
            })
        })
        .unwrap_or_default();
    if !suspended {
        return;
    }
    for source_key in source_keys {
        if let Some(manager) = app.try_state::<OpenAiRealtimeManager>() {
            manager.close_source(source_key.clone());
        }
        if let Some(manager) = app.try_state::<SonioxRealtimeManager>() {
            manager.close_source(source_key);
        }
    }
}

/// Whether the user holds down the keys of the next recording.
fn dictation_is_held_open(app: &AppHandle) -> bool {
    app.state::<DictationState>()
        .lock()
        .is_ok_and(|runtime| runtime.is_held_open())
}

/// Blocks until the keys of the next recording are let go, so not for the main
/// thread.
fn type_dictation_text(
    app: &AppHandle,
    operation_id: u64,
    text: String,
    settings: AppSettings,
    started: Instant,
    mode_error: Option<String>,
) {
    while dictation_is_held_open(app) && dictation_operation_is_active(app, operation_id) {
        thread::sleep(Duration::from_millis(15));
    }
    let app_for_task = app.clone();
    if let Err(error) = app.run_on_main_thread(move || {
        if !dictation_operation_is_active(&app_for_task, operation_id) {
            return;
        }
        // The next recording can begin while this waits for the main thread.
        if dictation_is_held_open(&app_for_task) {
            thread::spawn(move || {
                type_dictation_text(
                    &app_for_task,
                    operation_id,
                    text,
                    settings,
                    started,
                    mode_error,
                );
            });
            return;
        }
        let clipboard_after_input = wakenote::text_input::dictation_clipboard_after_input(
            settings.dictation_copy_to_clipboard,
        );
        if let Some(payload) = dictation_insertion_permission_guidance(
            permissions::permission_snapshot().accessibility.status,
        ) {
            let failure = match wakenote::text_input::copy_dictation_text_to_clipboard(&text) {
                Ok(()) => DictationFailure::accessibility(
                    wakenote::text_input::accessibility_permission_error().into(),
                ),
                Err(error) => DictationFailure::typing(error),
            };
            emit_permission_guidance(&app_for_task, payload);
            show_dictation_failure(&app_for_task, Some(operation_id), failure);
            return;
        }
        if let Err(error) =
            wakenote::text_input::type_dictation_text_into_focused_cursor_with_clipboard(
                &text,
                clipboard_after_input,
            )
        {
            show_dictation_failure(
                &app_for_task,
                Some(operation_id),
                DictationFailure::typing(error),
            );
            return;
        }
        debug_log::event(format!(
            "[dictation] text_input=completed total_ms={}",
            started.elapsed().as_millis()
        ));
        // A recording would pick up the sound.
        if dictation_stage(&app_for_task) != DictationStage::Recording {
            play_dictation_cue_nonblocking_on_failure(&app_for_task, DictationCue::End, &settings);
        }
        let was_newest = complete_dictation_operation(&app_for_task, operation_id);
        if let (Some(was_newest), Some(error)) = (was_newest, mode_error) {
            show_output_mode_failure(&app_for_task, was_newest, error);
        }
    }) {
        show_dictation_failure(
            app,
            Some(operation_id),
            DictationFailure::typing(format!("Could not schedule Dictation text input: {error}")),
        );
    }
}

fn show_output_mode_failure(app: &AppHandle, was_newest: bool, error: String) {
    log_error!("[dictation] output mode failed: {error}");
    let _ = app.emit(
        "text-transform-error",
        format!("The output mode failed, so Dictation was typed as spoken. {error}"),
    );
    show_dictation_error(app, was_newest, "Mode failed · typed as spoken".into());
}

fn show_dictation_not_typed(
    app: &AppHandle,
    was_newest: bool,
    settings: &AppSettings,
    error: &str,
) {
    log_error!("[dictation] nothing typed: {error}");
    let (bubble, detail) = wakenote::text_transform::dictation_not_typed_notice(settings, error);
    let _ = app.emit("text-transform-error", detail);
    show_dictation_error(app, was_newest, bubble);
}

/// Says what went wrong with a dictation as soon as the bubble does not belong
/// to a recording.
fn show_dictation_error(app: &AppHandle, was_newest: bool, message: String) {
    let message = if was_newest {
        message
    } else {
        format!("Earlier dictation: {message}")
    };
    let postponed = app
        .state::<DictationState>()
        .lock()
        .is_ok_and(|mut runtime| runtime.postpone_message(&message));
    if !postponed {
        show_idle_bubble(app, overlay::DictationOverlayState::Error, message);
    }
}

/// Shows what the bubble says about the stage that Dictation is in now. While
/// recording it goes on listening.
fn show_dictation_stage(app: &AppHandle) {
    let (stage, message) = app
        .state::<DictationState>()
        .lock()
        .map(|mut runtime| (runtime.stage(), runtime.take_postponed_message()))
        .unwrap_or((DictationStage::Idle, None));
    if let Some(message) = message {
        show_idle_bubble(app, overlay::DictationOverlayState::Error, message);
    } else if stage == DictationStage::Transcribing {
        show_dictation_overlay(
            app,
            overlay::DictationOverlayState::Transcribing,
            Some("Transcribing…".into()),
        );
    } else if stage == DictationStage::Idle && !is_bubble_message(&dictation_bubble()) {
        restore_overlay_after_dictation(app);
    }
}

/// Shows a message until it has been read or the next recording replaces it.
fn show_idle_bubble(app: &AppHandle, state: overlay::DictationOverlayState, message: String) {
    // A failure comes unexpected and says more than the name of a mode.
    let shown_ms = if state == overlay::DictationOverlayState::Error {
        3_500
    } else {
        1_500
    };
    show_idle_bubble_for(app, state, message, shown_ms);
}

fn show_idle_bubble_for(
    app: &AppHandle,
    state: overlay::DictationOverlayState,
    message: String,
    shown_ms: u64,
) {
    static LATEST: AtomicU64 = AtomicU64::new(0);
    let id = LATEST.fetch_add(1, Ordering::SeqCst) + 1;
    show_dictation_overlay(app, state, Some(message));
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(shown_ms));
        if LATEST.load(Ordering::SeqCst) != id {
            return;
        }
        let was_shown = dictation_bubble()
            .take_if(|bubble| is_bubble_message(&Some(bubble.clone())))
            .is_some();
        if was_shown {
            show_dictation_stage(&app);
        }
    });
}

/// Refreshes an open window after a change it did not make: an idle window does
/// not poll.
fn notify_settings_changed(app: &AppHandle) {
    let _ = app.emit("settings-changed", ());
}

/// Saves a Dictation setting that was changed outside the window.
fn change_dictation_setting(
    app: &AppHandle,
    change: impl FnOnce(&AppSettings) -> SettingsPatch,
) -> Option<AppSettings> {
    let changed = app
        .state::<BackendState>()
        .lock()
        .map_err(|error| error.to_string())
        .and_then(|mut backend| {
            let patch = change(&backend.settings());
            backend.try_update_settings(patch)
        });
    match changed {
        Ok(settings) => {
            refresh_tray_from_backend(app);
            notify_settings_changed(app);
            Some(settings)
        }
        Err(error) => {
            log_error!("[dictation] could not save the setting: {error}");
            None
        }
    }
}

/// Selects the Dictation mode and shows its name, since this happens while
/// another app is in front.
fn select_output_mode(app: &AppHandle, choose: impl FnOnce(&AppSettings) -> String) {
    let Some(settings) = change_dictation_setting(app, |settings| SettingsPatch {
        dictation_mode: Some(choose(settings)),
        ..Default::default()
    }) else {
        return;
    };
    debug_log::event(format!(
        "[dictation] output_mode={}",
        settings.dictation_mode
    ));
    let (stage, applied, listening) = app
        .state::<DictationState>()
        .lock()
        .map(|mut runtime| {
            let applied = runtime.change_output_mode(&settings.dictation_mode);
            (runtime.stage(), applied, runtime.chosen_mode_message())
        })
        .unwrap_or((DictationStage::Idle, false, None));
    let name = settings.output_mode_name(&settings.dictation_mode);
    match stage {
        DictationStage::Recording if applied => {
            show_dictation_overlay(app, overlay::DictationOverlayState::Recording, listening)
        }
        DictationStage::Recording => show_dictation_overlay(
            app,
            overlay::DictationOverlayState::Recording,
            Some(format!("Listening · Next: {name}")),
        ),
        DictationStage::Transcribing => show_dictation_overlay(
            app,
            overlay::DictationOverlayState::Transcribing,
            Some(format!("Next: {name}")),
        ),
        DictationStage::Idle => {
            show_idle_bubble(app, overlay::DictationOverlayState::Notice, name);
        }
    }
}

fn toggle_dictation_translation(app: &AppHandle) {
    let Some(settings) = change_dictation_setting(app, |settings| SettingsPatch {
        dictation_translation_enabled: Some(!settings.dictation_translation_enabled),
        ..Default::default()
    }) else {
        return;
    };
    let missing = settings
        .dictation_translation_enabled
        .then(|| {
            app.state::<BackendState>()
                .lock()
                .map_err(|error| error.to_string())
                .and_then(|backend| backend.chat_target(settings.text_transform_provider))
                .err()
        })
        .flatten();
    if let Some(error) = missing {
        let _ = app.emit(
            "text-transform-error",
            format!("Translation is not set up yet. {error}."),
        );
        // A dictation that runs now goes on as it was, so it keeps its bubble.
        if dictation_is_idle(app) {
            show_idle_bubble(
                app,
                overlay::DictationOverlayState::Error,
                "Translation is not set up".into(),
            );
        }
        return;
    }
    let applied = app
        .state::<DictationState>()
        .lock()
        .is_ok_and(|mut runtime| runtime.change_translation(&settings));
    if applied {
        show_dictation_listening(app);
    }
}

fn refresh_tray_from_backend(app: &AppHandle) {
    let snapshot = app.try_state::<BackendState>().and_then(|state| {
        state
            .lock()
            .ok()
            .map(|backend| (backend.settings(), backend.app_status()))
    });
    if let Some((settings, status)) = snapshot {
        update_tray_presentation(app, &settings, &status);
    }
}

/// Ends the bubble and gives the overlay window back to the captions. Without a
/// caption to show, the window closes after the bubble has faded out.
fn restore_overlay_after_dictation(app: &AppHandle) {
    *dictation_bubble() = None;
    // On the main thread like every bubble, or one that waits there comes last.
    let app_for_task = app.clone();
    if let Err(error) = app.run_on_main_thread(move || {
        if dictation_bubble().is_none() {
            let _ = overlay::hide_dictation_overlay_state(&app_for_task);
        }
    }) {
        log_error!("[dictation] overlay scheduling failed: {error}");
    }
    let caption = current_caption_snapshot(app).filter(|snapshot| {
        snapshot.visible
            && !snapshot.text.is_empty()
            && !matches!(snapshot.position, FloatingOverlayPosition::Off)
    });
    match caption {
        Some(caption) => publish_overlay_caption_snapshot(app, caption, "dictation finish"),
        None => {
            schedule_overlay_window_hide(app.clone(), DICTATION_BUBBLE_EXIT, "dictation finish")
        }
    }
}

/// Returns whether it was the newest dictation, or `None` when it was canceled.
fn complete_dictation_operation(app: &AppHandle, operation_id: u64) -> Option<bool> {
    let (was_newest, payload) = {
        let state = app.try_state::<DictationState>()?;
        let mut runtime = state.lock().ok()?;
        let was_newest = runtime.current_operation_id() == Some(operation_id);
        runtime
            .finish_if_active(operation_id)
            .then(|| (was_newest, runtime.payload(None)))?
    };
    settle_ended_dictation(app, payload);
    show_dictation_stage(app);
    Some(was_newest)
}

/// Tells the rest of the app that a dictation ended. Another one can go on.
fn settle_ended_dictation(app: &AppHandle, payload: DictationStatePayload) {
    if payload.state == DictationStage::Idle {
        set_vor_live_transcription_suspended_for_dictation(app, false);
    } else {
        let _ = app.emit("activity-changed", ());
    }
    emit_dictation_state(app, payload);
    refresh_tray_from_backend(app);
}

/// Ends a dictation that typed nothing: the operation with this id, or whatever
/// runs now. The next one can start while the bubble still says why.
fn show_dictation_failure(app: &AppHandle, operation_id: Option<u64>, failure: DictationFailure) {
    log_error!("[dictation] {}", failure.error);
    let ended = app.try_state::<DictationState>().and_then(|state| {
        let mut runtime = state.lock().ok()?;
        let was_newest = operation_id.is_none() || runtime.current_operation_id() == operation_id;
        let failed = match operation_id {
            Some(operation_id) => runtime.fail_if_active(operation_id),
            None => {
                runtime.fail();
                true
            }
        };
        failed.then(|| (was_newest, runtime.payload(failure.window_notice())))
    });
    let Some((was_newest, payload)) = ended else {
        return;
    };
    if was_newest {
        hide_dictation_caption(app);
    }
    settle_ended_dictation(app, payload);
    show_dictation_error(app, was_newest, failure.bubble);
}

/// Cancels the newest dictation. Another one whose text is worked on goes on.
fn cancel_dictation_runtime(app: &AppHandle) -> Result<bool, String> {
    let Some(state) = app.try_state::<DictationState>() else {
        return Ok(false);
    };
    let canceled = {
        let mut runtime = state.lock().map_err(|error| error.to_string())?;
        runtime
            .cancel()
            .map(|canceled| (canceled, runtime.payload(None)))
    };
    let Some((canceled, payload)) = canceled else {
        return Ok(false);
    };

    // The dictation that goes on is the one that uses the connection.
    if payload.state == DictationStage::Idle {
        if let Some(manager) = app.try_state::<OpenAiRealtimeManager>() {
            manager.close_source("dictation".to_string());
        }
        if let Some(manager) = app.try_state::<SonioxRealtimeManager>() {
            manager.close_source("dictation".to_string());
        }
    }
    debug_log::event("[dictation] cancelled by user");
    hide_dictation_caption(app);
    settle_ended_dictation(app, payload);
    if canceled.is_kept() {
        show_idle_bubble_for(
            app,
            overlay::DictationOverlayState::Notice,
            "Canceled · kept in Activity".into(),
            2_500,
        );
    } else {
        show_dictation_stage(app);
    }
    let (app, save) = (app.clone(), DictationSave::start());
    thread::spawn(move || {
        match canceled {
            CanceledDictation::Ended { .. } => {}
            CanceledDictation::Recorded(result) => {
                archive_dictation(
                    &app,
                    result.operation_id,
                    &result.settings,
                    &result.recording,
                )
                .ok();
            }
            CanceledDictation::Archived(canceled) => {
                settle_canceled_dictation(
                    &app,
                    &canceled.settings,
                    &canceled.archive,
                    canceled.kept,
                );
            }
        }
        drop(save);
    });
    Ok(true)
}

fn cancel_all_dictations(app: &AppHandle) -> Result<(), String> {
    while cancel_dictation_runtime(app)? {}
    Ok(())
}

/// Dictation recordings that are being written, so that quitting waits for them.
static DICTATION_SAVES: AtomicUsize = AtomicUsize::new(0);

struct DictationSave;

impl DictationSave {
    fn start() -> Self {
        DICTATION_SAVES.fetch_add(1, Ordering::SeqCst);
        Self
    }

    fn wait_for_all(limit: Duration) {
        let started = Instant::now();
        while DICTATION_SAVES.load(Ordering::SeqCst) > 0 && started.elapsed() < limit {
            thread::sleep(Duration::from_millis(10));
        }
    }
}

impl Drop for DictationSave {
    fn drop(&mut self) {
        DICTATION_SAVES.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Archives a recording while the dictation goes on, or after it was canceled.
fn archive_dictation(
    app: &AppHandle,
    operation_id: u64,
    settings: &AppSettings,
    recording: &DictationRecording,
) -> Result<RecordedChunk, String> {
    let started = Instant::now();
    let archive = archive_dictation_recording(recording, settings, env!("CARGO_PKG_VERSION"));
    let is_open = app
        .state::<DictationState>()
        .lock()
        .is_ok_and(|mut runtime| match &archive {
            Ok(archive) => runtime.archived(operation_id, archive.clone()),
            Err(_) => runtime.is_operation_active(operation_id),
        });
    let kept = !is_open && recording.is_kept_when_canceled(settings);
    match &archive {
        Ok(archive) => {
            debug_log::event(format!(
                "[dictation] archive=created elapsed_ms={} audio_path={}",
                started.elapsed().as_millis(),
                archive.audio_path.display(),
            ));
            if !is_open {
                settle_canceled_dictation(app, settings, archive, kept);
            }
        }
        // The bubble has said that the recording is kept.
        Err(error) if kept => {
            let failure = DictationFailure::saving(error.clone());
            log_error!("[dictation] {error}");
            let _ = app.emit("text-transform-error", failure.window_notice());
            show_dictation_error(app, dictation_is_idle(app), failure.bubble);
        }
        Err(_) => {}
    }
    archive
}

/// Lists a canceled recording in Activity, or removes what must not stay.
fn settle_canceled_dictation(
    app: &AppHandle,
    settings: &AppSettings,
    archive: &RecordedChunk,
    kept: bool,
) {
    if kept {
        add_dictation_job(app, settings, archive, DictationFailure::canceled());
    } else if settings.discard_transcript_audio {
        for path in [&archive.audio_path, &archive.metadata_path] {
            if let Err(error) = std::fs::remove_file(path) {
                log_error!(
                    "[dictation] audio_discard_failed path={} error={error}",
                    path.display()
                );
            }
        }
    }
}

/// Lists a dictation without a transcript in Activity, where it can be retried.
fn add_dictation_job(
    app: &AppHandle,
    settings: &AppSettings,
    archive: &RecordedChunk,
    issue: QueueJobIssue,
) {
    if let Ok(mut backend) = app.state::<BackendState>().lock() {
        backend.add_ended_recording(
            &archive.audio_path,
            settings.effective_dictation_model(),
            issue,
        );
    }
    let _ = app.emit("activity-changed", ());
}

fn transform_dictation_output(
    app: &AppHandle,
    operation_id: u64,
    settings: &AppSettings,
    text: &str,
) -> Result<String, String> {
    let Some(request) = wakenote::text_transform::dictation_transform_request(settings, text)
    else {
        return Ok(text.into());
    };
    let target = app
        .state::<BackendState>()
        .lock()
        .map_err(|error| error.to_string())?
        .chat_target(settings.text_transform_provider)?;
    if !dictation_operation_is_active(app, operation_id) {
        return Err("Dictation cancelled".into());
    }
    if dictation_is_newest(app, operation_id) {
        show_dictation_overlay(
            app,
            overlay::DictationOverlayState::Transcribing,
            Some(wakenote::text_transform::dictation_rewrite_message(
                settings,
            )),
        );
    }
    wakenote::text_transform::edit_recording_text(settings, &target, &request, || {
        !dictation_operation_is_active(app, operation_id)
    })
}

fn prepare_dictation_transcriber(
    app: &AppHandle,
    settings: &AppSettings,
) -> Result<
    (
        RuntimeTranscriber,
        TranscriptionCredentials,
        Vec<ModelDescriptor>,
    ),
    String,
> {
    let (credentials, models) = match app.try_state::<BackendState>() {
        Some(state) => {
            let backend = state.lock().map_err(|error| error.to_string())?;
            (
                backend.transcription_credentials()?,
                backend.model_registry(),
            )
        }
        None => (TranscriptionCredentials::default(), Vec::new()),
    };
    let transcriber = RuntimeTranscriber::for_dictation_with_credentials(
        &settings.model_directory,
        credentials.clone(),
    )
    .map_err(|error| error.to_string())?;
    Ok((transcriber, credentials, models))
}

/// Texts are typed in the order they were spoken in, and the connection of a
/// real-time model takes one dictation at a time.
fn wait_for_earlier_dictation(app: &AppHandle, operation_id: u64) {
    while app.state::<DictationState>().lock().is_ok_and(|runtime| {
        !runtime.is_turn(operation_id) && runtime.is_operation_active(operation_id)
    }) {
        thread::sleep(Duration::from_millis(20));
    }
}

/// `Ok(None)` when there is nothing to type.
fn transcribe_dictation(
    app: &AppHandle,
    operation_id: u64,
    settings: &AppSettings,
    recording: &DictationRecording,
) -> Result<Option<TranscriptionExecution>, DictationFailure> {
    wait_for_earlier_dictation(app, operation_id);
    if !dictation_operation_is_active(app, operation_id) {
        return Ok(None);
    }
    let dictation_model = settings.effective_dictation_model().to_string();
    let (transcriber, credentials, models) =
        prepare_dictation_transcriber(app, settings).map_err(DictationFailure::transcription)?;
    let transcription_options =
        validate_model_options(&models, &dictation_model, &settings.transcription_options);
    let uses_realtime_manager = matches!(
        dictation_model.as_str(),
        "openai-gpt-live-transcribe" | "soniox-realtime-v5"
    );
    let partial_callback: Option<TranscriptionPartialCallback> =
        (settings.dictation_subtitles_enabled() && !uses_realtime_manager).then(|| {
            let callback_app = app.clone();
            let callback_settings = settings.clone();
            Arc::new(move |text| {
                publish_dictation_partial(&callback_app, operation_id, text, &callback_settings);
            }) as TranscriptionPartialCallback
        });
    let realtime_result_key = PathBuf::from(format!("dictation-{operation_id}"));
    let transcriber = transcriber
        .with_file_streaming(transcription_options.streaming_enabled, partial_callback)
        .with_realtime_result_key(realtime_result_key.clone());
    let cancel_app = app.clone();
    let transcriber = FallbackTranscriber::configured(
        transcriber.clone(),
        transcriber,
        transcription_options.fallback_model_id,
    )
    .with_cancellation(Arc::new(move || {
        !dictation_operation_is_active(&cancel_app, operation_id)
    }))
    .with_notice(fallback_notice(app.clone()));
    let dictionary = DictionaryContext::from_settings(settings);
    if uses_realtime_manager {
        let source_key = "dictation".to_string();
        let request = RealtimeSamplesRequest {
            source_key: source_key.clone(),
            source_label: "Dictation".to_string(),
            microphone_slot: None,
            chunk_id: operation_id,
            model_id: dictation_model.clone(),
            language: settings.dictation_language,
            language_hints: settings.transcription_language_hints.clone(),
            dictionary: dictionary.clone(),
            sample_rate: recording.sample_rate,
            samples: Arc::new(recording.samples.clone()),
            credentials,
        };
        let submitted = match dictation_model.as_str() {
            "openai-gpt-live-transcribe" => {
                app.try_state::<OpenAiRealtimeManager>().map(|manager| {
                    manager.submit_samples(request);
                    manager.commit(source_key, operation_id, realtime_result_key);
                })
            }
            _ => app.try_state::<SonioxRealtimeManager>().map(|manager| {
                manager.submit_samples(request);
                manager.commit(source_key, operation_id, realtime_result_key);
            }),
        };
        if submitted.is_none() {
            return Err(DictationFailure::transcription(
                "Real-time transcription is unavailable".into(),
            ));
        }
    }
    transcribe_dictation_recording_execution(
        recording,
        &dictation_model,
        settings.dictation_language,
        &settings.transcription_language_hints,
        settings.suppress_low_confidence_transcripts,
        &dictionary,
        transcriber,
    )
}

fn process_dictation_recording(
    app: &AppHandle,
    operation_id: u64,
    settings: AppSettings,
    recording: DictationRecording,
    save: DictationSave,
) {
    let started = Instant::now();
    let (archive_result, result, transcription_elapsed) = thread::scope(|scope| {
        let archive_task = scope.spawn(|| {
            let _save = save;
            archive_dictation(app, operation_id, &settings, &recording)
        });
        let transcription_started = Instant::now();
        let result = transcribe_dictation(app, operation_id, &settings, &recording);
        let transcription_elapsed = transcription_started.elapsed();
        let archive_result = archive_task
            .join()
            .unwrap_or_else(|_| Err("Dictation archive worker panicked".to_string()));
        (archive_result, result, transcription_elapsed)
    });
    let archive = match archive_result {
        Ok(chunk) => chunk,
        Err(error) => {
            show_dictation_failure(app, Some(operation_id), DictationFailure::saving(error));
            return;
        }
    };
    let is_current = app
        .state::<DictationState>()
        .lock()
        .is_ok_and(|mut runtime| runtime.claim_result(operation_id));
    if !is_current {
        debug_log::event(format!(
            "[dictation] stale result ignored operation_id={operation_id}"
        ));
        return;
    }

    match result {
        Ok(Some(mut execution)) => {
            if let Some(usage) = execution.usage.as_mut() {
                if usage.audio_duration_ms == 0 {
                    usage.audio_duration_ms = (recording.samples.len() as u64)
                        .saturating_mul(1_000)
                        / u64::from(recording.sample_rate.max(1));
                }
                if usage.provider_cost_usd.is_none()
                    && let Some(provider) = usage.provider.as_deref()
                {
                    usage.provider_cost_usd = estimated_provider_cost_usd(
                        provider,
                        &execution.effective_model_id,
                        usage.audio_duration_ms,
                    );
                }
            }
            let cost_entry = execution.usage.as_ref().and_then(|usage| {
                usage
                    .provider
                    .as_ref()
                    .map(|provider| TranscriptionCostEntry {
                        source_id: format!("dictation:{}", recording.started_at.timestamp_micros()),
                        recorded_at: recording.started_at,
                        provider: provider.clone(),
                        model_id: execution.effective_model_id.clone(),
                        audio_duration_ms: usage.audio_duration_ms,
                        estimated_cost_usd: usage.provider_cost_usd,
                        request_count: 1,
                        unpriced_request_count: u64::from(usage.provider_cost_usd.is_none()),
                    })
            });
            if let Some(entry) = cost_entry {
                upsert_transcription_cost(app, entry);
            }
            let flagged = execution.issue.is_some();
            let text = execution.text;
            if let Err(error) = TranscriptionSidecar::write_success_with_provenance(
                &archive,
                &text,
                &execution.requested_model_id,
                &execution.effective_model_id,
                execution.fallback_from_model_id.as_deref(),
                None,
            ) {
                let failure = DictationFailure::saving_text(error.to_string());
                fail_dictation_transcription(app, operation_id, &settings, &archive, failure);
                return;
            }
            let (output_text, mode_error) =
                match transform_dictation_output(app, operation_id, &settings, &text) {
                    Ok(output) => (output, None),
                    Err(error)
                        if dictation_operation_is_active(app, operation_id)
                            && wakenote::text_transform::dictation_types_original_on_failure(
                                &settings,
                            ) =>
                    {
                        (text.clone(), Some(error))
                    }
                    Err(error) => {
                        discard_dictation_audio_if_configured(&settings, &archive, flagged);
                        refresh_transcript_day_index(&archive.audio_path);
                        if let Some(was_newest) = complete_dictation_operation(app, operation_id) {
                            show_dictation_not_typed(app, was_newest, &settings, &error);
                        }
                        return;
                    }
                };
            if !dictation_operation_is_active(app, operation_id) {
                discard_dictation_audio_if_configured(&settings, &archive, flagged);
                refresh_transcript_day_index(&archive.audio_path);
                return;
            }
            if let Some(typed) =
                wakenote::text_transform::typed_dictation(&settings, &text, &output_text)
                && let Err(error) = TranscriptionSidecar::write_typed(&archive, typed)
            {
                log_error!("[dictation] could not keep the typed text: {error}");
            }
            let Some(input_text) = wakenote::text_input::dictation_input_text(
                &output_text,
                settings.dictation_remove_trailing_space,
            ) else {
                fail_dictation_transcription(
                    app,
                    operation_id,
                    &settings,
                    &archive,
                    DictationFailure::no_speech(),
                );
                return;
            };
            discard_dictation_audio_if_configured(&settings, &archive, flagged);
            refresh_transcript_day_index(&archive.audio_path);
            debug_log::event(format!(
                "[dictation] transcription=completed elapsed_ms={} total_ms={}",
                transcription_elapsed.as_millis(),
                started.elapsed().as_millis(),
            ));
            publish_dictation_final(
                app,
                operation_id,
                archive.audio_path.clone(),
                &output_text,
                &settings,
            );
            type_dictation_text(app, operation_id, input_text, settings, started, mode_error);
        }
        Ok(None) => fail_dictation_transcription(
            app,
            operation_id,
            &settings,
            &archive,
            recording.failure_without_speech(),
        ),
        Err(failure) => {
            fail_dictation_transcription(app, operation_id, &settings, &archive, failure);
        }
    }
}

fn fail_dictation_transcription(
    app: &AppHandle,
    operation_id: u64,
    settings: &AppSettings,
    archive: &RecordedChunk,
    failure: DictationFailure,
) {
    let _ = TranscriptionSidecar::write_error(archive, &failure.error);
    refresh_transcript_day_index(&archive.audio_path);
    if let Some(issue) = failure.activity_issue() {
        add_dictation_job(app, settings, archive, issue);
    }
    show_dictation_failure(app, Some(operation_id), failure);
}

/// Flagged transcripts keep their audio so they can be reprocessed.
fn discard_dictation_audio_if_configured(
    settings: &AppSettings,
    archive: &RecordedChunk,
    flagged: bool,
) {
    if !settings.discard_transcript_audio || flagged {
        return;
    }
    match TranscriptionSidecar::discard_audio(archive) {
        Ok(true) => debug_log::event(format!(
            "[dictation] audio_discarded path={}",
            archive.audio_path.display()
        )),
        Ok(false) => {}
        Err(error) => log_error!(
            "[dictation] audio_discard_failed path={} error={error}",
            archive.audio_path.display()
        ),
    }
}

fn spawn_dictation_processing_task(
    app: AppHandle,
    operation_id: u64,
    settings: AppSettings,
    recording: DictationRecording,
) -> Result<(), String> {
    let save = DictationSave::start();
    thread::Builder::new()
        .name(format!("dictation-transcription-{operation_id}"))
        .spawn(move || process_dictation_recording(&app, operation_id, settings, recording, save))
        .map(|_| ())
        .map_err(|error| format!("Could not start Dictation transcription: {error}"))
}

fn refresh_transcript_day_index(recording_path: &Path) {
    if let Err(error) = refresh_transcript_day_index_for_recording_path(recording_path) {
        log_error!(
            "[wakenote] transcript day index refresh failed path={} error={error}",
            recording_path.display()
        );
    }
}

fn dictation_model_to_preload(settings: &AppSettings) -> Option<String> {
    let model_id = settings.effective_dictation_model();
    (settings.dictation_enabled
        && model_supports_live_partials(&settings.model_directory, model_id))
    .then(|| model_id.to_string())
}

fn preload_dictation_model(app: &AppHandle, settings: &AppSettings) {
    let Some(model_id) = dictation_model_to_preload(settings) else {
        return;
    };
    let Some(transcriber_state) = app.try_state::<LiveTranscriberState>() else {
        return;
    };
    if let Ok(slot) = transcriber_state.lock()
        && let Some(service) = slot.as_ref()
    {
        service.preload(model_id);
    }
}

fn dictation_recording_permission_guidance(
    event: DictationShortcutEvent,
    stage: DictationStage,
    status: PermissionGrantStatus,
) -> Option<PermissionGuidancePayload> {
    (event == DictationShortcutEvent::Pressed
        && stage != DictationStage::Recording
        && status != PermissionGrantStatus::Granted)
        .then(PermissionGuidancePayload::dictation_recording)
}

fn dictation_insertion_permission_guidance(
    status: PermissionGrantStatus,
) -> Option<PermissionGuidancePayload> {
    (status != PermissionGrantStatus::Granted).then(PermissionGuidancePayload::dictation_insertion)
}

struct ResolvedDictationInput {
    input: DictationMicrophoneInput,
    config: AudioInputConfig,
}

struct DictationStartResolution {
    ready: Vec<ResolvedDictationInput>,
    failures: Vec<DictationSlotFailure>,
}

fn resolve_dictation_inputs_with<F>(
    settings: &AppSettings,
    mut resolver: F,
) -> DictationStartResolution
where
    F: FnMut(&CaptureMicrophoneEntry) -> Result<ResolvedCpalInputDevice, String>,
{
    let configured = if settings.capture_microphones.is_empty() {
        vec![CaptureMicrophoneEntry {
            id: settings.selected_microphone.clone(),
            label: settings.selected_microphone_label.clone(),
            core_audio_uid: None,
        }]
    } else {
        settings
            .capture_microphones
            .iter()
            .take(2)
            .cloned()
            .collect()
    };
    let mut resolution = DictationStartResolution {
        ready: Vec::new(),
        failures: Vec::new(),
    };
    for (index, configured_input) in configured.iter().enumerate() {
        let Some(slot) = MicrophoneSlot::from_index(index) else {
            continue;
        };
        match resolver(configured_input) {
            Ok(resolved) if resolved.used_fallback_device => {
                resolution.failures.push(DictationSlotFailure {
                    slot,
                    error: format!("{} is not connected", configured_input.label),
                });
            }
            Ok(resolved) => {
                let input = DictationMicrophoneInput {
                    slot,
                    device: CaptureMicrophoneEntry {
                        id: resolved.device_id.clone(),
                        label: resolved.device_name.clone(),
                        core_audio_uid: resolved.core_audio_uid.clone(),
                    },
                };
                resolution.ready.push(ResolvedDictationInput {
                    config: AudioInputConfig {
                        device_id: resolved.device_id,
                        sample_rate: Some(resolved.sample_rate),
                        label_hint: (!resolved.device_name.is_empty())
                            .then_some(resolved.device_name),
                        core_audio_uid: resolved.core_audio_uid,
                    },
                    input,
                });
            }
            Err(error) => resolution
                .failures
                .push(DictationSlotFailure { slot, error }),
        }
    }
    resolution
}

fn resolve_dictation_inputs(settings: &AppSettings) -> DictationStartResolution {
    resolve_dictation_inputs_with(settings, |input| {
        resolve_capture_device_with_timeout(
            input.id.clone(),
            (!input.label.is_empty()).then_some(input.label.clone()),
            input.core_audio_uid.clone(),
        )
        .map_err(|error| error.to_string())
    })
}

fn dictation_slot_label(slot: MicrophoneSlot) -> &'static str {
    match slot {
        MicrophoneSlot::Primary => "Primary",
        MicrophoneSlot::Secondary => "Secondary",
    }
}

fn dictation_start_error(failures: &[DictationSlotFailure]) -> String {
    if failures.is_empty() {
        return "The Dictation microphone is not connected".to_string();
    }
    failures
        .iter()
        .map(|failure| format!("{}: {}", dictation_slot_label(failure.slot), failure.error))
        .collect::<Vec<_>>()
        .join("; ")
}

/// Names what this recording will be typed as, and a microphone that is missing.
fn show_dictation_listening(app: &AppHandle) {
    let message = app
        .try_state::<DictationState>()
        .and_then(|state| state.lock().ok()?.listening_message());
    if message.is_some() {
        show_dictation_overlay(app, overlay::DictationOverlayState::Recording, message);
    }
}

fn show_dictation_degraded(app: &AppHandle, failures: &[DictationSlotFailure]) {
    for failure in failures {
        debug_log::error(format!(
            "[dictation] slot={} state=failed error={}",
            failure.slot.as_str(),
            failure.error,
        ));
    }
    show_dictation_listening(app);
}

fn start_dictation_capture(
    app: &AppHandle,
    state: &DictationState,
    settings: AppSettings,
) -> Result<u64, String> {
    clear_auto_type(app);
    let resolution = resolve_dictation_inputs(&settings);
    if resolution.ready.is_empty() {
        return Err(dictation_start_error(&resolution.failures));
    }
    let operation_id = state
        .lock()
        .map_err(|error| error.to_string())?
        .begin_recording(
            settings.clone(),
            Utc::now(),
            resolution.ready.iter().map(|input| input.input.slot),
        )?;
    let mut failures = resolution.failures;
    {
        let mut runtime = state.lock().map_err(|error| error.to_string())?;
        for failure in &failures {
            runtime.mark_slot_start_failed(operation_id, failure.slot, failure.error.clone());
        }
    }

    let callback_throttle = Arc::new(Mutex::new(Instant::now() - OVERLAY_LEVEL_EMIT_INTERVAL));
    let voice_leveling_policy = app
        .try_state::<VoiceLevelingPolicy>()
        .map(|state| state.inner().clone())
        .ok_or_else(|| "Voice-aware Auto Level policy is unavailable".to_string())?;
    for resolved in resolution.ready {
        let slot = resolved.input.slot;
        let callback_app = app.clone();
        let callback_throttle = callback_throttle.clone();
        let emit_waveform = move |frame: &AudioFrame| {
            if !overlay_level_emit_due(&callback_throttle) {
                return;
            }
            let levels = overlay::waveform_levels_from_samples(
                &frame.samples,
                overlay::OVERLAY_WAVEFORM_BAR_COUNT,
            );
            overlay::emit_dictation_waveform_levels(&callback_app, levels);
        };
        let shares_open_device = state
            .lock()
            .map_err(|error| error.to_string())?
            .open_capture_sample_rate(&resolved.config)
            .is_some();
        let start_result = if shares_open_device {
            state
                .lock()
                .map_err(|error| error.to_string())?
                .attach_shared_slot(operation_id, resolved.input, resolved.config, emit_waveform)
        } else {
            let sample_rate = resolved
                .config
                .sample_rate
                .ok_or_else(|| "Dictation microphone sample rate is unavailable".to_string())?;
            let processor =
                VoiceAwareMicrophoneProcessor::new(sample_rate, voice_leveling_policy.clone());
            state
                .lock()
                .map_err(|error| error.to_string())?
                .start_slot_with_processor(
                    operation_id,
                    resolved.input,
                    resolved.config,
                    processor,
                    emit_waveform,
                )
        };
        if let Err(error) = start_result {
            let failure = DictationSlotFailure { slot, error };
            state
                .lock()
                .map_err(|error| error.to_string())?
                .mark_slot_start_failed(operation_id, failure.slot, failure.error.clone());
            failures.push(failure);
        }
    }

    let active_slots = state
        .lock()
        .map_err(|error| error.to_string())?
        .active_slots(operation_id);
    if active_slots.is_empty() {
        return Err(dictation_start_error(&failures));
    }
    if failures.is_empty() {
        show_dictation_listening(app);
    } else {
        show_dictation_degraded(app, &failures);
    }
    debug_log::event(format!(
        "[dictation] capture=started recording_id={operation_id} slots={}",
        active_slots
            .iter()
            .map(|slot| slot.as_str())
            .collect::<Vec<_>>()
            .join("+")
    ));
    Ok(operation_id)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DictationStopCause {
    ShortcutRelease,
    DurationLimit,
}

fn finish_dictation_capture(
    app: &AppHandle,
    operation_id: u64,
    cause: DictationStopCause,
) -> Result<bool, String> {
    let Some(state) = app.try_state::<DictationState>() else {
        return Ok(false);
    };
    let claimed = {
        let mut runtime = state.lock().map_err(|error| error.to_string())?;
        let result = match cause {
            DictationStopCause::ShortcutRelease => {
                if runtime.current_operation_id() != Some(operation_id) {
                    return Ok(false);
                }
                Some(runtime.stop_recording())
            }
            DictationStopCause::DurationLimit => runtime.stop_if_recording(operation_id),
        };
        result.map(|result| (result, runtime.payload(None)))
    };
    let Some((result, payload)) = claimed else {
        return Ok(false);
    };
    let result = result?;
    debug_log::event(format!(
        "[dictation] capture=stopped cause={} samples={} slots={}",
        match cause {
            DictationStopCause::ShortcutRelease => "shortcut_release",
            DictationStopCause::DurationLimit => "duration_limit",
        },
        result.recording.samples.len(),
        result
            .recording
            .microphone_inputs
            .iter()
            .map(|input| input.slot.as_str())
            .collect::<Vec<_>>()
            .join("+")
    ));
    emit_dictation_state(app, payload);
    show_dictation_stage(app);
    refresh_tray_from_backend(app);
    play_dictation_cue_nonblocking_on_failure(app, DictationCue::Stop, &result.settings);
    spawn_dictation_processing_task(app.clone(), operation_id, result.settings, result.recording)?;
    Ok(true)
}

fn finish_exhausted_dictation(
    app: &AppHandle,
    result: DictationCaptureResult,
) -> Result<(), String> {
    let error = dictation_start_error(&result.failures);
    debug_log::error(format!(
        "[dictation] capture=partial reason=device_failure error={error}"
    ));
    emit_dictation_state(
        app,
        DictationStatePayload {
            state: DictationStage::Transcribing,
            error: None,
        },
    );
    play_dictation_cue_nonblocking_on_failure(app, DictationCue::Stop, &result.settings);
    if prepare_dictation_audio(&result.recording.samples, result.recording.sample_rate)?.is_some() {
        show_dictation_stage(app);
        refresh_tray_from_backend(app);
        spawn_dictation_processing_task(
            app.clone(),
            result.operation_id,
            result.settings,
            result.recording,
        )
    } else {
        show_dictation_failure(
            app,
            Some(result.operation_id),
            DictationFailure::microphone(error),
        );
        Ok(())
    }
}

async fn monitor_dictation_capture_health(app: AppHandle, operation_id: u64) {
    let mut interval = tokio::time::interval(Duration::from_millis(250));
    loop {
        interval.tick().await;
        let outcome = app
            .try_state::<DictationState>()
            .and_then(|state| state.lock().ok()?.poll_capture_health(operation_id));
        match outcome {
            None | Some(DictationCaptureHealth::Healthy) => {}
            Some(DictationCaptureHealth::Degraded { failures, .. }) => {
                show_dictation_degraded(&app, &failures);
            }
            Some(DictationCaptureHealth::Exhausted(result)) => {
                if let Err(error) = finish_exhausted_dictation(&app, *result) {
                    show_dictation_failure(&app, Some(operation_id), error.into());
                }
                break;
            }
        }
        let silence_changed = app
            .try_state::<DictationState>()
            .and_then(|state| Some(state.lock().ok()?.poll_silence(operation_id)))
            .unwrap_or(false);
        if silence_changed {
            show_dictation_listening(&app);
        }
        if !dictation_operation_is_active(&app, operation_id) {
            break;
        }
    }
}

async fn stop_dictation_after_limit(app: AppHandle, operation_id: u64) {
    tokio::time::sleep(DICTATION_MAX_RECORDING_DURATION).await;
    if let Err(error) =
        finish_dictation_capture(&app, operation_id, DictationStopCause::DurationLimit)
    {
        show_dictation_failure(&app, Some(operation_id), error.into());
    }
}

fn handle_dictation_shortcut_event(
    app: &AppHandle,
    event: DictationShortcutEvent,
    mode: DictationHotkeyMode,
) -> Result<(), DictationFailure> {
    if app
        .state::<DictationShortcutSuspension>()
        .0
        .load(Ordering::SeqCst)
    {
        return Ok(());
    }
    let mut settings = app
        .try_state::<BackendState>()
        .ok_or_else(|| "dictation backend is unavailable".to_string())?
        .lock()
        .map_err(|error| error.to_string())?
        .settings();
    let enhanced = mode == DictationHotkeyMode::Enhanced;
    if !settings.dictation_enabled
        || (enhanced && !settings.enhance_prompt_enabled)
        || (mode == DictationHotkeyMode::Toggle && settings.dictation_toggle_shortcut.is_empty())
    {
        return Ok(());
    }
    settings.dictation_enhance_prompt = enhanced;
    let event_name = match event {
        DictationShortcutEvent::Pressed => "pressed",
        DictationShortcutEvent::Released => "released",
    };
    debug_log::event(format!("[dictation] shortcut={event_name}"));
    let state = app
        .try_state::<DictationState>()
        .ok_or_else(|| "dictation runtime is unavailable".to_string())?;
    let stage = state.lock().map_err(|error| error.to_string())?.stage();
    if let Some(payload) = dictation_recording_permission_guidance(
        event,
        stage,
        permissions::permission_snapshot().microphone.status,
    ) {
        emit_permission_guidance(app, payload);
        return Ok(());
    }
    let (action, operation_id) = {
        let mut runtime = state.lock().map_err(|error| error.to_string())?;
        let action = runtime.handle_hotkey_event(event, mode);
        // Read in the same step: after an Escape in between, the newest one
        // would be the earlier dictation.
        (action, runtime.current_operation_id())
    };
    refresh_dictation_cancel_keys(app);
    match action {
        DictationAction::Ignore => Ok(()),
        DictationAction::PlayStopCue => {
            play_dictation_cue_nonblocking_on_failure(app, DictationCue::Stop, &settings);
            Ok(())
        }
        DictationAction::StartRecording => {
            set_vor_live_transcription_suspended_for_dictation(app, true);
            preload_dictation_model(app, &settings);
            let payload = state
                .lock()
                .map_err(|error| error.to_string())?
                .payload(None);
            emit_dictation_state(app, payload);
            show_dictation_overlay(
                app,
                overlay::DictationOverlayState::Recording,
                Some("Starting…".to_string()),
            );
            // The subtitle of the last dictation can still be there. It would
            // take the place of the bubble when this one is transcribed.
            hide_dictation_caption(app);
            refresh_tray_from_backend(app);
            play_dictation_cue_nonblocking_on_failure(app, DictationCue::Start, &settings);
            let _update_activity = RESTART_GATE.activity()?;
            let started = start_dictation_capture(app, state.inner(), settings);
            // Opening a microphone takes long enough to cancel meanwhile.
            if dictation_stage(app) != DictationStage::Recording {
                return Ok(());
            }
            let recording_id = started.map_err(DictationFailure::microphone)?;
            let app_for_limit = app.clone();
            tauri::async_runtime::spawn(async move {
                stop_dictation_after_limit(app_for_limit, recording_id).await;
            });
            let app_for_health = app.clone();
            tauri::async_runtime::spawn(async move {
                monitor_dictation_capture_health(app_for_health, recording_id).await;
            });
            Ok(())
        }
        DictationAction::EnhanceRecording => {
            show_dictation_listening(app);
            Ok(())
        }
        DictationAction::StopAndTranscribe => {
            let operation_id = operation_id
                .ok_or_else(|| "dictation operation is unavailable".to_string())?;
            finish_dictation_capture(app, operation_id, DictationStopCause::ShortcutRelease)?;
            Ok(())
        }
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn update_settings(
    app: AppHandle,
    state: State<'_, BackendState>,
    dictionary_state: State<'_, DictionaryFileState>,
    live_state: State<'_, LiveCaptureState>,
    transcription_state: State<'_, AutoTranscriptionState>,
    live_transcriber_state: State<'_, LiveTranscriberState>,
    system_capture_state: State<'_, SystemCaptureState>,
    source_capture_lifecycle_state: State<'_, SourceCaptureLifecycleState>,
    detected_source_state: State<'_, DetectedSourceState>,
    meeting_state: State<'_, MeetingState>,
    voice_leveling_policy: State<'_, VoiceLevelingPolicy>,
    mut patch: SettingsPatch,
) -> Result<AppSettings, String> {
    let _update_activity = RESTART_GATE.activity()?;
    normalize_dictation_patch(&mut patch)?;
    let dictionary_was_patched = patch.dictionary.is_some();
    let (
        previous_settings,
        launch_at_login_action,
        live_capture_action,
        previous_model_directory,
        previous_show_dock_icon,
    ) = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        let settings = backend.settings();
        (
            settings.clone(),
            launch_at_login_action_for_patch(&settings, &patch),
            live_capture_runtime_action_for_patch(&settings, &patch),
            settings.model_directory.clone(),
            settings.show_dock_icon,
        )
    };
    let candidate_settings = candidate_dictation_settings(&previous_settings, &patch)?;
    if active_dictation_shortcuts(&previous_settings)
        != active_dictation_shortcuts(&candidate_settings)
    {
        cancel_all_dictations(&app)?;
    }
    apply_launch_at_login_action(&app, launch_at_login_action)?;
    reconcile_dictation_shortcut_registration(&app, &previous_settings, &candidate_settings)?;

    let (settings, live_event_handler, live_events) = {
        let mut backend = state.lock().map_err(|error| error.to_string())?;
        let settings = match backend.try_update_settings(patch) {
            Ok(settings) => settings,
            Err(error) => {
                let shortcut_rollback = reconcile_dictation_shortcut_registration(
                    &app,
                    &candidate_settings,
                    &previous_settings,
                );
                let launch_rollback = apply_launch_at_login_action(
                    &app,
                    launch_at_login_action_for_patch(
                        &candidate_settings,
                        &SettingsPatch {
                            launch_at_login: Some(previous_settings.launch_at_login),
                            ..Default::default()
                        },
                    ),
                );
                return Err(format!(
                    "{error}{}{}",
                    shortcut_rollback
                        .err()
                        .map(|error| format!("; shortcut restore failed: {error}"))
                        .unwrap_or_default(),
                    launch_rollback
                        .err()
                        .map(|error| format!("; login setting restore failed: {error}"))
                        .unwrap_or_default(),
                ));
            }
        };
        let (handler, events) = live_events_for_dispatch(&mut backend);
        (settings, handler, events)
    };
    if previous_settings.auto_transcript_input_enabled != settings.auto_transcript_input_enabled
        || previous_settings.auto_transcript_input_model != settings.auto_transcript_input_model
        || previous_settings.auto_type_streams_partials() != settings.auto_type_streams_partials()
        || settings.pause_all
        || !settings.transcription_enabled
        || !settings.recording_enabled
    {
        clear_auto_type(&app);
    }
    voice_leveling_policy.set_enabled(settings.voice_auto_level_enabled);
    if dictionary_was_patched {
        match dictionary_state.lock() {
            Ok(mut store) => {
                let outcome = match store.save_entries(&settings.dictionary) {
                    Ok(()) => DictionaryApplyOutcome::Changed(Box::new(settings.clone())),
                    Err(error) => DictionaryApplyOutcome::Invalid(error),
                };
                let status = store.status();
                emit_dictionary_outcome(&app, &outcome, &status);
            }
            Err(error) => {
                log_error!("[dictionary-file] store lock failed after settings save: {error}");
            }
        }
    }
    if previous_settings.dictation_enabled && !settings.dictation_enabled {
        let _ = cancel_all_dictations(&app);
    }
    if settings.model_directory != previous_model_directory
        && let Ok(slot) = live_transcriber_state.lock()
        && let Some(service) = slot.as_ref()
    {
        service.update_model_directory(&settings.model_directory);
    }
    preload_dictation_model(&app, &settings);
    if settings.auto_type_streams_partials()
        && let Ok(slot) = live_transcriber_state.lock()
        && let Some(service) = slot.as_ref()
        && model_supports_live_partials(
            &settings.model_directory,
            settings.effective_auto_type_model(),
        )
    {
        service.preload(settings.effective_auto_type_model());
    }
    if settings.interface_zoom != previous_settings.interface_zoom {
        INTERFACE_ZOOM.store(settings.interface_zoom, Ordering::Relaxed);
        apply_interface_zoom(&app);
    }
    if settings.app_language != previous_settings.app_language {
        show_app_menu(&app, settings.app_language.into());
    }
    if settings.show_dock_icon != previous_show_dock_icon {
        apply_dock_icon_visibility(&app, settings.show_dock_icon)
            .map_err(|error| error.to_string())?;
    }
    if !settings.show_tray_icon {
        ensure_main_window_visible(&app, settings.show_dock_icon)
            .map_err(|error| error.to_string())?;
    }
    dispatch_live_events(live_event_handler, live_events);
    apply_live_capture_runtime_action(
        &app,
        state.inner(),
        live_state.inner(),
        transcription_state.inner().clone(),
        live_capture_action,
    )?;
    apply_input_monitor_settings(&app, state.inner())?;
    apply_system_capture_settings_action(
        &app,
        &settings,
        state.inner(),
        system_capture_state.inner(),
        source_capture_lifecycle_state.inner(),
        detected_source_state.inner(),
        meeting_state.inner(),
    )?;
    kick_transcription_worker_if_needed(
        app.clone(),
        state.inner().clone(),
        transcription_state.inner().clone(),
    );

    if overlay_presentation_settings_changed(&previous_settings, &settings) {
        apply_overlay_settings_change(&app, &settings);
    }

    Ok(settings)
}

fn overlay_presentation_settings_changed(previous: &AppSettings, next: &AppSettings) -> bool {
    previous.subtitle_translation_enabled != next.subtitle_translation_enabled
        || previous.subtitle_translation_language != next.subtitle_translation_language
        || previous.text_transform_provider != next.text_transform_provider
        || previous.effective_text_transform_model() != next.effective_text_transform_model()
        || previous.effective_floating_overlay_position()
            != next.effective_floating_overlay_position()
        || previous.effective_dictation_subtitle_position()
            != next.effective_dictation_subtitle_position()
        || previous.floating_overlay_caption_style() != next.floating_overlay_caption_style()
        || previous.dictation_bubble_position != next.dictation_bubble_position
        || previous.dictation_overlay_style() != next.dictation_overlay_style()
}

/// Draws the Dictation bubble again with the current position and style.
fn refresh_dictation_bubble(app: &AppHandle) -> bool {
    let Some((state, message)) = dictation_bubble().clone() else {
        return false;
    };
    show_dictation_overlay(app, state, message);
    true
}

fn apply_overlay_settings_change(app: &AppHandle, settings: &AppSettings) {
    let mut published_caption = false;
    if let Some(caption_state) = app.try_state::<OverlayCaptionState>() {
        let snapshot = caption_state.lock().ok().map(|mut runtime| {
            let position = match runtime.snapshot().source {
                OverlayCaptionSource::LiveTranscription => {
                    settings.effective_floating_overlay_position()
                }
                OverlayCaptionSource::Dictation => settings.effective_dictation_subtitle_position(),
                OverlayCaptionSource::Preview => settings.floating_overlay_position,
            };
            runtime.set_position(position);
            runtime.set_style(settings.floating_overlay_caption_style());
            runtime.snapshot()
        });
        if let Some(snapshot) = snapshot {
            publish_overlay_caption_snapshot(app, snapshot, "overlay settings change");
            published_caption = true;
        }
    }

    let refreshed_dictation = refresh_dictation_bubble(app);
    if !published_caption
        && !refreshed_dictation
        && let Err(error) =
            overlay::hide_overlay_on_main_thread(app, "position change hide inactive")
    {
        log_error!("[overlay] position change failed: {error}");
    }
}

/// What to do with an active system-audio capture session after a settings
/// change. `None` means no session is open (nothing to do).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SystemCaptureSettingsAction {
    /// Feature/recording disabled or paused: tear the session down.
    Stop,
    /// Keep capturing; propagate the new settings to the live controller.
    Sync,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum InputMonitorRuntimeAction {
    Start,
    Stop,
    Unchanged,
}

fn input_monitor_runtime_action(
    settings: &AppSettings,
    live_input_running: bool,
    monitor_running: bool,
) -> InputMonitorRuntimeAction {
    let should_run = settings.input_monitoring_enabled && live_input_running;
    match (monitor_running, should_run) {
        (false, true) => InputMonitorRuntimeAction::Start,
        (true, false) => InputMonitorRuntimeAction::Stop,
        _ => InputMonitorRuntimeAction::Unchanged,
    }
}

/// "Pause all" and turning recording off cover app sound too.
fn system_capture_allowed(settings: &AppSettings) -> bool {
    settings.system_audio_enabled && settings.recording_enabled && !settings.pause_all
}

/// Pure decision for `apply_system_capture_settings_action`. The session must be
/// stopped when the feature is disabled, recording is off, or pause-all is on
/// (§7/§2 pause semantics); otherwise the live settings are synced so the
/// running capture never operates on a frozen snapshot.
fn system_capture_settings_action(
    settings: &AppSettings,
    capturing: bool,
) -> SystemCaptureSettingsAction {
    if !capturing {
        return SystemCaptureSettingsAction::None;
    }
    if system_capture_allowed(settings) {
        SystemCaptureSettingsAction::Sync
    } else {
        SystemCaptureSettingsAction::Stop
    }
}

fn apply_input_monitor_settings(
    app: &AppHandle,
    backend_state: &BackendState,
) -> Result<(), String> {
    let Some(input_monitor_state) = app.try_state::<InputMonitorState>() else {
        return Ok(());
    };
    let input_monitor_state = input_monitor_state.inner().clone();
    let (settings, sample_rate) = {
        let backend = backend_state.lock().map_err(|error| error.to_string())?;
        (backend.settings(), backend.active_capture_sample_rate())
    };

    let mut monitor = input_monitor_state
        .lock()
        .map_err(|error| error.to_string())?;
    if let Some(error) = monitor.runtime_error() {
        debug_log::error(format!("[input-monitor] output_stream_error error={error}"));
        monitor.stop();
    }

    match input_monitor_runtime_action(&settings, sample_rate.is_some(), monitor.is_running()) {
        InputMonitorRuntimeAction::Start => {
            if let Some(sample_rate) = sample_rate {
                match monitor.start(sample_rate) {
                    Ok(()) => {
                        debug_log::event(format!("[input-monitor] start sample_rate={sample_rate}"))
                    }
                    Err(error) => {
                        monitor.stop();
                        debug_log::error(format!("[input-monitor] start_failed error={error}"));
                    }
                }
            }
        }
        InputMonitorRuntimeAction::Stop => {
            monitor.stop();
            debug_log::event("[input-monitor] stop");
        }
        InputMonitorRuntimeAction::Unchanged => {}
    }
    Ok(())
}

fn source_capture_retry_delay(attempts: u8) -> Duration {
    let index = attempts.saturating_sub(1) as usize;
    SOURCE_CAPTURE_RETRY_DELAYS[index.min(SOURCE_CAPTURE_RETRY_DELAYS.len() - 1)]
}

fn source_capture_start_decision(
    lifecycle: &SourceCaptureLifecycle,
    source_id: &str,
    now: Instant,
) -> SourceCaptureStartDecision {
    match lifecycle {
        SourceCaptureLifecycle::Idle => SourceCaptureStartDecision::Start { attempt: 1 },
        SourceCaptureLifecycle::Starting { .. } => SourceCaptureStartDecision::AlreadyStarting,
        SourceCaptureLifecycle::Running { .. } => SourceCaptureStartDecision::AlreadyRunning,
        SourceCaptureLifecycle::Stopping { .. } => SourceCaptureStartDecision::Stopping,
        SourceCaptureLifecycle::Failed {
            source_id: failed_source_id,
            failed_at,
            attempts,
        } if failed_source_id == source_id => {
            let delay = source_capture_retry_delay(*attempts);
            let retry_at = *failed_at + delay;
            match retry_at.checked_duration_since(now) {
                Some(retry_after) if !retry_after.is_zero() => {
                    SourceCaptureStartDecision::BackingOff { retry_after }
                }
                _ => SourceCaptureStartDecision::Start {
                    attempt: attempts.saturating_add(1).max(1),
                },
            }
        }
        SourceCaptureLifecycle::Failed { .. } => SourceCaptureStartDecision::Start { attempt: 1 },
    }
}

fn source_capture_mark_starting(
    lifecycle: &mut SourceCaptureLifecycle,
    source_id: &str,
    attempt: u8,
) {
    *lifecycle = SourceCaptureLifecycle::Starting {
        source_id: source_id.to_string(),
        attempt: attempt.max(1),
    };
}

fn source_capture_mark_running(lifecycle: &mut SourceCaptureLifecycle, source_id: &str) {
    *lifecycle = SourceCaptureLifecycle::Running {
        source_id: source_id.to_string(),
    };
}

fn source_capture_mark_stopping(lifecycle: &mut SourceCaptureLifecycle, source_id: &str) {
    *lifecycle = SourceCaptureLifecycle::Stopping {
        source_id: source_id.to_string(),
    };
}

fn source_capture_mark_failed(
    lifecycle: &mut SourceCaptureLifecycle,
    source_id: &str,
    failed_at: Instant,
) {
    let attempts = match lifecycle {
        SourceCaptureLifecycle::Starting {
            source_id: active_source,
            attempt,
        } if active_source == source_id => *attempt,
        SourceCaptureLifecycle::Failed {
            source_id: failed_source,
            attempts,
            ..
        } if failed_source == source_id => *attempts,
        _ => 1,
    };
    *lifecycle = SourceCaptureLifecycle::Failed {
        source_id: source_id.to_string(),
        failed_at,
        attempts: attempts.max(1),
    };
}

fn source_capture_mark_idle(lifecycle: &mut SourceCaptureLifecycle) {
    *lifecycle = SourceCaptureLifecycle::Idle;
}

fn source_capture_recovery_pending(lifecycle: &SourceCaptureLifecycle, source_id: &str) -> bool {
    matches!(
        lifecycle,
        SourceCaptureLifecycle::Failed {
            source_id: failed_source_id,
            ..
        } if failed_source_id == source_id
    )
}

fn source_capture_failure_diagnostic(
    source_id: &str,
    attempt: u8,
    screen_recording_status: permissions::PermissionGrantStatus,
    error: &str,
) -> String {
    format!(
        "[source-capture] error source_id={} attempt={} screen_recording_status={:?} next_retry_ms={} error={}",
        source_id,
        attempt.max(1),
        screen_recording_status,
        source_capture_retry_delay(attempt.max(1)).as_millis(),
        error
    )
}

/// Reconcile an active system-audio capture session with newly applied settings.
/// If the feature was disabled, recording turned off, or pause-all turned on,
/// tear the session down the same way `stop_source_capture` does (drop the
/// stream handle, flush/stop the backend session, clear detection, emit
/// `source-capture-stopped`). Otherwise propagate the new settings to the live
/// system `CaptureController` so threshold/chunk-timing changes take effect
/// mid-capture without restarting the stream.
fn apply_system_capture_settings_action(
    app: &AppHandle,
    settings: &AppSettings,
    backend_state: &BackendState,
    system_capture_state: &SystemCaptureState,
    source_capture_lifecycle_state: &SourceCaptureLifecycleState,
    detected_source_state: &DetectedSourceState,
    meeting_state: &MeetingState,
) -> Result<(), String> {
    let capturing = system_capture_state
        .lock()
        .map(|slot| slot.is_some())
        .unwrap_or(false);
    match system_capture_settings_action(settings, capturing) {
        SystemCaptureSettingsAction::Stop => {
            stop_source_capture_runtime(
                app,
                backend_state,
                system_capture_state,
                source_capture_lifecycle_state,
                detected_source_state,
                meeting_state,
            )?;
        }
        SystemCaptureSettingsAction::Sync => {
            let mut backend = backend_state.lock().map_err(|error| error.to_string())?;
            backend.sync_system_capture_settings();
        }
        SystemCaptureSettingsAction::None => {}
    }
    Ok(())
}

fn live_events_for_dispatch(
    backend: &mut AppBackend,
) -> (Option<LiveEventHandler>, Vec<LiveTranscriptEvent>) {
    let handler = backend.live_event_handler();
    let events = backend.drain_live_events();
    (handler, events)
}

fn dispatch_live_events(handler: Option<LiveEventHandler>, events: Vec<LiveTranscriptEvent>) {
    if events.is_empty() {
        return;
    }

    let Some(handler) = handler else {
        log_error!("[wakenote] WARN: live events generated before handler was set");
        return;
    };

    for event in events {
        handler(event);
    }
}

fn overlay_level_emit_due(last_emit: &Mutex<Instant>) -> bool {
    let now = Instant::now();
    let Ok(mut last_emit_at) = last_emit.lock() else {
        return false;
    };
    if now.duration_since(*last_emit_at) < OVERLAY_LEVEL_EMIT_INTERVAL {
        return false;
    }
    *last_emit_at = now;
    true
}

/// Sends one audio source's loudness to the live waveform. Each source reports
/// on its own, and the waveform draws the loudest one.
fn waveform_level_emitter(app: &AppHandle) -> impl Fn(&AudioFrame) + Send + Sync + 'static {
    let app = app.clone();
    let throttle = Mutex::new(Instant::now() - OVERLAY_LEVEL_EMIT_INTERVAL);
    move |frame| {
        if overlay_level_emit_due(&throttle) {
            overlay::emit_waveform_levels(
                &app,
                overlay::waveform_levels_from_samples(
                    &frame.samples,
                    overlay::OVERLAY_WAVEFORM_BAR_COUNT,
                ),
            );
        }
    }
}

/// The UI polls microphones every 100 ms while input runs. A recent scan is
/// reused, and only one scan thread runs at a time, so a stalled Core Audio
/// call cannot pile up threads.
const MICROPHONE_SCAN_REUSE: Duration = Duration::from_secs(1);
const MICROPHONE_SCAN_WAIT: Duration = Duration::from_millis(600);
/// A scan still running after this long is abandoned and a new one may start.
const MICROPHONE_SCAN_STALL: Duration = Duration::from_secs(10);

#[derive(Debug, Default)]
struct MicrophoneScans {
    latest: Option<(Instant, Vec<MicrophoneDevice>)>,
    running: Option<(u64, Instant)>,
    next_id: u64,
}

#[derive(Debug, PartialEq)]
enum MicrophoneScanStep {
    Reuse(Vec<MicrophoneDevice>),
    Start(u64),
    Wait,
}

impl MicrophoneScans {
    const fn new() -> Self {
        Self {
            latest: None,
            running: None,
            next_id: 0,
        }
    }

    fn step(&mut self, now: Instant) -> MicrophoneScanStep {
        if let Some((scanned_at, devices)) = &self.latest
            && now.duration_since(*scanned_at) < MICROPHONE_SCAN_REUSE
        {
            return MicrophoneScanStep::Reuse(devices.clone());
        }
        if self
            .running
            .is_some_and(|(_, started_at)| now.duration_since(started_at) < MICROPHONE_SCAN_STALL)
        {
            return MicrophoneScanStep::Wait;
        }
        self.next_id += 1;
        self.running = Some((self.next_id, now));
        MicrophoneScanStep::Start(self.next_id)
    }

    fn finish(&mut self, id: u64, devices: Vec<MicrophoneDevice>, now: Instant) {
        self.latest = Some((now, devices));
        if self.running.is_some_and(|(running, _)| running == id) {
            self.running = None;
        }
    }
}

struct MicrophoneScanState {
    scans: Mutex<MicrophoneScans>,
    finished: Condvar,
}

static MICROPHONE_SCANS: MicrophoneScanState = MicrophoneScanState {
    scans: Mutex::new(MicrophoneScans::new()),
    finished: Condvar::new(),
};

async fn resolve_microphones_for_ui(settings: AppSettings) -> Vec<MicrophoneDevice> {
    if permissions::microphone_access_undecided() {
        return fallback_microphones(&settings);
    }
    let fallback_settings = settings.clone();
    tauri::async_runtime::spawn_blocking(move || match scanned_microphones() {
        Some(devices) => {
            stable_microphone_options(&settings, with_fallback_flags(&settings, devices))
        }
        None => fallback_microphones(&settings),
    })
    .await
    .unwrap_or_else(|_| fallback_microphones(&fallback_settings))
}

/// Latest scanned devices, waiting briefly for a scan when none is recent.
/// Falls back to the last known list when the scan does not finish in time.
fn scanned_microphones() -> Option<Vec<MicrophoneDevice>> {
    let mut scans = MICROPHONE_SCANS.scans.lock().ok()?;
    match scans.step(Instant::now()) {
        MicrophoneScanStep::Reuse(devices) => return Some(devices),
        MicrophoneScanStep::Start(id) => {
            thread::spawn(move || {
                let devices = scan_microphones();
                if let Ok(mut scans) = MICROPHONE_SCANS.scans.lock() {
                    scans.finish(id, devices, Instant::now());
                }
                MICROPHONE_SCANS.finished.notify_all();
            });
        }
        MicrophoneScanStep::Wait => {}
    }
    let (scans, _) = MICROPHONE_SCANS
        .finished
        .wait_timeout_while(scans, MICROPHONE_SCAN_WAIT, |scans| scans.running.is_some())
        .ok()?;
    scans.latest.as_ref().map(|(_, devices)| devices.clone())
}

fn scan_microphones() -> Vec<MicrophoneDevice> {
    let mut devices = microphone_devices_from_input_devices("default", list_input_devices());
    let volume_backend = PlatformVolumeBackend::new();
    let system_devices = volume_backend.input_devices().unwrap_or_default();
    let default_uid = volume_backend.default_input_uid().ok().flatten();
    for device in &mut devices {
        device.core_audio_uid = if device.id == "default" {
            default_uid.clone()
        } else {
            system_devices
                .iter()
                .find(|candidate| {
                    candidate.legacy_cpal_id.as_deref() == Some(device.id.as_str())
                        && candidate.label == device.label
                })
                .map(|candidate| candidate.uid.clone())
        };
    }
    devices
}

/// Scans are shared across settings, so mark System Default as a fallback here.
fn with_fallback_flags(
    settings: &AppSettings,
    mut devices: Vec<MicrophoneDevice>,
) -> Vec<MicrophoneDevice> {
    for device in &mut devices {
        device.fallback = device.id == "default" && settings.selected_microphone != "default";
    }
    devices
}

fn stable_microphone_options(
    settings: &AppSettings,
    mut devices: Vec<MicrophoneDevice>,
) -> Vec<MicrophoneDevice> {
    for configured in &settings.capture_microphones {
        if devices.iter().any(|device| device.id == configured.id) {
            continue;
        }
        let same_name_available = devices
            .iter()
            .filter(|device| {
                device.available && microphone_labels_match(&device.label, &configured.label)
            })
            .count();
        if same_name_available == 1 {
            continue;
        }
        devices.push(MicrophoneDevice {
            id: configured.id.clone(),
            label: configured.label.clone(),
            core_audio_uid: configured.core_audio_uid.clone(),
            available: false,
            fallback: false,
        });
    }
    devices
}

fn fallback_microphones(settings: &AppSettings) -> Vec<MicrophoneDevice> {
    stable_microphone_options(
        settings,
        vec![MicrophoneDevice {
            id: "default".to_string(),
            label: "System Default".to_string(),
            core_audio_uid: None,
            available: true,
            fallback: settings.selected_microphone != "default",
        }],
    )
}

fn resolve_capture_device_with_timeout(
    device_id: String,
    label_hint: Option<String>,
    core_audio_uid: Option<String>,
) -> Result<ResolvedCpalInputDevice, LiveCaptureError> {
    let (sender, receiver) = mpsc::channel();
    thread::spawn(move || {
        let _ = sender.send(CpalAudioInput::resolve_device_with_uid(
            &device_id,
            label_hint.as_deref(),
            core_audio_uid.as_deref(),
        ));
    });

    match receiver.recv_timeout(AUDIO_DEVICE_RESOLVE_TIMEOUT) {
        Ok(result) => result,
        Err(mpsc::RecvTimeoutError::Timeout) => Err(LiveCaptureError::Cpal(format!(
            "audio device lookup did not finish within {} seconds",
            AUDIO_DEVICE_RESOLVE_TIMEOUT.as_secs()
        ))),
        Err(mpsc::RecvTimeoutError::Disconnected) => Err(LiveCaptureError::Cpal(
            "audio device lookup disconnected".to_string(),
        )),
    }
}

#[tauri::command]
fn app_status(
    app: AppHandle,
    state: State<'_, BackendState>,
    live_state: State<'_, LiveCaptureState>,
) -> Result<AppStatus, String> {
    let (dropped_frames, stream_error) = live_state
        .lock()
        .map(|live_capture| {
            (
                live_capture.total_dropped_frame_count(),
                live_capture.first_runtime_error(),
            )
        })
        .unwrap_or((0, None));
    let (settings, status) = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        (
            backend.settings(),
            with_live_runtime_warning(backend.app_status(), dropped_frames, stream_error),
        )
    };
    update_tray_presentation(&app, &settings, &status);
    Ok(status)
}

/// `app_status` without the job list, which can hold thousands of entries. The
/// level meter polls this many times a second.
#[tauri::command]
fn live_status(
    app: AppHandle,
    state: State<'_, BackendState>,
    live_state: State<'_, LiveCaptureState>,
) -> Result<AppStatus, String> {
    let mut status = app_status(app, state, live_state)?;
    status.queue.jobs.clear();
    Ok(status)
}

#[tauri::command]
async fn list_microphones(state: State<'_, BackendState>) -> Result<Vec<MicrophoneDevice>, String> {
    let settings = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        backend.settings()
    };
    Ok(resolve_microphones_for_ui(settings).await)
}

fn input_levels_for_entries(
    levels: &MicrophoneLevelService<PlatformVolumeBackend>,
    entries: &[CaptureMicrophoneEntry],
) -> Vec<MicrophoneInputLevel> {
    entries
        .iter()
        .map(|entry| {
            let unavailable = |error: String| MicrophoneInputLevel {
                device_id: entry.id.clone(),
                label: entry.label.clone(),
                volume_percent: None,
                writable: false,
                available: false,
                error: Some(error),
            };
            if permissions::microphone_access_undecided() {
                return unavailable("Allow microphone access first.".to_string());
            }
            levels
                .level_for(entry)
                .unwrap_or_else(|error| unavailable(error.user_message()))
        })
        .collect()
}

// Core Audio can take a while to answer, so the main thread must not wait for it.
#[tauri::command(async)]
fn microphone_input_levels(
    backend: State<'_, BackendState>,
    levels: State<'_, MicrophoneLevelState>,
) -> Result<Vec<MicrophoneInputLevel>, String> {
    let entries = backend
        .lock()
        .map_err(|error| error.to_string())?
        .settings()
        .capture_microphones;
    Ok(input_levels_for_entries(levels.as_ref(), &entries))
}

// Core Audio can take a while to answer, so the main thread must not wait for it.
#[tauri::command(async)]
fn set_microphone_input_volume(
    device_id: String,
    volume_percent: u8,
    backend: State<'_, BackendState>,
    levels: State<'_, MicrophoneLevelState>,
) -> Result<Vec<MicrophoneInputLevel>, String> {
    let entries = backend
        .lock()
        .map_err(|error| error.to_string())?
        .settings()
        .capture_microphones;
    let configured = entries
        .iter()
        .find(|entry| entry.id == device_id)
        .ok_or_else(|| format!("Unknown configured microphone: {device_id}"))?;
    levels
        .set_volume(configured, volume_percent.min(100))
        .map_err(|error| error.user_message())?;
    Ok(input_levels_for_entries(levels.as_ref(), &entries))
}

fn spawn_microphone_input_level_observer(
    app: AppHandle,
    backend: BackendState,
    levels: MicrophoneLevelState,
) {
    tauri::async_runtime::spawn(async move {
        let mut previous = Vec::new();
        let mut interval = tokio::time::interval(Duration::from_millis(250));
        loop {
            interval.tick().await;
            let entries = match backend.lock() {
                Ok(backend) => backend.settings().capture_microphones,
                Err(error) => {
                    log_error!("[microphone-level] settings lock failed: {error}");
                    continue;
                }
            };
            let next = input_levels_for_entries(levels.as_ref(), &entries);
            if wakenote::microphone_level::levels_changed(&previous, &next) {
                previous = next.clone();
                let _ = app.emit(MICROPHONE_INPUT_LEVELS_CHANGED_EVENT, next);
            }
        }
    });
}

#[tauri::command]
async fn merge_transcript_audio(
    app: AppHandle,
    request: MergeAudioRequest,
) -> Result<AudioMergeResult, String> {
    let _update_activity = RESTART_GATE.long_activity()?;
    let progress_app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        merge_audio_to_m4a(request, move |progress| {
            let _ = progress_app.emit("audio-merge-progress", progress);
        })
    })
    .await
    .map_err(|error| format!("audio merge task failed: {error}"))?
}

#[tauri::command]
fn list_models(state: State<'_, BackendState>) -> Result<Vec<ModelDescriptor>, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    Ok(backend.model_registry())
}

#[tauri::command]
fn verify_model(
    state: State<'_, BackendState>,
    model_id: String,
) -> Result<Vec<ModelDescriptor>, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    backend.verify_model(&model_id)
}

#[tauri::command]
fn download_model(
    app: AppHandle,
    state: State<'_, BackendState>,
    transcription_state: State<'_, AutoTranscriptionState>,
    model_id: String,
) -> Result<Vec<ModelDescriptor>, String> {
    let update_activity = RESTART_GATE.long_activity()?;
    let prepared = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        backend.prepare_model_download(&model_id)?
    };
    let model_directory = prepared.model_directory.clone();
    let model = prepared.model.clone();
    let backend_state = state.inner().clone();
    let transcription_state = transcription_state.inner().clone();
    thread::spawn(move || {
        let _update_activity = update_activity;
        let store = ModelStore::new(model_directory);
        // sherpa-onnx models download a .tar.bz2 and extract in place; whisper
        // models download a single .bin. Both paths record an Error status into
        // the store on failure (surfaced via the registry snapshot); log here so
        // a failed background download is observable in the app log too.
        let result = match model.provider_runtime.as_str() {
            "sherpa-onnx" => store.download_and_extract_sherpa_model(&model),
            "qwen3-asr" => store.install_qwen3_asr_model(&model),
            _ => store.download_model(&model),
        };
        if let Err(error) = result {
            log_error!("[models] download {} failed: {error}", model.id);
        }
        // Recordings wait while their model downloads, whichever way that ends.
        kick_transcription_worker_if_needed(app, backend_state, transcription_state);
    });

    Ok(prepared.registry)
}

#[tauri::command]
fn cancel_model_download(
    state: State<'_, BackendState>,
    model_id: String,
) -> Result<Vec<ModelDescriptor>, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    backend.cancel_model_download(&model_id)
}

#[tauri::command]
fn delete_model(
    state: State<'_, BackendState>,
    model_id: String,
) -> Result<Vec<ModelDescriptor>, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    backend.delete_model(&model_id)
}

#[tauri::command]
fn queue_snapshot(state: State<'_, BackendState>) -> Result<QueueSnapshot, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    Ok(backend.queue_snapshot())
}

#[tauri::command]
fn permission_snapshot() -> AppPermissions {
    permissions::permission_snapshot()
}

#[tauri::command]
async fn request_accessibility_permission() -> Result<AppPermissions, String> {
    tauri::async_runtime::spawn_blocking(permissions::request_accessibility_permission)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn open_accessibility_permission_settings() -> Result<(), String> {
    permissions::open_accessibility_permission_settings()
}

#[tauri::command]
async fn request_microphone_permission() -> Result<AppPermissions, String> {
    tauri::async_runtime::spawn_blocking(permissions::request_microphone_permission)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn open_microphone_permission_settings() -> Result<(), String> {
    permissions::open_microphone_permission_settings()
}

#[tauri::command]
async fn request_screen_recording_permission() -> Result<AppPermissions, String> {
    tauri::async_runtime::spawn_blocking(permissions::request_screen_recording_permission)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn open_screen_recording_settings() -> Result<(), String> {
    permissions::open_screen_recording_permission_settings()
}

#[tauri::command]
fn open_permission_drag_shelf(
    app: AppHandle,
    state: State<'_, BackendState>,
    target: PermissionDragTarget,
) -> Result<AppPermissions, String> {
    let language = state
        .lock()
        .map_err(|error| error.to_string())?
        .settings()
        .app_language
        .into();
    permission_drag::show_permission_drag_shelf(&app, target, language)?;
    Ok(permissions::permission_snapshot())
}

#[tauri::command]
async fn recent_transcripts(
    state: State<'_, BackendState>,
    limit: Option<usize>,
) -> Result<Vec<RecentTranscript>, String> {
    let save_root = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        expand_user_path(backend.settings().save_root)
    };
    let limit = normalize_recent_transcript_limit(limit);

    tauri::async_runtime::spawn_blocking(move || {
        wakenote::commands::recent_transcripts_from_save_root(&save_root, limit)
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
async fn recent_dictations(
    state: State<'_, BackendState>,
    limit: Option<usize>,
) -> Result<Vec<wakenote::commands::RecentDictation>, String> {
    let (save_root, hidden) = dictation_history(&state)?;
    let limit = normalize_recent_transcript_limit(Some(limit.unwrap_or(10)));
    tauri::async_runtime::spawn_blocking(move || {
        wakenote::commands::recent_dictations_from_save_root(&save_root, limit, &hidden)
    })
    .await
    .map_err(|error| error.to_string())
}

/// Where dictations are saved, and the transcripts that the user has hidden.
fn dictation_history(state: &BackendState) -> Result<(PathBuf, BTreeSet<String>), String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    let hidden = backend
        .load_list_visibility()
        .map_err(|error| error.to_string())?
        .transcripts;
    Ok((expand_user_path(backend.settings().save_root), hidden))
}

/// Returns whether there was a dictation to copy.
fn copy_last_dictation_blocking(state: &BackendState) -> Result<bool, String> {
    let (save_root, hidden) = dictation_history(state)?;
    match wakenote::commands::last_dictation_text(&save_root, &hidden) {
        Some(text) => wakenote::text_input::copy_dictation_text_to_clipboard(&text).map(|()| true),
        None => Ok(false),
    }
}

#[tauri::command]
async fn copy_last_dictation(state: State<'_, BackendState>) -> Result<bool, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || copy_last_dictation_blocking(&state))
        .await
        .map_err(|error| error.to_string())?
}

fn copy_last_dictation_from_tray(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || {
        let (state, message) = match copy_last_dictation_blocking(&app.state::<BackendState>()) {
            Ok(true) => (
                overlay::DictationOverlayState::Notice,
                "Copied last dictation",
            ),
            Ok(false) => (overlay::DictationOverlayState::Notice, "No dictation yet"),
            Err(error) => {
                log_error!("[dictation] could not copy the last dictation: {error}");
                (
                    overlay::DictationOverlayState::Error,
                    "Could not copy the last dictation",
                )
            }
        };
        // A recording keeps its bubble.
        if dictation_stage(&app) != DictationStage::Recording {
            show_idle_bubble(&app, state, message.into());
        }
    });
}

#[tauri::command]
async fn transcript_days(
    state: State<'_, BackendState>,
) -> Result<Vec<wakenote::commands::TranscriptDay>, String> {
    let save_root = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        expand_user_path(backend.settings().save_root)
    };

    tauri::async_runtime::spawn_blocking(move || {
        wakenote::commands::transcript_days_from_save_root(&save_root)
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
async fn transcripts_for_day(
    state: State<'_, BackendState>,
    day: String,
    download: bool,
) -> Result<Vec<RecentTranscript>, String> {
    let save_root = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        expand_user_path(backend.settings().save_root)
    };

    tauri::async_runtime::spawn_blocking(move || {
        wakenote::commands::transcripts_for_day_from_save_root(&save_root, &day, download)
    })
    .await
    .map_err(|error| error.to_string())
}

/// Every new search makes the ones before it stop. The page of a day asks only
/// for the counts and ⌘K also for transcripts, so each stops only its own.
static TRANSCRIPT_SEARCHES: [AtomicU64; 2] = [AtomicU64::new(0), AtomicU64::new(0)];

#[tauri::command]
async fn search_transcripts(
    state: State<'_, BackendState>,
    query: String,
    limit: usize,
) -> Result<wakenote::commands::TranscriptSearch, String> {
    let newest = &TRANSCRIPT_SEARCHES[usize::from(limit > 0)];
    let search = newest.fetch_add(1, Ordering::Relaxed) + 1;
    let (save_root, hidden) = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        (
            expand_user_path(backend.settings().save_root),
            backend
                .load_list_visibility()
                .map_err(|error| error.to_string())?
                .transcripts,
        )
    };
    let limit = normalize_recent_transcript_limit(Some(limit));
    tauri::async_runtime::spawn_blocking(move || {
        wakenote::commands::search_transcripts_from_save_root(
            &save_root,
            &query,
            limit,
            &hidden,
            || newest.load(Ordering::Relaxed) != search,
        )
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
async fn export_all_transcript_days(
    state: State<'_, BackendState>,
    destination_parent: String,
) -> Result<wakenote::transcript_export::TranscriptExportResult, String> {
    let _update_activity = RESTART_GATE.long_activity()?;
    let (save_root, custom_sources) = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        let settings = backend.settings();
        (
            expand_user_path(settings.save_root),
            settings.custom_sources,
        )
    };

    tauri::async_runtime::spawn_blocking(move || {
        wakenote::transcript_export::export_all_transcript_days(
            &save_root,
            Path::new(&destination_parent),
            &custom_sources,
        )
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn export_transcript_day(
    state: State<'_, BackendState>,
    day: String,
    destination_path: String,
    overwrite: Option<bool>,
) -> Result<wakenote::transcript_export::TranscriptExportResult, String> {
    let _update_activity = RESTART_GATE.long_activity()?;
    let (save_root, custom_sources) = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        let settings = backend.settings();
        (
            expand_user_path(settings.save_root),
            settings.custom_sources,
        )
    };

    tauri::async_runtime::spawn_blocking(move || {
        wakenote::transcript_export::export_transcript_day(
            &save_root,
            &day,
            Path::new(&destination_path),
            &custom_sources,
            overwrite.unwrap_or(false),
        )
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn rebuild_transcript_day_index(
    state: State<'_, BackendState>,
    day: String,
    download: bool,
) -> Result<Vec<RecentTranscript>, String> {
    let save_root = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        expand_user_path(backend.settings().save_root)
    };

    tauri::async_runtime::spawn_blocking(move || {
        wakenote::commands::rebuild_transcript_day_index_from_save_root(&save_root, &day, download)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn emit_llm_run_update(app: &AppHandle, snapshot: &LlmReportRunSnapshot) {
    let _ = app.emit(EVENT_LLM_REPORT_RUN_UPDATED, snapshot.clone());
}

/// Works through the accepted reports. Harmless while a worker is at it.
fn spawn_llm_report_worker(app: AppHandle, backend_state: BackendState, run_state: LlmRunState) {
    tauri::async_runtime::spawn(async move {
        wakenote::llm_runs::run_llm_reports(
            &run_state,
            &ReqwestChatClient::default(),
            |kind| {
                let backend = backend_state.lock().map_err(|error| error.to_string())?;
                let settings = backend.settings();
                let target = backend.chat_target(kind.provider(&settings))?;
                Ok((settings, target))
            },
            |snapshot| emit_llm_run_update(&app, snapshot),
        )
        .await;
    });
}

#[tauri::command]
async fn start_llm_report(
    app: AppHandle,
    backend_state: State<'_, BackendState>,
    run_state: State<'_, LlmRunState>,
    request: wakenote::llm::LlmGenerateRequest,
) -> Result<LlmReportRunSnapshot, String> {
    let _update_activity = RESTART_GATE.activity()?;
    let (settings, target) = {
        let backend = backend_state.lock().map_err(|error| error.to_string())?;
        let settings = backend.settings();
        let target = backend.chat_target(request.kind.provider(&settings))?;
        (settings, target)
    };
    let store = LlmRunStore::new(expand_user_path(&settings.save_root));
    let max_iterations = clamp_llm_max_iterations(settings.llm_max_iterations);
    let snapshot = run_state.lock().map_err(|error| error.to_string())?.start(
        &store,
        request,
        None,
        target.model(&settings.openrouter_model),
        max_iterations,
        &llm_now(),
    )?;
    emit_llm_run_update(&app, &snapshot);
    spawn_llm_report_worker(
        app,
        backend_state.inner().clone(),
        run_state.inner().clone(),
    );
    Ok(snapshot)
}

#[tauri::command]
async fn list_llm_report_runs(
    backend_state: State<'_, BackendState>,
) -> Result<Vec<LlmReportRunSnapshot>, String> {
    let save_root = {
        let backend = backend_state.lock().map_err(|error| error.to_string())?;
        expand_user_path(backend.settings().save_root)
    };
    LlmRunStore::new(save_root).list().map(|records| {
        records
            .into_iter()
            .map(|record| record.snapshot())
            .collect()
    })
}

#[tauri::command]
async fn cancel_llm_report(
    app: AppHandle,
    backend_state: State<'_, BackendState>,
    run_state: State<'_, LlmRunState>,
    run_id: String,
) -> Result<LlmReportRunSnapshot, String> {
    let save_root = {
        let backend = backend_state.lock().map_err(|error| error.to_string())?;
        expand_user_path(backend.settings().save_root)
    };
    let snapshot = run_state
        .lock()
        .map_err(|error| error.to_string())?
        .request_cancel(&LlmRunStore::new(save_root), &run_id, &llm_now())?;
    emit_llm_run_update(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
async fn retry_llm_report(
    app: AppHandle,
    backend_state: State<'_, BackendState>,
    run_state: State<'_, LlmRunState>,
    run_id: String,
) -> Result<LlmReportRunSnapshot, String> {
    let _update_activity = RESTART_GATE.activity()?;
    let settings = backend_state
        .lock()
        .map_err(|error| error.to_string())?
        .settings();
    let store = LlmRunStore::new(expand_user_path(&settings.save_root));
    let source = store.load(&run_id)?;
    let target = backend_state
        .lock()
        .map_err(|error| error.to_string())?
        .chat_target(source.request.kind.provider(&settings))?;
    let max_iterations = clamp_llm_max_iterations(settings.llm_max_iterations);
    let snapshot = run_state.lock().map_err(|error| error.to_string())?.retry(
        &store,
        source,
        target.model(&settings.openrouter_model),
        max_iterations,
        &llm_now(),
    )?;
    emit_llm_run_update(&app, &snapshot);
    spawn_llm_report_worker(
        app,
        backend_state.inner().clone(),
        run_state.inner().clone(),
    );
    Ok(snapshot)
}

#[tauri::command]
async fn list_llm_report_history(
    state: State<'_, BackendState>,
) -> Result<Vec<wakenote::llm::LlmReportHistoryItem>, String> {
    let save_root = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        backend.settings().save_root
    };

    tauri::async_runtime::spawn_blocking(move || wakenote::llm::list_llm_report_history(&save_root))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn load_llm_report_history_detail(
    state: State<'_, BackendState>,
    report_id: String,
) -> Result<wakenote::llm::LlmReportHistoryDetail, String> {
    let save_root = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        backend.settings().save_root
    };

    tauri::async_runtime::spawn_blocking(move || {
        wakenote::llm::load_llm_report_history_detail(&save_root, &report_id)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn export_llm_report(
    state: State<'_, BackendState>,
    report_id: String,
    destination_path: String,
) -> Result<String, String> {
    let _update_activity = RESTART_GATE.long_activity()?;
    let save_root = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        backend.settings().save_root
    };

    tauri::async_runtime::spawn_blocking(move || {
        wakenote::llm::export_llm_report(&save_root, &report_id, &destination_path)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn allow_audio_playback(app: AppHandle, audio_path: String) -> Result<(), String> {
    let path = PathBuf::from(audio_path);
    let validated_path = path.clone();
    tauri::async_runtime::spawn_blocking(move || validate_audio_playback_file(&validated_path))
        .await
        .map_err(|error| error.to_string())??;
    app.asset_protocol_scope()
        .allow_file(&path)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn upload_audio_file(
    state: State<'_, BackendState>,
    source_path: String,
) -> Result<UploadedAudio, String> {
    let _update_activity = RESTART_GATE.activity()?;
    let mut backend = state.lock().map_err(|error| error.to_string())?;
    backend.upload_audio_file(source_path, chrono::Local::now())
}

#[tauri::command]
async fn analyze_audio_waveform(
    audio_path: String,
    bucket_count: Option<usize>,
) -> Result<AudioWaveform, String> {
    let path = PathBuf::from(audio_path);
    validate_audio_playback_file(&path)?;
    tauri::async_runtime::spawn_blocking(move || {
        wakenote::audio_analysis::analyze_audio_waveform(&path, bucket_count)
            .map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
fn enqueue_audio_file(
    app: AppHandle,
    state: State<'_, BackendState>,
    transcription_state: State<'_, AutoTranscriptionState>,
    audio_path: String,
    model_id: Option<String>,
) -> Result<QueueSnapshot, String> {
    let snapshot = {
        let mut backend = state.lock().map_err(|error| error.to_string())?;
        backend.enqueue_audio_file(audio_path, model_id)
    };
    kick_transcription_worker_if_needed(
        app,
        state.inner().clone(),
        transcription_state.inner().clone(),
    );
    Ok(snapshot)
}

#[tauri::command]
fn enqueue_backlog(
    app: AppHandle,
    state: State<'_, BackendState>,
    transcription_state: State<'_, AutoTranscriptionState>,
    save_root: String,
) -> Result<QueueSnapshot, String> {
    let snapshot = {
        let mut backend = state.lock().map_err(|error| error.to_string())?;
        backend
            .enqueue_backlog(save_root)
            .map_err(|error| error.to_string())?
    };
    kick_transcription_worker_if_needed(
        app,
        state.inner().clone(),
        transcription_state.inner().clone(),
    );
    Ok(snapshot)
}

#[tauri::command]
fn retry_job(
    app: AppHandle,
    state: State<'_, BackendState>,
    transcription_state: State<'_, AutoTranscriptionState>,
    id: u64,
) -> Result<QueueSnapshot, String> {
    let snapshot = {
        let mut backend = state.lock().map_err(|error| error.to_string())?;
        backend.retry_job(id)?
    };
    kick_transcription_worker_if_needed(
        app,
        state.inner().clone(),
        transcription_state.inner().clone(),
    );
    Ok(snapshot)
}

#[tauri::command]
fn regenerate_transcript(
    app: AppHandle,
    state: State<'_, BackendState>,
    transcription_state: State<'_, AutoTranscriptionState>,
    audio_path: String,
    model_id: Option<String>,
) -> Result<QueueSnapshot, String> {
    let snapshot = {
        let mut backend = state.lock().map_err(|error| error.to_string())?;
        backend.regenerate_transcript(audio_path, model_id)?
    };
    kick_transcription_worker_if_needed(
        app,
        state.inner().clone(),
        transcription_state.inner().clone(),
    );
    Ok(snapshot)
}

#[tauri::command]
fn reprocess_jobs(
    app: AppHandle,
    state: State<'_, BackendState>,
    transcription_state: State<'_, AutoTranscriptionState>,
    ids: Vec<u64>,
    model_id: String,
) -> Result<QueueSnapshot, String> {
    let snapshot = {
        let mut backend = state.lock().map_err(|error| error.to_string())?;
        backend.reprocess_jobs(ids, model_id)?
    };
    kick_transcription_worker_if_needed(
        app,
        state.inner().clone(),
        transcription_state.inner().clone(),
    );
    Ok(snapshot)
}

#[tauri::command]
fn trash_activity_jobs(
    state: State<'_, BackendState>,
    ids: Vec<u64>,
) -> Result<TrashActivityJobsResult, String> {
    {
        let mut backend = state.lock().map_err(|error| error.to_string())?;
        backend.prepare_activity_jobs_for_deletion(&ids)?;
    }

    let deadline = Instant::now() + ACTIVITY_DELETE_WORKER_TIMEOUT;
    loop {
        let active = {
            let backend = state.lock().map_err(|error| error.to_string())?;
            ids.iter()
                .copied()
                .filter(|id| backend.transcription_job_is_active(*id))
                .collect::<Vec<_>>()
        };
        if active.is_empty() {
            break;
        }
        if Instant::now() >= deadline {
            return Err(format!(
                "timed out waiting for cancelled transcription workers: {}",
                active
                    .iter()
                    .map(u64::to_string)
                    .collect::<Vec<_>>()
                    .join(", ")
            ));
        }
        thread::sleep(Duration::from_millis(50));
    }

    let mut backend = state.lock().map_err(|error| error.to_string())?;
    backend.trash_activity_jobs_with(ids, move_recording_bundle_to_trash_and_refresh)
}

#[tauri::command]
fn trash_transcripts(
    state: State<'_, BackendState>,
    transcript_paths: Vec<String>,
) -> Result<TrashTranscriptsResult, String> {
    let mut backend = state.lock().map_err(|error| error.to_string())?;
    backend.trash_transcripts_with(
        transcript_paths.into_iter().map(PathBuf::from).collect(),
        wakenote::trash::move_recording_bundle_to_trash,
    )
}

fn move_recording_bundle_to_trash_and_refresh(path: &Path) -> Result<(), String> {
    let Some(bundle) = wakenote::trash::move_recording_bundle_to_trash(path)? else {
        return Ok(());
    };
    if let Err(index_error) = refresh_transcript_day_index_for_recording_path(path) {
        return match wakenote::trash::restore_recording_bundle(&bundle) {
            Ok(()) => Err(format!(
                "failed to refresh Transcript index: {index_error}; bundle restored"
            )),
            Err(restore_error) => Err(format!(
                "failed to refresh Transcript index: {index_error}; rollback incomplete: {restore_error}"
            )),
        };
    }
    Ok(())
}

#[tauri::command]
fn open_transcript_folder(path: String) -> Result<(), String> {
    let request = open_containing_folder_request(PathBuf::from(path))?;
    wakenote::host::reveal_path_command(&request.path, request.reveal)
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn skip_job(state: State<'_, BackendState>, id: u64) -> Result<QueueSnapshot, String> {
    let mut backend = state.lock().map_err(|error| error.to_string())?;
    backend.skip_job(id)
}

#[tauri::command]
fn mark_all_activity_read(state: State<'_, BackendState>) -> Result<QueueSnapshot, String> {
    let mut backend = state.lock().map_err(|error| error.to_string())?;
    Ok(backend.mark_all_activity_read())
}

#[tauri::command]
fn cancel_current_transcription(state: State<'_, BackendState>) -> Result<QueueSnapshot, String> {
    let mut backend = state.lock().map_err(|error| error.to_string())?;
    backend.cancel_current_transcription()
}

#[tauri::command]
fn cancel_activity_job(state: State<'_, BackendState>, id: u64) -> Result<QueueSnapshot, String> {
    let mut backend = state.lock().map_err(|error| error.to_string())?;
    backend.cancel_transcription_job(id)
}

#[tauri::command]
fn dictation_state(state: State<'_, DictationState>) -> Result<DictationStatePayload, String> {
    state
        .lock()
        .map(|runtime| runtime.payload(None))
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn cancel_dictation(app: AppHandle) -> Result<DictationStatePayload, String> {
    let _ = cancel_dictation_runtime(&app)?;
    app.try_state::<DictationState>()
        .ok_or_else(|| "dictation runtime is unavailable".to_string())?
        .lock()
        .map(|runtime| runtime.payload(None))
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn cancel_current_operation(app: AppHandle, state: State<'_, BackendState>) -> Result<(), String> {
    if cancel_dictation_runtime(&app)? {
        return Ok(());
    }
    let (settings, status) = {
        let mut backend = state.lock().map_err(|error| error.to_string())?;
        backend.cancel_current_operation()?;
        (backend.settings(), backend.app_status())
    };
    update_tray_presentation(&app, &settings, &status);
    Ok(())
}

#[tauri::command]
fn reveal_save_folder(state: State<'_, BackendState>) -> Result<(), String> {
    let request = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        reveal_save_folder_request(&backend.settings())
    };
    wakenote::host::reveal_path_command(&request.path, request.reveal)
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn process_next_transcription(
    app: AppHandle,
    state: State<'_, BackendState>,
) -> Result<QueueSnapshot, String> {
    let activity = RESTART_GATE.activity()?;
    let backend_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _activity = activity;
        let started = {
            let mut backend = backend_state.lock().map_err(|e| e.to_string())?;
            let Some(started) = backend.start_next_transcription_job() else {
                return Ok(backend.queue_snapshot());
            };
            started
        };
        let (tx, rx) = mpsc::channel();
        spawn_transcription_job(started, tx, app.clone(), backend_state.clone());
        let (audio_path, outcome) = rx.recv().map_err(|e| e.to_string())?;
        finish_worker_job(&app, &backend_state, audio_path, outcome)?;
        Ok(backend_state
            .lock()
            .map_err(|e| e.to_string())?
            .queue_snapshot())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn transcription_cost_snapshot(
    state: State<'_, TranscriptionCostState>,
) -> Result<TranscriptionCostSnapshot, String> {
    state
        .lock()
        .map(|ledger| ledger.snapshot(Local::now()))
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn transcription_cost_details(
    state: State<'_, TranscriptionCostState>,
) -> Result<TranscriptionCostDetails, String> {
    state
        .lock()
        .map(|ledger| ledger.details())
        .map_err(|error| error.to_string())
}

fn upsert_transcription_cost(app: &AppHandle, entry: TranscriptionCostEntry) {
    let Some(state) = app.try_state::<TranscriptionCostState>() else {
        return;
    };
    let snapshot = state.lock().ok().and_then(|mut ledger| {
        ledger
            .upsert(entry)
            .map_err(|error| {
                log_error!("[wakenote] WARN transcription cost ledger update failed: {error}");
            })
            .ok()?;
        Some(ledger.snapshot(Local::now()))
    });
    if let Some(snapshot) = snapshot {
        let _ = app.emit(EVENT_TRANSCRIPTION_COST_UPDATED, snapshot);
    }
}

fn record_job_transcription_cost(app: &AppHandle, outcome: &TranscriptionJobOutcome) {
    let Some(usage) = outcome.usage.as_ref() else {
        return;
    };
    let Some(provider) = usage.provider.as_ref() else {
        return;
    };
    let Some(model_id) = outcome.effective_model_id.as_ref() else {
        return;
    };
    upsert_transcription_cost(
        app,
        TranscriptionCostEntry {
            source_id: format!("transcription-job:{}", outcome.id),
            recorded_at: Utc::now(),
            provider: provider.clone(),
            model_id: model_id.clone(),
            audio_duration_ms: usage.audio_duration_ms,
            estimated_cost_usd: usage.provider_cost_usd,
            request_count: 1,
            unpriced_request_count: u64::from(usage.provider_cost_usd.is_none()),
        },
    );
}

fn record_meeting_transcription_cost(app: &AppHandle, save_root: &Path, id: &str) {
    let Ok(detail) = wakenote::meeting::meeting_detail(save_root, id) else {
        return;
    };
    let record = detail.record;
    if record.api_request_count == 0 {
        return;
    }
    // ponytail: a meeting has one total, so what an API fallback charged counts
    // under the chosen model. Split the record's counters if that matters.
    let provider = if record.model_id.starts_with("openai-") {
        "OpenAI"
    } else if record.model_id.starts_with("openrouter-") {
        "OpenRouter"
    } else if record.model_id.starts_with("soniox-") {
        "Soniox"
    } else if record.model_id == "custom-endpoint" {
        CUSTOM_ENDPOINT_PROVIDER
    } else {
        return;
    };
    upsert_transcription_cost(
        app,
        TranscriptionCostEntry {
            source_id: format!("meeting:{}", record.id),
            recorded_at: record.updated_at,
            provider: provider.to_string(),
            model_id: record.model_id,
            audio_duration_ms: record.api_audio_duration_ms,
            estimated_cost_usd: (record.api_cost_microusd > 0
                || record.api_unpriced_request_count == 0)
                .then_some(record.api_cost_microusd as f64 / 1_000_000.0),
            request_count: record.api_request_count,
            unpriced_request_count: record.api_unpriced_request_count,
        },
    );
}

// --- Manual Meeting Mode -------------------------------------------------

fn emit_manual_meeting_status(app: &AppHandle, status: &ManualMeetingRecordingStatus) {
    if let Err(error) = app.emit(EVENT_MANUAL_MEETING_RECORDING_STATE, status.clone()) {
        log_error!("[wakenote] WARN emit manual meeting state failed: {error}");
    }
}

fn finalize_manual_meeting_recording(
    app: &AppHandle,
    state: &ManualMeetingRecordingState,
    generation: u64,
    reason: ManualMeetingStopReason,
) -> Result<ManualMeetingRecordingStatus, String> {
    let _update_activity = RESTART_GATE.long_activity()?;
    let mut session = {
        let mut runtime = state.lock().map_err(|error| error.to_string())?;
        if runtime.session.as_ref().map(|session| session.generation) != Some(generation) {
            return Ok(runtime.status(Instant::now()));
        }
        runtime.session.take().expect("generation matched session")
    };
    session.microphone.stop();
    session.system.stop();
    let result = session
        .writer
        .take()
        .ok_or_else(|| "manual meeting writer is unavailable".to_string())?
        .finish();
    let status = {
        let mut runtime = state.lock().map_err(|error| error.to_string())?;
        runtime.last_meeting_id = Some(session.meeting_id);
        match result {
            Ok(record) => {
                runtime.last_meeting_id = Some(record.id);
                runtime.last_stop_reason = Some(reason);
                runtime.error = None;
            }
            Err(error) => {
                runtime.last_stop_reason = Some(ManualMeetingStopReason::Error);
                runtime.error = Some(error);
            }
        }
        runtime.status(Instant::now())
    };
    emit_manual_meeting_status(app, &status);
    Ok(status)
}

#[tauri::command]
fn manual_meeting_recording_status(
    app: AppHandle,
    state: State<'_, ManualMeetingRecordingState>,
) -> Result<ManualMeetingRecordingStatus, String> {
    let state = state.inner().clone();
    let overflow_generation = state.lock().ok().and_then(|runtime| {
        runtime.session.as_ref().and_then(|session| {
            session
                .writer
                .as_ref()
                .is_some_and(ManualMeetingWriter::overflowed)
                .then_some(session.generation)
        })
    });
    if let Some(generation) = overflow_generation {
        return finalize_manual_meeting_recording(
            &app,
            &state,
            generation,
            ManualMeetingStopReason::Error,
        );
    }
    state
        .lock()
        .map(|runtime| runtime.status(Instant::now()))
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn start_manual_meeting_recording(
    app: AppHandle,
    state: State<'_, ManualMeetingRecordingState>,
    backend_state: State<'_, BackendState>,
) -> Result<ManualMeetingRecordingStatus, String> {
    let _update_activity = RESTART_GATE.activity()?;
    let permission_snapshot = permissions::permission_snapshot();
    if permission_snapshot.microphone.status != permissions::PermissionGrantStatus::Granted {
        return Err("Microphone permission is required for Meeting Mode".to_string());
    }
    if permission_snapshot.screen_recording.status != permissions::PermissionGrantStatus::Granted {
        return Err("Screen & System Audio permission is required for Meeting Mode".to_string());
    }
    let settings = backend_state
        .lock()
        .map_err(|error| error.to_string())?
        .settings();
    let state = state.inner().clone();
    let generation = {
        let mut runtime = state.lock().map_err(|error| error.to_string())?;
        if runtime.session.is_some() {
            return Err("Meeting Mode is already recording".to_string());
        }
        runtime.generation = runtime.generation.saturating_add(1);
        runtime.error = None;
        runtime.last_stop_reason = None;
        runtime.generation
    };
    let configured = settings
        .capture_microphones
        .first()
        .cloned()
        .unwrap_or_else(|| wakenote::settings::CaptureMicrophoneEntry {
            id: settings.selected_microphone.clone(),
            label: settings.selected_microphone_label.clone(),
            core_audio_uid: None,
        });
    let resolved = CpalAudioInput::resolve_device_with_uid(
        &configured.id,
        Some(&configured.label),
        configured.core_audio_uid.as_deref(),
    )
    .map_err(|error| error.to_string())?;
    let microphone_rate = resolved.sample_rate;
    let started_at = Utc::now();
    let title = format!(
        "Meeting {}",
        started_at.with_timezone(&Local).format("%Y-%m-%d %H:%M")
    );
    let recorder = start_manual_recorded_meeting_capture(
        &expand_user_path(&settings.save_root),
        &title,
        "Microphone + System Audio",
        settings.effective_meeting_model(),
        settings.transcription_language,
        env!("CARGO_PKG_VERSION"),
        MANUAL_MEETING_SAMPLE_RATE,
        settings.audio_bitrate_kbps,
        started_at.with_timezone(&Local),
    )?;
    let meeting_id = recorder.id().to_string();
    let writer = ManualMeetingWriter::start(recorder, started_at);
    let microphone_sender = writer.sender(ManualMeetingSource::Microphone);
    let system_sender = writer.sender(ManualMeetingSource::System);
    let voice_leveling_policy = app
        .try_state::<VoiceLevelingPolicy>()
        .map(|state| state.inner().clone())
        .ok_or_else(|| "Voice-aware Auto Level policy is unavailable".to_string())?;
    let processor = VoiceAwareMicrophoneProcessor::new(microphone_rate, voice_leveling_policy);

    let emit_microphone_level = waveform_level_emitter(&app);
    let emit_system_level = waveform_level_emitter(&app);

    let mut microphone = LiveCaptureRuntime::new(CpalAudioInput);
    if let Err(error) = microphone.start_processed(
        AudioInputConfig {
            device_id: resolved.device_id,
            sample_rate: Some(microphone_rate),
            label_hint: Some(resolved.device_name),
            core_audio_uid: resolved.core_audio_uid,
        },
        processor,
        move |frame| {
            emit_microphone_level(&frame);
            microphone_sender.try_send(frame, microphone_rate)
        },
    ) {
        let _ = writer.abort();
        return Err(error.to_string());
    }
    let mut system = LiveCaptureRuntime::new(SystemAudioInput::new());
    if let Err(error) = system.start(
        AudioInputConfig {
            device_id: "system".to_string(),
            sample_rate: Some(MANUAL_MEETING_SAMPLE_RATE),
            label_hint: None,
            core_audio_uid: None,
        },
        move |frame| {
            emit_system_level(&frame);
            system_sender.try_send(frame, MANUAL_MEETING_SAMPLE_RATE)
        },
    ) {
        microphone.stop();
        let _ = writer.abort();
        return Err(error.to_string());
    }

    let (deadline, recording_ended) = mpsc::channel::<()>();
    let status = {
        let mut runtime = state.lock().map_err(|error| error.to_string())?;
        runtime.session = Some(ManualMeetingSession {
            generation,
            meeting_id,
            started_at,
            started_instant: Instant::now(),
            microphone,
            system,
            writer: Some(writer),
            _deadline: deadline,
        });
        runtime.status(Instant::now())
    };
    emit_manual_meeting_status(&app, &status);
    let deadline_app = app.clone();
    let deadline_state = state.clone();
    thread::spawn(move || {
        if recording_ended.recv_timeout(MAX_MANUAL_MEETING_DURATION)
            != Err(mpsc::RecvTimeoutError::Timeout)
        {
            return;
        }
        let _ = finalize_manual_meeting_recording(
            &deadline_app,
            &deadline_state,
            generation,
            ManualMeetingStopReason::MaximumDuration,
        );
    });
    Ok(status)
}

#[tauri::command]
fn stop_manual_meeting_recording(
    app: AppHandle,
    state: State<'_, ManualMeetingRecordingState>,
) -> Result<ManualMeetingRecordingStatus, String> {
    let state = state.inner().clone();
    let generation = state
        .lock()
        .map_err(|error| error.to_string())?
        .session
        .as_ref()
        .map(|session| session.generation);
    match generation {
        Some(generation) => finalize_manual_meeting_recording(
            &app,
            &state,
            generation,
            ManualMeetingStopReason::Manual,
        ),
        None => state
            .lock()
            .map(|runtime| runtime.status(Instant::now()))
            .map_err(|error| error.to_string()),
    }
}

// --- Long-form meeting transcription -------------------------------------

/// Build the sink that forwards meeting-pipeline events to the frontend.
fn meeting_event_emitter(app: AppHandle) -> wakenote::meeting::MeetingEventCallback {
    Arc::new(move |event: MeetingEvent| match event {
        MeetingEvent::Progress(payload) => {
            let _ = app.emit(EVENT_MEETING_PROGRESS, payload);
        }
        MeetingEvent::SegmentCommitted(payload) => {
            let _ = app.emit(EVENT_MEETING_SEGMENT, payload);
        }
        MeetingEvent::FellBack(payload) => emit_transcription_model_fallback(
            &app,
            &payload.requested_model_id,
            &payload.effective_model_id,
            payload.reason,
        ),
        MeetingEvent::Finished(payload) => {
            let _ = app.emit(EVENT_MEETING_FINISHED, payload);
        }
    })
}

fn meeting_save_root(state: &State<'_, BackendState>) -> Result<PathBuf, String> {
    let backend = state.lock().map_err(|error| error.to_string())?;
    Ok(expand_user_path(backend.settings().save_root))
}

fn schedule_and_spawn_meeting_job(
    app: AppHandle,
    meeting_state: MeetingState,
    job: MeetingJobSpec,
    queue_if_busy: bool,
) -> Result<MeetingJobScheduleOutcome, String> {
    let (outcome, cancel) = {
        let mut runtime = meeting_state.lock().map_err(|error| error.to_string())?;
        schedule_meeting_job(&mut runtime, job.clone(), queue_if_busy)?
    };
    let Some(cancel) = cancel else {
        return Ok(outcome);
    };

    let meeting_state_for_thread = meeting_state.clone();
    thread::spawn(move || {
        let mut current_job = job;
        let mut current_cancel = cancel;
        loop {
            let emit = meeting_event_emitter(app.clone());
            let credentials = app
                .try_state::<BackendState>()
                .and_then(|state| {
                    state.lock().ok().and_then(|backend| {
                        backend
                            .transcription_credentials()
                            .map_err(|error| {
                                log_error!("[wakenote] meeting credentials unavailable: {error}");
                            })
                            .ok()
                    })
                })
                .unwrap_or_default();
            let realtime_replay = meeting_realtime_replay(&app);
            if let Err(error) = wakenote::meeting::run_meeting_job(
                &current_job.save_root,
                &current_job.model_directory,
                &current_job.id,
                current_job.fallback_model_id.as_deref(),
                current_job.suppress_low_confidence,
                &current_job.dictionary,
                credentials,
                realtime_replay,
                current_cancel,
                emit,
            ) {
                log_error!("[wakenote] meeting job {} error: {error}", current_job.id);
            }
            record_meeting_transcription_cost(&app, &current_job.save_root, &current_job.id);

            let next = meeting_state_for_thread
                .lock()
                .ok()
                .and_then(|mut runtime| complete_meeting_job(&mut runtime, &current_job.id));
            let Some((next_job, next_cancel)) = next else {
                break;
            };
            debug_log::event(format!(
                "[meeting-capture] state=transcribing id={} resumed_from_queue=true",
                next_job.id
            ));
            current_job = next_job;
            current_cancel = next_cancel;
        }
    });
    Ok(outcome)
}

fn meeting_realtime_replay(app: &AppHandle) -> Option<MeetingRealtimeReplay> {
    let openai = app
        .try_state::<OpenAiRealtimeManager>()
        .map(|state| state.inner().clone());
    let soniox = app
        .try_state::<SonioxRealtimeManager>()
        .map(|state| state.inner().clone());
    if openai.is_none() && soniox.is_none() {
        return None;
    }
    let openai_for_submit = openai.clone();
    let soniox_for_submit = soniox.clone();
    let submit = Arc::new(move |request: MeetingRealtimeReplayRequest| {
        let source_key = request.source_key.clone();
        let chunk_id = request.chunk_id;
        let audio_path = request.audio_path.clone();
        let samples_request = RealtimeSamplesRequest {
            source_key: request.source_key,
            source_label: request.source_label,
            microphone_slot: None,
            chunk_id,
            model_id: request.model_id.clone(),
            language: request.language,
            language_hints: request.language_hints,
            dictionary: request.dictionary,
            sample_rate: request.sample_rate,
            samples: request.samples,
            credentials: request.credentials,
        };
        match request.model_id.as_str() {
            "openai-gpt-live-transcribe" => {
                let manager = openai_for_submit
                    .as_ref()
                    .ok_or_else(|| "OpenAI realtime manager is unavailable".to_string())?;
                manager.submit_recorded_samples(samples_request);
                manager.commit(source_key, chunk_id, audio_path);
            }
            "soniox-realtime-v5" => {
                let manager = soniox_for_submit
                    .as_ref()
                    .ok_or_else(|| "Soniox realtime manager is unavailable".to_string())?;
                manager.submit_recorded_samples(samples_request);
                manager.commit(source_key, chunk_id, audio_path);
            }
            _ => return Err("selected model is not a realtime Meeting model".to_string()),
        }
        Ok(())
    });
    let close = Arc::new(move |source_key: String| {
        if let Some(manager) = openai.as_ref() {
            manager.close_source(source_key.clone());
        }
        if let Some(manager) = soniox.as_ref() {
            manager.close_source(source_key);
        }
    });
    Some(MeetingRealtimeReplay::new(submit, close))
}

/// Schedule one saved meeting on the shared worker, optionally behind the
/// current job. A started job owns the worker thread that drains queued work.
fn schedule_saved_meeting_job(
    app: AppHandle,
    backend_state: BackendState,
    meeting_state: MeetingState,
    id: String,
    queue_if_busy: bool,
) -> Result<MeetingJobScheduleOutcome, String> {
    let _update_activity = RESTART_GATE.activity()?;
    let settings = {
        let backend = backend_state.lock().map_err(|error| error.to_string())?;
        backend.settings()
    };
    let job = meeting_job_spec_for_saved_record(id, &settings)?;
    schedule_and_spawn_meeting_job(app, meeting_state, job, queue_if_busy)
}

fn meeting_job_spec_for_saved_record(
    id: String,
    settings: &AppSettings,
) -> Result<MeetingJobSpec, String> {
    let save_root = expand_user_path(&settings.save_root);
    let detail = wakenote::meeting::meeting_detail(&save_root, &id)?;
    let model_directory = expand_user_path(&settings.model_directory);
    let fallback_model_id = validate_model_options(
        &model_registry_snapshot(&model_directory),
        &detail.record.model_id,
        &settings.transcription_options,
    )
    .fallback_model_id;
    Ok(MeetingJobSpec {
        id,
        save_root,
        model_directory,
        model_id: detail.record.model_id,
        fallback_model_id,
        suppress_low_confidence: settings.suppress_low_confidence_transcripts,
        dictionary: DictionaryContext::from_settings(settings),
    })
}

#[tauri::command(async)]
fn list_meetings(state: State<'_, BackendState>) -> Result<Vec<MeetingSummary>, String> {
    Ok(wakenote::meeting::list_meetings(&meeting_save_root(
        &state,
    )?))
}

/// Copying from another disk takes long, which must not stop the main thread or
/// be cut off by an update.
#[tauri::command(async)]
fn import_meeting_recording(
    state: State<'_, BackendState>,
    source_path: String,
) -> Result<MeetingSummary, String> {
    let _update_activity = RESTART_GATE.long_activity()?;
    let (save_root, model_id, language) = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        let settings = backend.settings();
        (
            expand_user_path(&settings.save_root),
            settings.effective_meeting_model().to_string(),
            settings.transcription_language,
        )
    };
    let record = wakenote::meeting::import_meeting(
        &save_root,
        Path::new(&source_path),
        &model_id,
        language,
        env!("CARGO_PKG_VERSION"),
        chrono::Local::now(),
    )?;
    Ok(record.summary())
}

#[tauri::command(async)]
fn meeting_detail(state: State<'_, BackendState>, id: String) -> Result<MeetingDetail, String> {
    wakenote::meeting::meeting_detail(&meeting_save_root(&state)?, &id)
}

/// A new search stops the one before it. ⌘K asks for the first few and the page
/// of meetings for all, so each stops only its own.
static MEETING_SEARCHES: [AtomicU64; 2] = [AtomicU64::new(0), AtomicU64::new(0)];

#[tauri::command]
async fn search_meetings(
    state: State<'_, BackendState>,
    query: String,
    limit: Option<usize>,
    hidden: bool,
) -> Result<wakenote::meeting::MeetingSearch, String> {
    let newest = &MEETING_SEARCHES[usize::from(limit.is_some())];
    let search = newest.fetch_add(1, Ordering::Relaxed) + 1;
    let (save_root, hidden_ids) = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        (
            expand_user_path(backend.settings().save_root),
            backend
                .load_list_visibility()
                .map_err(|error| error.to_string())?
                .meetings,
        )
    };
    tauri::async_runtime::spawn_blocking(move || {
        wakenote::meeting::search_meetings(
            &save_root,
            &query,
            limit,
            |id| hidden_ids.contains(id) == hidden,
            || newest.load(Ordering::Relaxed) != search,
        )
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
async fn rename_meeting(
    state: State<'_, BackendState>,
    id: String,
    title: String,
) -> Result<MeetingSummary, String> {
    let save_root = meeting_save_root(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        wakenote::meeting::rename_meeting(&save_root, &id, &title).map(|record| record.summary())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn name_meeting_speaker(
    state: State<'_, BackendState>,
    id: String,
    speaker_id: String,
    name: String,
) -> Result<(), String> {
    let save_root = meeting_save_root(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        wakenote::meeting::name_speaker(&save_root, &id, &speaker_id, &name)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(Debug, Default, PartialEq, Eq, Serialize)]
struct TrashMeetingsResult {
    removed_ids: Vec<String>,
    failures: Vec<TrashMeetingFailure>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
struct TrashMeetingFailure {
    id: String,
    error: String,
}

/// Moves each meeting on its own, so that one that has to stay keeps no other.
fn trash_meetings_with(
    meetings: &MeetingState,
    save_root: &Path,
    ids: Vec<String>,
    mut move_to_trash: impl FnMut(&Path) -> Result<PathBuf, String>,
) -> TrashMeetingsResult {
    let mut result = TrashMeetingsResult::default();
    for id in ids.into_iter().collect::<BTreeSet<_>>() {
        // Held during the move, so that no transcription of it can begin.
        let moved = meetings
            .lock()
            .map_err(|error| error.to_string())
            .and_then(|runtime| {
                if runtime.current.as_ref() == Some(&id) {
                    return Err(wakenote::meeting::MEETING_RUNS.to_string());
                }
                if runtime.queued.iter().any(|job| job.id == id) {
                    return Err(wakenote::meeting::MEETING_WAITS.to_string());
                }
                wakenote::meeting::trash_meeting(save_root, &id, &mut move_to_trash)
            });
        match moved {
            Ok(()) => result.removed_ids.push(id),
            Err(error) => result.failures.push(TrashMeetingFailure { id, error }),
        }
    }
    result
}

#[tauri::command]
async fn trash_meetings(
    state: State<'_, BackendState>,
    meeting_state: State<'_, MeetingState>,
    ids: Vec<String>,
) -> Result<TrashMeetingsResult, String> {
    let _update_activity = RESTART_GATE.activity()?;
    let save_root = meeting_save_root(&state)?;
    let meetings = meeting_state.inner().clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        trash_meetings_with(&meetings, &save_root, ids, wakenote::trash::move_to_trash)
    })
    .await
    .map_err(|error| error.to_string())?;

    let backend = state.lock().map_err(|error| error.to_string())?;
    let forgotten = backend.load_list_visibility().and_then(|listed| {
        let targets: Vec<_> = result
            .removed_ids
            .iter()
            .filter(|id| listed.meetings.contains(*id))
            .map(|id| ListVisibilityTarget {
                kind: ListVisibilityKind::Meeting,
                id: id.clone(),
            })
            .collect();
        if targets.is_empty() {
            return Ok(());
        }
        backend
            .set_list_visibility(SetListVisibilityRequest {
                targets,
                hidden: false,
            })
            .map(|_| ())
    });
    if let Err(error) = forgotten {
        log_error!("[wakenote] a deleted meeting stays in the hidden list: {error}");
    }
    Ok(result)
}

fn validate_meeting_transcription_request(
    model: &ModelDescriptor,
    model_directory: &Path,
    request: &StartMeetingTranscriptionRequest,
) -> Result<MeetingTranscriptionRequest, String> {
    if !model_supports_context(model, TranscriptionContext::Meeting, false)
        || !(model.capabilities.file_transcription || model.capabilities.realtime)
    {
        return Err("selected model does not support saved Meeting transcription".to_string());
    }
    let runnable = match model.status {
        ModelStatus::Installed | ModelStatus::Ready => true,
        ModelStatus::Unloaded if model.offline => ModelStore::new(model_directory)
            .verify_model(model)
            .is_ok_and(|status| matches!(status, ModelStatus::Installed | ModelStatus::Ready)),
        ModelStatus::Unloaded => true,
        ModelStatus::Missing
        | ModelStatus::Downloading
        | ModelStatus::Verifying
        | ModelStatus::Extracting
        | ModelStatus::Error => false,
    };
    if !runnable {
        return Err("selected Meeting model is not currently runnable".to_string());
    }
    if request.speaker_separation_enabled && !model.capabilities.diarization {
        return Err("selected model does not support speaker separation".to_string());
    }
    let streaming_enabled = match model.capabilities.streaming {
        StreamingCapability::Required => true,
        StreamingCapability::Optional => request.streaming_enabled,
        StreamingCapability::Unsupported => false,
    };
    Ok(MeetingTranscriptionRequest {
        model_id: model.id.clone(),
        language: request.language,
        language_hints: wakenote::settings::normalize_language_hints(
            &request
                .language_hints
                .clone()
                .unwrap_or_else(wakenote::settings::default_transcription_language_hints),
        ),
        streaming_enabled,
        speaker_separation_enabled: request.speaker_separation_enabled,
    })
}

#[tauri::command]
fn start_meeting_transcription(
    app: AppHandle,
    state: State<'_, BackendState>,
    meeting_state: State<'_, MeetingState>,
    id: String,
    mut request: StartMeetingTranscriptionRequest,
) -> Result<MeetingSummary, String> {
    let _update_activity = RESTART_GATE.activity()?;
    let (save_root, model_directory, model) = {
        let backend = state.lock().map_err(|error| error.to_string())?;
        let settings = backend.settings();
        if request.language_hints.is_none() {
            request.language_hints = Some(settings.transcription_language_hints.clone());
        }
        let model = backend
            .model_registry()
            .into_iter()
            .find(|model| model.id == request.model_id)
            .ok_or_else(|| "selected meeting transcription model was not found".to_string())?;
        (
            expand_user_path(&settings.save_root),
            expand_user_path(&settings.model_directory),
            model,
        )
    };
    let transcription_request =
        validate_meeting_transcription_request(&model, &model_directory, &request)?;
    let record = start_recorded_meeting_transcription(&save_root, &id, transcription_request)?;
    let outcome = schedule_saved_meeting_job(
        app,
        state.inner().clone(),
        meeting_state.inner().clone(),
        record.id.clone(),
        true,
    )?;
    if outcome == MeetingJobScheduleOutcome::AlreadyScheduled {
        return Err("meeting job is already scheduled".to_string());
    }
    Ok(record.summary())
}

/// Cancel a meeting that has not started. A pending record without a job is one
/// the app could not schedule again after a restart; it is canceled on disk so
/// that it does not count as running work forever.
fn cancel_waiting_meeting(
    runtime: &mut MeetingRuntime,
    save_root: &Path,
    id: &str,
) -> Result<Option<MeetingFinishedEvent>, String> {
    let queued = runtime.queued.iter().position(|job| job.id == id);
    let save_root = match queued {
        Some(index) => runtime.queued[index].save_root.clone(),
        None => {
            let status = wakenote::meeting::meeting_detail(save_root, id)?
                .record
                .status;
            if status != MeetingStatus::Pending {
                return Ok(None);
            }
            save_root.to_path_buf()
        }
    };
    let record = cancel_pending_meeting(&save_root, id)?;
    if let Some(index) = queued {
        runtime.queued.remove(index);
    }
    Ok(Some(MeetingFinishedEvent {
        id: record.id,
        status: record.status,
        error: None,
    }))
}

#[tauri::command]
fn cancel_meeting(
    app: AppHandle,
    state: State<'_, BackendState>,
    meeting_state: State<'_, MeetingState>,
    id: String,
) -> Result<(), String> {
    let save_root = meeting_save_root(&state)?;
    let canceled = {
        let mut runtime = meeting_state.lock().map_err(|error| error.to_string())?;
        if runtime.current.as_deref() == Some(id.as_str()) {
            if let Some(cancel) = runtime.cancel.as_ref() {
                cancel.store(true, Ordering::Release);
            }
            return Ok(());
        }
        cancel_waiting_meeting(&mut runtime, &save_root, &id)?
    };
    if let Some(canceled) = canceled {
        let _ = app.emit(EVENT_MEETING_FINISHED, canceled);
    }
    Ok(())
}

#[tauri::command]
fn resume_meeting(
    app: AppHandle,
    state: State<'_, BackendState>,
    meeting_state: State<'_, MeetingState>,
    id: String,
) -> Result<MeetingSummary, String> {
    let _update_activity = RESTART_GATE.activity()?;
    let save_root = meeting_save_root(&state)?;
    let outcome = schedule_saved_meeting_job(
        app,
        state.inner().clone(),
        meeting_state.inner().clone(),
        id.clone(),
        false,
    )?;
    if outcome != MeetingJobScheduleOutcome::Started {
        return Err("meeting job could not be started".to_string());
    }
    let detail = wakenote::meeting::meeting_detail(&save_root, &id)?;
    Ok(detail.record.summary())
}

#[tauri::command]
fn start_live_capture(
    app: AppHandle,
    backend_state: State<'_, BackendState>,
    live_state: State<'_, LiveCaptureState>,
    transcription_state: State<'_, AutoTranscriptionState>,
) -> Result<AppStatus, String> {
    let status = start_live_capture_runtime(
        &app,
        backend_state.inner(),
        live_state.inner(),
        transcription_state.inner().clone(),
    )
    .map_err(|error| error.to_string())?;
    if status.live_input_active {
        promote_source_meeting_microphone_lease(&app);
    }
    Ok(status)
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum LiveCaptureStartError {
    MicrophonePermission(PermissionGrantStatus),
    Runtime(String),
}

impl std::fmt::Display for LiveCaptureStartError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::MicrophonePermission(status) => write!(
                formatter,
                "Microphone permission is required to start Live Input (status: {status:?}). Open WakeNote Settings > Audio to continue."
            ),
            Self::Runtime(error) => formatter.write_str(error),
        }
    }
}

impl From<String> for LiveCaptureStartError {
    fn from(error: String) -> Self {
        Self::Runtime(error)
    }
}

fn live_capture_permission_result(
    status: PermissionGrantStatus,
) -> Result<(), LiveCaptureStartError> {
    if status == PermissionGrantStatus::Granted {
        Ok(())
    } else {
        Err(LiveCaptureStartError::MicrophonePermission(status))
    }
}

fn launch_auto_start_should_retry(error: &LiveCaptureStartError) -> bool {
    !matches!(error, LiveCaptureStartError::MicrophonePermission(_))
}

fn start_live_capture_runtime(
    app: &AppHandle,
    backend_state: &BackendState,
    live_state: &LiveCaptureState,
    transcription_state: AutoTranscriptionState,
) -> Result<AppStatus, LiveCaptureStartError> {
    let _update_activity = RESTART_GATE
        .capture_activity()
        .map_err(LiveCaptureStartError::Runtime)?;
    let settings = {
        let backend = backend_state
            .lock()
            .map_err(|error| LiveCaptureStartError::Runtime(error.to_string()))?;
        let settings = backend.settings();
        if settings.pause_all || !settings.recording_enabled {
            return Ok(backend.app_status());
        }
        settings
    };
    live_capture_permission_result(permissions::permission_snapshot().microphone.status)?;

    let desired_slots = settings
        .capture_microphones
        .iter()
        .enumerate()
        .filter_map(|(index, entry)| MicrophoneSlot::from_index(index).map(|slot| (slot, entry)))
        .collect::<Vec<_>>();
    let active_slots = live_state
        .lock()
        .map_err(|error| LiveCaptureStartError::Runtime(error.to_string()))?
        .active_slots();
    for slot in active_slots {
        let keep = desired_slots.iter().any(|(desired_slot, entry)| {
            *desired_slot == slot
                && backend_state
                    .lock()
                    .map(|backend| backend.capture_slot_matches(slot, &entry.id, &entry.label))
                    .unwrap_or(false)
        });
        if !keep {
            stop_live_capture_slot_runtime(backend_state, live_state, slot)?;
        }
    }

    for (slot, entry) in desired_slots {
        let healthy = live_state
            .lock()
            .map_err(|error| LiveCaptureStartError::Runtime(error.to_string()))?
            .diagnostic(slot)
            .is_some_and(|diagnostic| diagnostic.running && diagnostic.runtime_error.is_none());
        if healthy {
            continue;
        }
        if live_state
            .lock()
            .map_err(|error| LiveCaptureStartError::Runtime(error.to_string()))?
            .is_running(slot)
        {
            stop_live_capture_slot_runtime(backend_state, live_state, slot)?;
        }
        if let Err(error) = start_live_capture_slot_runtime(
            app,
            backend_state,
            live_state,
            transcription_state.clone(),
            slot,
            entry.clone(),
        ) {
            let mut backend = backend_state
                .lock()
                .map_err(|error| LiveCaptureStartError::Runtime(error.to_string()))?;
            backend.capture_slot_start_failed(
                slot,
                format!("{} microphone unavailable: {error}", slot.as_str()),
            );
        }
    }
    apply_input_monitor_settings(app, backend_state)?;

    // Warm the live-transcription model now that capture is live. whisper
    // (esp. medium, 1.5 GB) takes 5-15 s to load; preloading here means the
    // first utterance produces captions immediately instead of being dropped
    // while the model loads. Best-effort — a failure just falls back to the
    // original lazy load on the first partial request.
    let preview_model = backend_state.lock().ok().and_then(|backend| {
        let mut settings = backend.settings();
        settings.selected_model = settings.effective_auto_type_model().to_string();
        let models = backend.model_registry();
        live_preview_model_id(&settings, &models, &settings.model_directory)
            .filter(|model_id| model_supports_live_partials(&settings.model_directory, model_id))
    });
    if let (Some(transcriber_state), Some(model_id)) =
        (app.try_state::<LiveTranscriberState>(), preview_model)
        && let Ok(slot) = transcriber_state.lock()
        && let Some(service) = slot.as_ref()
    {
        service.preload(model_id);
    }

    let (dropped_frames, runtime_error) = live_state
        .lock()
        .map(|live_capture| {
            (
                live_capture.total_dropped_frame_count(),
                live_capture.first_runtime_error(),
            )
        })
        .unwrap_or((0, None));
    let backend = backend_state
        .lock()
        .map_err(|error| LiveCaptureStartError::Runtime(error.to_string()))?;
    let runtime_error = (!backend.app_status().live_input_active)
        .then_some(runtime_error)
        .flatten();
    Ok(with_live_runtime_warning(
        backend.app_status(),
        dropped_frames,
        runtime_error,
    ))
}

fn start_live_capture_slot_runtime(
    app: &AppHandle,
    backend_state: &BackendState,
    live_state: &LiveCaptureState,
    transcription_state: AutoTranscriptionState,
    slot: MicrophoneSlot,
    requested_device: CaptureMicrophoneEntry,
) -> Result<(), String> {
    let _update_activity = RESTART_GATE.capture_activity()?;
    let CaptureMicrophoneEntry {
        id: requested_device_id,
        label: requested_label,
        core_audio_uid: requested_core_audio_uid,
    } = requested_device;
    let requested_label_hint = Some(requested_label.clone()).filter(|label| !label.is_empty());
    let resolved = resolve_capture_device_with_timeout(
        requested_device_id.clone(),
        requested_label_hint.clone(),
        requested_core_audio_uid.clone(),
    )
    .map_err(|error| error.to_string())?;
    if requested_device_id != "default" && resolved.used_fallback_device {
        return Err(format!(
            "{} is disconnected; waiting for the same device",
            requested_label
        ));
    }

    let capture_config = AudioInputConfig {
        device_id: resolved.device_id.clone(),
        sample_rate: Some(resolved.sample_rate),
        label_hint: requested_label_hint.clone(),
        core_audio_uid: resolved.core_audio_uid.clone(),
    };
    let shared_sample_rate = live_state
        .lock()
        .map_err(|error| error.to_string())?
        .open_device_sample_rate(&capture_config)
        .filter(|sample_rate| *sample_rate > 0);
    let sample_rate = shared_sample_rate.unwrap_or(resolved.sample_rate);
    let shares_open_device = shared_sample_rate.is_some();
    let capture_config = AudioInputConfig {
        sample_rate: Some(sample_rate),
        ..capture_config
    };

    let (handler, events) = {
        let mut backend = backend_state.lock().map_err(|error| error.to_string())?;
        backend.reconcile_capture_microphone_device_id(
            slot,
            &requested_device_id,
            &resolved.device_id,
            &resolved.device_name,
        );
        backend.start_capture_session_for_slot(
            slot,
            sample_rate,
            chrono::Utc::now(),
            resolved.device_id.clone(),
            resolved.device_name,
            false,
        )?;
        backend.clear_microphone_slot_warning(slot);
        live_events_for_dispatch(&mut backend)
    };
    dispatch_live_events(handler, events);

    let callback_backend = Arc::clone(backend_state);
    let callback_transcription = transcription_state.clone();
    let callback_app = app.clone();
    let callback_input_monitor = (slot == MicrophoneSlot::Primary)
        .then(|| {
            app.try_state::<InputMonitorState>()
                .map(|state| state.inner().clone())
        })
        .flatten();
    let callback_overlay_level_throttle = Arc::new(Mutex::new(
        Instant::now()
            .checked_sub(Duration::from_millis(100))
            .unwrap_or_else(Instant::now),
    ));
    let voice_leveling_policy = app
        .try_state::<VoiceLevelingPolicy>()
        .map(|state| state.inner().clone())
        .ok_or_else(|| "Voice-aware Auto Level policy is unavailable".to_string())?;
    let warning_backend = Arc::clone(backend_state);
    let frame_callback = move |frame: AudioFrame| {
        if let Some(input_monitor) = callback_input_monitor.as_ref()
            && let Ok(monitor) = input_monitor.try_lock()
        {
            monitor.feed(&frame.samples);
        }
        let waveform_levels = overlay::waveform_levels_from_samples(
            &frame.samples,
            overlay::OVERLAY_WAVEFORM_BAR_COUNT,
        );
        let (should_kick, handler, events, emit_waveform, tray_status) =
            if let Ok(mut backend) = callback_backend.lock() {
                let status = backend.process_audio_frame_for_slot(slot, frame);
                // Queue work can hold the tray at another state during a call.
                let emit_waveform = slot == MicrophoneSlot::Primary
                    && (backend.is_system_capturing()
                        || status
                            .as_ref()
                            .is_ok_and(|status| status.tray_state == TrayState::Recording));
                let should_kick = status
                    .map(|_| backend.should_process_transcriptions())
                    .unwrap_or(false);
                let tray_status = Some((backend.settings(), backend.app_status()));
                let (handler, events) = live_events_for_dispatch(&mut backend);
                (should_kick, handler, events, emit_waveform, tray_status)
            } else {
                (false, None, Vec::new(), false, None)
            };
        dispatch_live_events(handler, events);
        if let Some((settings, status)) = tray_status {
            update_tray_presentation(&callback_app, &settings, &status);
        }
        if emit_waveform && overlay_level_emit_due(&callback_overlay_level_throttle) {
            overlay::emit_waveform_levels(&callback_app, waveform_levels);
        }
        if should_kick {
            kick_transcription_worker(
                callback_app.clone(),
                callback_backend.clone(),
                callback_transcription.clone(),
            );
        }
    };
    let start_result = if shares_open_device {
        live_state
            .lock()
            .map_err(|error| error.to_string())?
            .attach_slot(slot, &capture_config, frame_callback)
    } else {
        let processor = VoiceAwareMicrophoneProcessor::new(sample_rate, voice_leveling_policy);
        live_state
            .lock()
            .map_err(|error| error.to_string())?
            .start_slot_processed_with_warnings(
                slot,
                capture_config,
                processor,
                frame_callback,
                move |warning| {
                    if let Ok(mut backend) = warning_backend.lock() {
                        backend.set_microphone_slot_warning(slot, warning);
                    }
                },
            )
    };
    if let Err(error) = start_result {
        let mut backend = backend_state.lock().map_err(|lock| lock.to_string())?;
        backend.stop_capture_slot(slot)?;
        return Err(format!("capture failed: {error}"));
    }
    Ok(())
}

fn stop_live_capture_slot_runtime(
    backend_state: &BackendState,
    live_state: &LiveCaptureState,
    slot: MicrophoneSlot,
) -> Result<(), String> {
    let _update_activity = RESTART_GATE.activity()?;
    live_state
        .lock()
        .map_err(|error| error.to_string())?
        .stop_slot(slot);
    let (handler, events) = {
        let mut backend = backend_state.lock().map_err(|error| error.to_string())?;
        backend.stop_capture_slot(slot)?;
        live_events_for_dispatch(&mut backend)
    };
    dispatch_live_events(handler, events);
    Ok(())
}

#[tauri::command]
fn stop_live_capture(
    app: AppHandle,
    backend_state: State<'_, BackendState>,
    live_state: State<'_, LiveCaptureState>,
    transcription_state: State<'_, AutoTranscriptionState>,
) -> Result<AppStatus, String> {
    let status = stop_live_capture_runtime(&app, backend_state.inner(), live_state.inner())?;
    note_source_meeting_microphone_stopped(&app, backend_state.inner());
    kick_transcription_worker_if_needed(
        app,
        backend_state.inner().clone(),
        transcription_state.inner().clone(),
    );
    Ok(status)
}

fn stop_live_capture_runtime(
    app: &AppHandle,
    backend_state: &BackendState,
    live_state: &LiveCaptureState,
) -> Result<AppStatus, String> {
    let _update_activity = RESTART_GATE.activity()?;
    live_state
        .lock()
        .map_err(|error| error.to_string())?
        .stop_all();
    let (status, handler, events) = {
        let mut backend = backend_state.lock().map_err(|error| error.to_string())?;
        let status = backend.stop_capture_session()?;
        let (handler, events) = live_events_for_dispatch(&mut backend);
        (status, handler, events)
    };
    apply_input_monitor_settings(app, backend_state)?;
    dispatch_live_events(handler, events);
    let queue_idle = backend_state
        .lock()
        .map(|backend| {
            let snapshot = backend.queue_snapshot();
            snapshot.running_count == 0 && snapshot.pending_count == 0
        })
        .unwrap_or(true);
    if queue_idle
        && dictation_bubble().is_none()
        && let Err(error) = overlay::hide_overlay_on_main_thread(app, "hide")
    {
        log_error!("[overlay] hide failed: {error}");
    }
    refresh_tray_from_backend(app);
    Ok(status)
}

fn source_uses_automatic_meeting_capture(source_id: &str) -> bool {
    matches!(source_id, "meet" | "zoom")
}

fn source_meeting_microphone_should_stop(lease: &SourceMeetingMicrophoneLease) -> bool {
    lease.auto_started && !lease.user_owned
}

fn primary_live_capture_is_healthy(live_state: &LiveCaptureState) -> bool {
    live_state
        .lock()
        .ok()
        .and_then(|runtime| runtime.diagnostic(MicrophoneSlot::Primary))
        .is_some_and(|diagnostic| diagnostic.running && diagnostic.runtime_error.is_none())
}

fn ensure_source_meeting_microphone(
    app: &AppHandle,
    source_id: &str,
    backend_state: &BackendState,
    transcription_state: AutoTranscriptionState,
) {
    if !source_uses_automatic_meeting_capture(source_id) {
        return;
    }
    let Some(live_state) = app.try_state::<LiveCaptureState>() else {
        return;
    };
    let generation = backend_state
        .lock()
        .ok()
        .and_then(|backend| backend.active_system_meeting_generation())
        .unwrap_or_default();
    if generation == 0 {
        return;
    }

    let mut was_running = primary_live_capture_is_healthy(live_state.inner());
    if !was_running
        && (RESTART_GATE.is_capture_suspended() || RESTART_GATE.is_capture_restore_pending())
    {
        was_running = wait_for_capture_after_update_pause(live_state.inner());
    }
    let mut auto_started = false;
    if !was_running {
        match start_live_capture_runtime(
            app,
            backend_state,
            live_state.inner(),
            transcription_state,
        ) {
            Ok(_) => {
                auto_started = primary_live_capture_is_healthy(live_state.inner());
            }
            Err(error) => {
                debug_log::error(format!(
                    "[meeting-capture] microphone_unavailable source_id={source_id} error={error}"
                ));
            }
        }
    }
    let microphone_available = primary_live_capture_is_healthy(live_state.inner());
    if !microphone_available && let Ok(mut backend) = backend_state.lock() {
        backend.set_system_meeting_capture_warning(
            "Microphone audio was unavailable; this Meeting contains system audio only",
        );
    }
    if let Some(lease_state) = app.try_state::<SourceMeetingMicrophoneLeaseState>()
        && let Ok(mut lease) = lease_state.lock()
    {
        *lease = Some(SourceMeetingMicrophoneLease {
            source_id: source_id.to_string(),
            generation,
            auto_started,
            user_owned: was_running,
        });
    }
}

/// A meeting that started just before an update paused Capture input makes
/// the update abandon the install and restore capture. Wait for that restore
/// instead of racing it or recording the meeting as system audio only.
fn wait_for_capture_after_update_pause(live_state: &LiveCaptureState) -> bool {
    let deadline = Instant::now() + UPDATE_PAUSE_MEETING_MIC_WAIT;
    while (RESTART_GATE.is_capture_suspended() || RESTART_GATE.is_capture_restore_pending())
        && Instant::now() < deadline
    {
        thread::sleep(Duration::from_millis(50));
    }
    primary_live_capture_is_healthy(live_state)
}

fn promote_source_meeting_microphone_lease(app: &AppHandle) {
    if let Some(lease_state) = app.try_state::<SourceMeetingMicrophoneLeaseState>()
        && let Ok(mut lease) = lease_state.lock()
        && let Some(lease) = lease.as_mut()
    {
        lease.auto_started = false;
        lease.user_owned = true;
    }
}

fn note_source_meeting_microphone_stopped(app: &AppHandle, backend_state: &BackendState) {
    let mut meeting_active = false;
    if let Some(lease_state) = app.try_state::<SourceMeetingMicrophoneLeaseState>()
        && let Ok(mut lease) = lease_state.lock()
        && let Some(lease) = lease.as_mut()
    {
        lease.auto_started = false;
        lease.user_owned = false;
        meeting_active = true;
    }
    if meeting_active && let Ok(mut backend) = backend_state.lock() {
        backend.set_system_meeting_capture_warning(
            "Microphone audio stopped during this Meeting; later audio may contain system sound only",
        );
    }
}

fn release_source_meeting_microphone(app: &AppHandle, backend_state: &BackendState) {
    let lease = app
        .try_state::<SourceMeetingMicrophoneLeaseState>()
        .and_then(|state| state.lock().ok().and_then(|mut lease| lease.take()));
    let Some(lease) = lease else {
        return;
    };
    if !source_meeting_microphone_should_stop(&lease) {
        return;
    }
    if let Some(live_state) = app.try_state::<LiveCaptureState>()
        && let Err(error) = stop_live_capture_runtime(app, backend_state, live_state.inner())
    {
        log_error!("[meeting-capture] could not release automatic microphone: {error}");
    }
}

#[tauri::command]
fn list_recognized_sources(backend_state: State<'_, BackendState>) -> Vec<RecognizedSourceInfo> {
    let settings = backend_state
        .lock()
        .map(|backend| backend.settings())
        .unwrap_or_default();
    recognized_source_infos(&settings)
}

fn source_capture_stream_is_healthy(system_capture_state: &SystemCaptureState) -> bool {
    system_capture_state
        .lock()
        .map(|slot| {
            slot.as_ref()
                .map(|stream| stream.runtime_error().is_none())
                .unwrap_or(false)
        })
        .unwrap_or(false)
}

/// Remove a ScreenCaptureKit handle that reported an asynchronous terminal
/// error so the watcher can finalize the session and retry it.
fn take_source_capture_runtime_error(system_capture_state: &SystemCaptureState) -> Option<String> {
    let mut slot = system_capture_state.lock().ok()?;
    let error = slot.as_ref()?.runtime_error()?;
    slot.take();
    Some(error)
}

#[tauri::command]
fn source_capture_status(
    system_capture_state: State<'_, SystemCaptureState>,
    detected_source_state: State<'_, DetectedSourceState>,
) -> SourceCaptureStatus {
    let detected = detected_source_state
        .lock()
        .ok()
        .and_then(|slot| slot.as_ref().map(SourcePayload::from));
    let capturing = source_capture_stream_is_healthy(system_capture_state.inner());
    SourceCaptureStatus {
        detected,
        capturing,
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn start_source_capture(
    source_id: String,
    app: AppHandle,
    backend_state: State<'_, BackendState>,
    system_capture_state: State<'_, SystemCaptureState>,
    source_capture_lifecycle_state: State<'_, SourceCaptureLifecycleState>,
    detected_source_state: State<'_, DetectedSourceState>,
    source_capture_pause_state: State<'_, SourceCapturePauseState>,
    transcription_state: State<'_, AutoTranscriptionState>,
) -> Result<AppStatus, String> {
    if let Ok(mut paused) = source_capture_pause_state.lock() {
        paused.remove(&source_id);
    }
    start_source_capture_runtime(
        &app,
        &source_id,
        backend_state.inner(),
        system_capture_state.inner(),
        source_capture_lifecycle_state.inner(),
        detected_source_state.inner(),
        transcription_state.inner().clone(),
    )
}

/// Start system-audio capture for a detected source. The source must currently
/// be detected (its pid is the ScreenCaptureKit target) and its id must match.
#[allow(clippy::too_many_arguments)]
fn attempt_source_capture_start(
    source: &DetectedSource,
    backend_state: &BackendState,
    system_capture_state: &SystemCaptureState,
    source_capture_lifecycle_state: &SourceCaptureLifecycleState,
    on_frame: Arc<dyn Fn(AudioFrame) + Send + Sync>,
    frame_generation: &AtomicU64,
    starter: &mut impl SourceCaptureStreamStarter,
    now: Instant,
    screen_recording_status: permissions::PermissionGrantStatus,
) -> Result<SourceCaptureAttemptResult, String> {
    let _update_activity = RESTART_GATE.activity()?;
    let stream_running = source_capture_stream_is_healthy(system_capture_state);
    if stream_running {
        if let Ok(mut lifecycle) = source_capture_lifecycle_state.lock() {
            source_capture_mark_running(&mut lifecycle, &source.source_id);
        }
        let backend = backend_state.lock().map_err(|e| e.to_string())?;
        return Ok(SourceCaptureAttemptResult {
            status: backend.app_status(),
            outcome: SourceCaptureAttemptOutcome::AlreadyCapturing,
        });
    }

    let start_attempt = {
        let mut lifecycle = source_capture_lifecycle_state
            .lock()
            .map_err(|e| e.to_string())?;
        match source_capture_start_decision(&lifecycle, &source.source_id, now) {
            SourceCaptureStartDecision::Start { attempt } => {
                source_capture_mark_starting(&mut lifecycle, &source.source_id, attempt);
                attempt
            }
            SourceCaptureStartDecision::AlreadyStarting
            | SourceCaptureStartDecision::AlreadyRunning
            | SourceCaptureStartDecision::Stopping => {
                let backend = backend_state.lock().map_err(|e| e.to_string())?;
                return Ok(SourceCaptureAttemptResult {
                    status: backend.app_status(),
                    outcome: SourceCaptureAttemptOutcome::Deferred,
                });
            }
            SourceCaptureStartDecision::BackingOff { retry_after } => {
                if let Ok(backend) = backend_state.lock() {
                    debug_log::event(format!(
                        "[source-capture] backoff source_id={} retry_after_ms={}",
                        source.source_id,
                        retry_after.as_millis()
                    ));
                    return Ok(SourceCaptureAttemptResult {
                        status: backend.app_status(),
                        outcome: SourceCaptureAttemptOutcome::Deferred,
                    });
                }
                return Err("source capture state is unavailable".to_string());
            }
        }
    };

    let sample_rate = system_audio_sample_rate();
    let source_label = recording_source_label(source);
    {
        let mut backend = backend_state.lock().map_err(|e| e.to_string())?;
        debug_log::event(format!(
            "[source-capture] start source_id={} label={} recording_label={} app={} pid={} sample_rate={} attempt={}",
            source.source_id,
            source.label,
            source_label,
            source.app_name,
            source.pid,
            sample_rate,
            start_attempt
        ));
        if let Err(error) = backend.start_system_capture_session(
            sample_rate,
            chrono::Utc::now(),
            source.app_name.clone(),
            source.source_id.clone(),
            source_label,
        ) {
            if let Ok(mut lifecycle) = source_capture_lifecycle_state.lock() {
                source_capture_mark_failed(&mut lifecycle, &source.source_id, now);
            }
            let diagnostic = source_capture_failure_diagnostic(
                &source.source_id,
                start_attempt,
                screen_recording_status,
                &error,
            );
            debug_log::error(format!(
                "{} label={} app={} pid={}",
                diagnostic, source.label, source.app_name, source.pid
            ));
            return Err(error);
        }
        frame_generation.store(
            backend
                .active_system_meeting_generation()
                .unwrap_or_default(),
            Ordering::Release,
        );
    }

    let capture_scope = source_capture_scope(source);
    debug_log::event(format!(
        "[source-capture] input_scope source_id={} scope={} app={} pid={}",
        source.source_id, capture_scope, source.app_name, source.pid
    ));

    let stream = match starter.start_source_capture_stream(source, sample_rate, on_frame) {
        Ok(stream) => stream,
        Err(error) => {
            let message = format!("system-audio capture failed: {error}");
            let diagnostic = source_capture_failure_diagnostic(
                &source.source_id,
                start_attempt,
                screen_recording_status,
                &message,
            );
            // Roll back the capture session we opened above.
            if let Ok(mut backend) = backend_state.lock() {
                debug_log::error(format!(
                    "{} label={} app={} pid={}",
                    diagnostic, source.label, source.app_name, source.pid
                ));
                let _ = backend.stop_system_capture_session();
            }
            if let Ok(mut lifecycle) = source_capture_lifecycle_state.lock() {
                source_capture_mark_failed(&mut lifecycle, &source.source_id, now);
            }
            return Err(message);
        }
    };

    *system_capture_state.lock().map_err(|e| e.to_string())? = Some(stream);
    if let Ok(mut lifecycle) = source_capture_lifecycle_state.lock() {
        source_capture_mark_running(&mut lifecycle, &source.source_id);
    }

    let backend = backend_state.lock().map_err(|e| e.to_string())?;
    Ok(SourceCaptureAttemptResult {
        status: backend.app_status(),
        outcome: SourceCaptureAttemptOutcome::Started,
    })
}

fn start_source_capture_runtime(
    app: &AppHandle,
    source_id: &str,
    backend_state: &BackendState,
    system_capture_state: &SystemCaptureState,
    source_capture_lifecycle_state: &SourceCaptureLifecycleState,
    detected_source_state: &DetectedSourceState,
    transcription_state: AutoTranscriptionState,
) -> Result<AppStatus, String> {
    let _update_activity = RESTART_GATE.source_capture_activity()?;
    if !system_capture_allowed(&backend_state.lock().map_err(|e| e.to_string())?.settings()) {
        return Err("Recording is paused or turned off in Settings.".to_string());
    }
    let source = {
        let slot = detected_source_state.lock().map_err(|e| e.to_string())?;
        match slot.as_ref() {
            Some(source) if source.source_id == source_id => source.clone(),
            _ => {
                let error = "The app to record is no longer open.".to_string();
                emit_source_capture_error(app, source_id, &error);
                return Err(error);
            }
        }
    };

    let callback_backend = Arc::clone(backend_state);
    let callback_app = app.clone();
    let callback_transcription = transcription_state.clone();
    let frame_generation = Arc::new(AtomicU64::new(0));
    let callback_generation = frame_generation.clone();
    let emit_level = waveform_level_emitter(app);
    let on_frame = move |frame: AudioFrame| {
        emit_level(&frame);
        let (should_kick, handler, events, tray_status) =
            if let Ok(mut backend) = callback_backend.lock() {
                let generation = callback_generation.load(Ordering::Acquire);
                let status = backend.process_system_audio_frame_for_generation(
                    (generation != 0).then_some(generation),
                    frame,
                );
                let should_kick = status
                    .map(|_| backend.should_process_transcriptions())
                    .unwrap_or(false);
                let tray_status = Some((backend.settings(), backend.app_status()));
                let (handler, events) = live_events_for_dispatch(&mut backend);
                (should_kick, handler, events, tray_status)
            } else {
                (false, None, Vec::new(), None)
            };
        dispatch_live_events(handler, events);
        if let Some((settings, status)) = tray_status {
            update_tray_presentation(&callback_app, &settings, &status);
        }
        if should_kick {
            kick_transcription_worker(
                callback_app.clone(),
                callback_backend.clone(),
                callback_transcription.clone(),
            );
        }
    };

    let mut starter = SystemAudioStreamStarter;
    let screen_recording_status = permissions::permission_snapshot().screen_recording.status;
    let result = match attempt_source_capture_start(
        &source,
        backend_state,
        system_capture_state,
        source_capture_lifecycle_state,
        Arc::new(on_frame),
        frame_generation.as_ref(),
        &mut starter,
        Instant::now(),
        screen_recording_status,
    ) {
        Ok(result) => result,
        Err(error) => {
            emit_source_capture_error(app, source_id, &error);
            return Err(error);
        }
    };

    if result.outcome == SourceCaptureAttemptOutcome::Started {
        ensure_source_meeting_microphone(
            app,
            &source.source_id,
            backend_state,
            transcription_state,
        );
        // The stream and the microphone take a moment to open, and a pause or a
        // stop in that time had nothing to end or has already ended it.
        let settings = backend_state.lock().map_err(|e| e.to_string())?.settings();
        if !system_capture_allowed(&settings) {
            return stop_source_capture_runtime(
                app,
                backend_state,
                system_capture_state,
                source_capture_lifecycle_state,
                detected_source_state,
                app.state::<MeetingState>().inner(),
            );
        }
        if !source_capture_stream_is_healthy(system_capture_state) {
            return Ok(result.status);
        }
        let _ = app.emit(
            EVENT_SOURCE_CAPTURE_STARTED,
            SourceCapturePayload {
                source_id: source.source_id.clone(),
                label: source.label.clone(),
            },
        );

        update_tray_presentation(app, &settings, &result.status);
    }
    Ok(result.status)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn stop_source_capture(
    app: AppHandle,
    backend_state: State<'_, BackendState>,
    system_capture_state: State<'_, SystemCaptureState>,
    source_capture_lifecycle_state: State<'_, SourceCaptureLifecycleState>,
    detected_source_state: State<'_, DetectedSourceState>,
    meeting_state: State<'_, MeetingState>,
    source_capture_pause_state: State<'_, SourceCapturePauseState>,
    transcription_state: State<'_, AutoTranscriptionState>,
) -> Result<AppStatus, String> {
    if let Some(source_id) = detected_source_state
        .lock()
        .ok()
        .and_then(|slot| slot.as_ref().map(|source| source.source_id.clone()))
        && let Ok(mut paused) = source_capture_pause_state.lock()
    {
        paused.insert(source_id);
    }
    let status = stop_source_capture_runtime(
        &app,
        backend_state.inner(),
        system_capture_state.inner(),
        source_capture_lifecycle_state.inner(),
        detected_source_state.inner(),
        meeting_state.inner(),
    )?;
    kick_transcription_worker_if_needed(
        app,
        backend_state.inner().clone(),
        transcription_state.inner().clone(),
    );
    Ok(status)
}

fn stop_source_capture_runtime(
    app: &AppHandle,
    backend_state: &BackendState,
    system_capture_state: &SystemCaptureState,
    source_capture_lifecycle_state: &SourceCaptureLifecycleState,
    detected_source_state: &DetectedSourceState,
    _meeting_state: &MeetingState,
) -> Result<AppStatus, String> {
    let _update_activity = RESTART_GATE.activity()?;
    let stopped_source_id = detected_source_state
        .lock()
        .ok()
        .and_then(|slot| slot.as_ref().map(|source| source.source_id.clone()));
    if let Some(source_id) = stopped_source_id.as_deref()
        && let Ok(mut lifecycle) = source_capture_lifecycle_state.lock()
    {
        source_capture_mark_stopping(&mut lifecycle, source_id);
    }
    // Dropping the handle stops the ScreenCaptureKit stream.
    *system_capture_state.lock().map_err(|e| e.to_string())? = None;
    let (settings, status, finished_meetings, handler, events) = {
        let mut backend = backend_state.lock().map_err(|e| e.to_string())?;
        debug_log::event("[source-capture] stop");
        let status = backend.stop_system_capture_session()?;
        let finished_meetings = backend.take_finished_system_meetings();
        let (handler, events) = live_events_for_dispatch(&mut backend);
        (
            backend.settings(),
            status,
            finished_meetings,
            handler,
            events,
        )
    };
    dispatch_live_events(handler, events);
    let emit_meeting = meeting_event_emitter(app.clone());
    for payload in finished_meetings {
        emit_meeting(MeetingEvent::Finished(payload));
    }
    release_source_meeting_microphone(app, backend_state);
    update_tray_presentation(app, &settings, &status);
    let payload = detected_source_state
        .lock()
        .ok()
        .and_then(|slot| {
            slot.as_ref().map(|source| SourceCapturePayload {
                source_id: source.source_id.clone(),
                label: source.label.clone(),
            })
        })
        .unwrap_or(SourceCapturePayload {
            source_id: String::new(),
            label: String::new(),
        });
    let _ = app.emit(EVENT_SOURCE_CAPTURE_STOPPED, payload);
    if let Ok(mut lifecycle) = source_capture_lifecycle_state.lock() {
        source_capture_mark_idle(&mut lifecycle);
    }
    Ok(status)
}

fn emit_source_capture_error(app: &AppHandle, source_id: &str, error: &str) {
    let _ = app.emit(
        EVENT_SOURCE_CAPTURE_ERROR,
        SourceCaptureErrorPayload {
            source_id: source_id.to_string(),
            error: error.to_string(),
        },
    );
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum FinishedSystemMeetingJobAction {
    Start(MeetingJobSpec),
    Pending {
        job: MeetingJobSpec,
        reason: &'static str,
    },
}

struct StartupDocumentRecovery {
    recovered_llm_runs: Vec<LlmReportRunSnapshot>,
    reconciled_meetings: Vec<MeetingFinishedEvent>,
    meeting_actions: Vec<FinishedSystemMeetingJobAction>,
}

#[cfg(test)]
fn pending_meeting_job_actions(settings: &AppSettings) -> Vec<FinishedSystemMeetingJobAction> {
    pending_meeting_job_actions_with_cutoff(settings, None)
}

fn pending_meeting_job_actions_before(
    settings: &AppSettings,
    cutoff: chrono::DateTime<chrono::Utc>,
) -> Vec<FinishedSystemMeetingJobAction> {
    pending_meeting_job_actions_with_cutoff(settings, Some(cutoff))
}

fn pending_meeting_job_actions_with_cutoff(
    settings: &AppSettings,
    cutoff: Option<chrono::DateTime<chrono::Utc>>,
) -> Vec<FinishedSystemMeetingJobAction> {
    let save_root = expand_user_path(&settings.save_root);
    let model_directory = expand_user_path(&settings.model_directory);
    let mut meetings = wakenote::meeting::list_meetings(&save_root)
        .into_iter()
        .filter(|meeting| meeting.status == wakenote::meeting::MeetingStatus::Pending)
        .filter(|meeting| {
            cutoff
                .as_ref()
                .map(|cutoff| meeting.created_at <= *cutoff)
                .unwrap_or(true)
        })
        .collect::<Vec<_>>();
    meetings.sort_by(|left, right| {
        left.created_at
            .cmp(&right.created_at)
            .then_with(|| left.id.cmp(&right.id))
    });
    let models = model_registry_snapshot(&model_directory);

    meetings
        .into_iter()
        .map(|meeting| {
            let job = MeetingJobSpec {
                id: meeting.id,
                save_root: save_root.clone(),
                model_directory: model_directory.clone(),
                fallback_model_id: validate_model_options(
                    &models,
                    &meeting.model_id,
                    &settings.transcription_options,
                )
                .fallback_model_id,
                model_id: meeting.model_id,
                suppress_low_confidence: settings.suppress_low_confidence_transcripts,
                dictionary: DictionaryContext::from_settings(settings),
            };
            if !settings.transcription_enabled {
                FinishedSystemMeetingJobAction::Pending {
                    job,
                    reason: "transcription_disabled",
                }
            } else if job.fallback_model_id.is_none() && !meeting_job_model_is_ready(&job) {
                FinishedSystemMeetingJobAction::Pending {
                    job,
                    reason: "model_not_ready",
                }
            } else {
                FinishedSystemMeetingJobAction::Start(job)
            }
        })
        .collect()
}

fn spawn_startup_meeting_recovery_worker<T, Scan, Apply>(
    scan: Scan,
    apply: Apply,
) -> thread::JoinHandle<()>
where
    T: Send + 'static,
    Scan: FnOnce() -> T + Send + 'static,
    Apply: FnOnce(T) + Send + 'static,
{
    thread::spawn(move || apply(scan()))
}

fn recover_interrupted_meeting_captures(
    settings: &AppSettings,
    cutoff: chrono::DateTime<chrono::Utc>,
    emit: &wakenote::meeting::MeetingEventCallback,
) {
    let Ok(_update_activity) = RESTART_GATE.long_activity() else {
        return;
    };
    for result in wakenote::meeting::recover_interrupted_captures_before(
        &expand_user_path(&settings.save_root),
        cutoff,
        settings.effective_meeting_model(),
        settings.transcription_language,
        env!("CARGO_PKG_VERSION"),
        settings.audio_bitrate_kbps,
    ) {
        match result {
            Ok(record) => {
                debug_log::event(format!(
                    "[meeting-capture] state=recovered id={} duration_ms={}",
                    record.id, record.duration_ms
                ));
                emit(MeetingEvent::Finished(MeetingFinishedEvent {
                    id: record.id,
                    status: record.status,
                    error: None,
                }));
            }
            Err(error) => log_error!("[meeting-capture] state=recovery_failed {error}"),
        }
    }
}

fn spawn_startup_document_recovery(
    app: AppHandle,
    meeting_state: MeetingState,
    settings: AppSettings,
    cutoff: chrono::DateTime<chrono::Utc>,
) {
    let scan_settings = settings.clone();
    let _ = spawn_startup_meeting_recovery_worker(
        move || {
            let settings = scan_settings;
            let custom_sources = settings
                .custom_sources
                .iter()
                .map(|source| format!("{}:{}", source.id, source.label))
                .collect::<Vec<_>>()
                .join(",");
            debug_log::event(format!(
                "[app] launched version={} system_audio_enabled={} custom_sources=[{}]",
                env!("CARGO_PKG_VERSION"),
                settings.system_audio_enabled,
                custom_sources
            ));

            let save_root = expand_user_path(&settings.save_root);
            let llm_store = LlmRunStore::new(save_root.clone());
            let recovered_llm_runs = llm_store
                .recover_interrupted_before(&llm_now(), &cutoff.to_rfc3339())
                .unwrap_or_else(|error| {
                    log_error!("[llm-report] could not recover interrupted runs: {error}");
                    Vec::new()
                });

            // A previous worker dies with the app. Reconcile it before
            // discovering pending records so all resumable work is visible.
            let reconciled_meetings =
                wakenote::meeting::reconcile_interrupted_before(&save_root, cutoff);
            let meeting_actions = pending_meeting_job_actions_before(&settings, cutoff);
            StartupDocumentRecovery {
                recovered_llm_runs,
                reconciled_meetings,
                meeting_actions,
            }
        },
        move |recovery| {
            for snapshot in recovery.recovered_llm_runs {
                emit_llm_run_update(&app, &snapshot);
            }
            let emit_meeting = meeting_event_emitter(app.clone());
            for payload in recovery.reconciled_meetings {
                emit_meeting(MeetingEvent::Finished(payload));
            }
            start_finished_system_meeting_jobs(&app, &meeting_state, recovery.meeting_actions);
            // Encoding hours of audio takes a while, so it follows the quick work.
            recover_interrupted_meeting_captures(&settings, cutoff, &emit_meeting);
        },
    );
}

fn meeting_job_model_is_ready(job: &MeetingJobSpec) -> bool {
    if job
        .model_directory
        .join(format!("{}.bin", job.model_id))
        .is_file()
    {
        return true;
    }
    let store = ModelStore::new(&job.model_directory);
    store
        .load_model_registry()
        .ok()
        .and_then(|registry| registry.get(&job.model_id).cloned())
        .is_some_and(|model| {
            store.verify_model(&model).is_ok_and(|status| {
                matches!(
                    status,
                    wakenote::models::ModelStatus::Ready | wakenote::models::ModelStatus::Installed
                )
            })
        })
}

fn start_finished_system_meeting_jobs(
    app: &AppHandle,
    meeting_state: &MeetingState,
    actions: Vec<FinishedSystemMeetingJobAction>,
) {
    for action in actions {
        let job = match action {
            FinishedSystemMeetingJobAction::Start(job) => job,
            FinishedSystemMeetingJobAction::Pending { job, reason } => {
                debug_log::event(format!(
                    "[meeting-capture] state=pending id={} reason={}",
                    job.id, reason
                ));
                continue;
            }
        };
        debug_log::event(format!("[meeting-capture] state=queued id={}", job.id));
        match schedule_and_spawn_meeting_job(app.clone(), meeting_state.clone(), job.clone(), true)
        {
            Ok(MeetingJobScheduleOutcome::Started) => debug_log::event(format!(
                "[meeting-capture] state=transcribing id={}",
                job.id
            )),
            Ok(MeetingJobScheduleOutcome::Queued) => debug_log::event(format!(
                "[meeting-capture] state=queued id={} reason=worker_busy",
                job.id
            )),
            Ok(MeetingJobScheduleOutcome::AlreadyScheduled) => debug_log::event(format!(
                "[meeting-capture] state=already_scheduled id={}",
                job.id
            )),
            Err(error) => debug_log::error(format!(
                "[meeting-capture] state=pending id={} reason=schedule_failed error={}",
                job.id, error
            )),
        }
    }
}

/// ScreenCaptureKit is asked to deliver audio at the transcription pipeline rate
/// so no resampling is needed; mirror that here for the capture session.
fn system_audio_sample_rate() -> u32 {
    PIPELINE_SAMPLE_RATE
}

fn source_watcher_should_enumerate_windows(
    settings: &AppSettings,
    screen_recording_status: permissions::PermissionGrantStatus,
) -> bool {
    settings.system_audio_enabled
        && matches!(
            screen_recording_status,
            permissions::PermissionGrantStatus::Granted
        )
}

fn source_watch_diagnostic_due(last: Option<Instant>, now: Instant) -> bool {
    last.map(|last| now.duration_since(last) >= SOURCE_WATCH_DIAGNOSTIC_INTERVAL)
        .unwrap_or(true)
}

fn redacted_source_window_summary(windows: &[wakenote::source_watcher::WindowSnapshot]) -> String {
    let mut seen = HashSet::new();
    let mut candidates = Vec::new();
    for window in windows {
        let app = window.app_name.trim();
        if app.is_empty() || !seen.insert(app.to_string()) {
            continue;
        }
        let normalized_title = window.title.to_lowercase();
        let title_shape = if normalized_title.trim().is_empty() {
            "untitled"
        } else if normalized_title.contains("meet") || normalized_title.contains("google") {
            "meet-marker"
        } else {
            "other-title"
        };
        candidates.push(format!("app={app:?},title={title_shape}"));
        if candidates.len() == 6 {
            break;
        }
    }
    format!(
        "windows={} candidates=[{}]",
        windows.len(),
        candidates.join("; ")
    )
}

/// Background watcher: while `system_audio_enabled`, poll the on-screen windows
/// every [`SOURCE_WATCH_INTERVAL`] and react to source transitions. Cheap when
/// the feature is off (it just re-reads the flag and sleeps). Notifications are
/// posted at most once per source per app session via an in-memory snooze set.
#[allow(clippy::too_many_arguments)]
fn spawn_source_watcher(
    app: AppHandle,
    backend_state: BackendState,
    system_capture_state: SystemCaptureState,
    source_capture_lifecycle_state: SourceCaptureLifecycleState,
    detected_source_state: DetectedSourceState,
    meeting_state: MeetingState,
    source_capture_pause_state: SourceCapturePauseState,
    transcription_state: AutoTranscriptionState,
) {
    thread::spawn(move || {
        let mut missing_source_polls = 0;
        let mut last_source_watch_diagnostic = None;
        loop {
            thread::sleep(SOURCE_WATCH_INTERVAL);

            let settings = match backend_state.lock() {
                Ok(backend) => backend.settings(),
                Err(_) => continue,
            };
            if !settings.system_audio_enabled {
                continue;
            }

            if let Some(error) = take_source_capture_runtime_error(&system_capture_state) {
                let source_id = detected_source_state
                    .lock()
                    .ok()
                    .and_then(|slot| slot.as_ref().map(|source| source.source_id.clone()))
                    .unwrap_or_else(|| "unknown".to_string());
                debug_log::error(format!(
                    "[source-capture] runtime_error source_id={} error={} action=restart",
                    source_id, error
                ));
                let stop_result = stop_source_capture_runtime(
                    &app,
                    &backend_state,
                    &system_capture_state,
                    &source_capture_lifecycle_state,
                    &detected_source_state,
                    &meeting_state,
                );
                if let Ok(mut lifecycle) = source_capture_lifecycle_state.lock() {
                    source_capture_mark_failed(&mut lifecycle, &source_id, Instant::now());
                }
                emit_source_capture_error(&app, &source_id, &error);
                kick_transcription_worker_if_needed(
                    app.clone(),
                    backend_state.clone(),
                    transcription_state.clone(),
                );
                if let Err(stop_error) = stop_result {
                    log_error!(
                        "[source-watch] runtime-error cleanup failed for {source_id}: {stop_error}"
                    );
                }
                continue;
            }
            let screen_recording_status =
                permissions::permission_snapshot().screen_recording.status;
            if !source_watcher_should_enumerate_windows(&settings, screen_recording_status) {
                continue;
            }

            let now = Instant::now();
            let windows = match enumerate_windows() {
                Ok(windows) => windows,
                Err(error) => {
                    if source_watch_diagnostic_due(last_source_watch_diagnostic, now) {
                        debug_log::error(format!(
                            "[source-watch] enumerate_error screen_recording_status={screen_recording_status:?} error={error}"
                        ));
                        last_source_watch_diagnostic = Some(now);
                    }
                    continue;
                }
            };
            let mut source_defs = source_definitions(&settings);
            for source in &mut source_defs {
                source.default_auto_prompt = resolve_auto_prompt(&settings, &source.id);
            }
            let previous = match detected_source_state.lock() {
                Ok(slot) => slot.clone(),
                Err(_) => continue,
            };
            let recovery_pending = previous
                .as_ref()
                .and_then(|source| {
                    source_capture_lifecycle_state.lock().ok().map(|lifecycle| {
                        source_capture_recovery_pending(&lifecycle, &source.source_id)
                    })
                })
                .unwrap_or(false);
            let allow_auto_preemption =
                !source_capture_stream_is_healthy(&system_capture_state) && !recovery_pending;
            let (transition, next_missing_source_polls) =
                compute_source_transition_with_missing_grace_and_auto_preemption(
                    previous.as_ref(),
                    &windows,
                    &source_defs,
                    missing_source_polls,
                    SOURCE_MISSING_GRACE_POLLS,
                    allow_auto_preemption,
                );
            missing_source_polls = next_missing_source_polls;
            if previous.is_none()
                && matches!(&transition, SourceTransition::Unchanged)
                && source_watch_diagnostic_due(last_source_watch_diagnostic, now)
            {
                debug_log::event(format!(
                    "[source-watch] no_match screen_recording_status={screen_recording_status:?} {}",
                    redacted_source_window_summary(&windows)
                ));
                last_source_watch_diagnostic = Some(now);
            }
            match transition {
                SourceTransition::Detected(source) => {
                    if let Ok(mut slot) = detected_source_state.lock() {
                        *slot = Some(source.clone());
                    }
                    debug_log::event(format!(
                        "[source-watch] detected source_id={} label={} app={} pid={}",
                        source.source_id, source.label, source.app_name, source.pid
                    ));
                    let _ = app.emit(EVENT_SOURCE_DETECTED, SourcePayload::from(&source));

                    let already_capturing = source_capture_stream_is_healthy(&system_capture_state);
                    let auto_capture = resolve_auto_prompt(&settings, &source.source_id);
                    let paused_this_session = source_capture_pause_state
                        .lock()
                        .map(|paused| paused.contains(&source.source_id))
                        .unwrap_or(false);
                    if should_auto_capture_source(
                        system_capture_allowed(&settings),
                        auto_capture,
                        already_capturing,
                        paused_this_session,
                    ) && let Err(error) = start_source_capture_runtime(
                        &app,
                        &source.source_id,
                        &backend_state,
                        &system_capture_state,
                        &source_capture_lifecycle_state,
                        &detected_source_state,
                        transcription_state.clone(),
                    ) {
                        log_error!("[source-watch] auto-capture failed: {error}");
                    }
                }
                SourceTransition::Ended(source) => {
                    let capturing = source_capture_stream_is_healthy(&system_capture_state);
                    let recent_sound = backend_state
                        .lock()
                        .map(|backend| {
                            backend.has_recent_call_sound(Instant::now(), SOURCE_CAPTURE_SOUND_HOLD)
                        })
                        .unwrap_or(false);
                    let ended_transition = SourceTransition::Ended(source.clone());
                    if should_defer_source_end_for_recent_sound(
                        &ended_transition,
                        capturing,
                        recent_sound,
                    ) {
                        missing_source_polls = SOURCE_MISSING_GRACE_POLLS.saturating_sub(1);
                        debug_log::event(format!(
                            "[source-watch] hold-ended source_id={} label={} app={} pid={} sound_hold_ms={}",
                            source.source_id,
                            source.label,
                            source.app_name,
                            source.pid,
                            SOURCE_CAPTURE_SOUND_HOLD.as_millis()
                        ));
                        continue;
                    }

                    debug_log::event(format!(
                        "[source-watch] ended source_id={} label={} app={} pid={}",
                        source.source_id, source.label, source.app_name, source.pid
                    ));
                    if let Ok(mut paused) = source_capture_pause_state.lock() {
                        paused.remove(&source.source_id);
                    }
                    let _ = app.emit(EVENT_SOURCE_ENDED, SourcePayload::from(&source));

                    if capturing {
                        if let Err(error) = stop_source_capture_runtime(
                            &app,
                            &backend_state,
                            &system_capture_state,
                            &source_capture_lifecycle_state,
                            &detected_source_state,
                            &meeting_state,
                        ) {
                            log_error!("[source-watch] auto-stop failed: {error}");
                        }
                        // Auto-stop can flush a final system chunk after the
                        // queue worker has gone idle; make that tail job run.
                        kick_transcription_worker_if_needed(
                            app.clone(),
                            backend_state.clone(),
                            transcription_state.clone(),
                        );
                    } else if let Ok(mut lifecycle) = source_capture_lifecycle_state.lock() {
                        source_capture_mark_idle(&mut lifecycle);
                    }
                    if let Ok(mut slot) = detected_source_state.lock() {
                        *slot = None;
                    }
                }
                SourceTransition::Unchanged => {
                    let source = detected_source_state
                        .lock()
                        .ok()
                        .and_then(|slot| slot.clone());
                    let Some(source) = source else {
                        continue;
                    };
                    let already_capturing = source_capture_stream_is_healthy(&system_capture_state);
                    let auto_capture = resolve_auto_prompt(&settings, &source.source_id);
                    let paused_this_session = source_capture_pause_state
                        .lock()
                        .map(|paused| paused.contains(&source.source_id))
                        .unwrap_or(false);
                    if should_auto_capture_source(
                        system_capture_allowed(&settings),
                        auto_capture || recovery_pending,
                        already_capturing,
                        paused_this_session,
                    ) && let Err(error) = start_source_capture_runtime(
                        &app,
                        &source.source_id,
                        &backend_state,
                        &system_capture_state,
                        &source_capture_lifecycle_state,
                        &detected_source_state,
                        transcription_state.clone(),
                    ) {
                        log_error!("[source-watch] auto-capture retry failed: {error}");
                    }
                }
            }
        }
    });
}

fn kick_transcription_worker_if_needed(
    app: AppHandle,
    backend_state: BackendState,
    transcription_state: AutoTranscriptionState,
) {
    let should_process = backend_state
        .lock()
        .map(|backend| backend.should_process_transcriptions())
        .unwrap_or(false);
    if should_process {
        kick_transcription_worker(app, backend_state, transcription_state);
    }
}

fn emit_realtime_partial(app: &AppHandle, backend_state: &BackendState, partial: RealtimePartial) {
    dispatch_auto_type(
        app,
        &partial.source_key,
        partial.microphone_slot,
        partial.chunk_id,
        AutoTypeUpdate::Partial(partial.text.clone()),
    );
    if partial.source_key.starts_with("meeting:") {
        return;
    }
    if partial.source_key != "dictation" && dictation_suppresses_vor_live_transcription(app) {
        return;
    }
    let caption_source = if partial.source_key == "dictation" {
        OverlayCaptionSource::Dictation
    } else {
        OverlayCaptionSource::LiveTranscription
    };
    match caption_source {
        OverlayCaptionSource::Dictation => {
            let settings = backend_state
                .lock()
                .ok()
                .map(|backend| backend.settings())
                .unwrap_or_default();
            publish_dictation_partial(app, partial.chunk_id, &partial.text, &settings);
        }
        OverlayCaptionSource::LiveTranscription
            if partial.microphone_slot != Some(MicrophoneSlot::Secondary) =>
        {
            if let Some(caption_state) = app.try_state::<OverlayCaptionState>() {
                let (overlay_position, caption_style) = backend_state
                    .lock()
                    .ok()
                    .map(|backend| {
                        let settings = backend.settings();
                        (
                            settings.effective_floating_overlay_position(),
                            settings.floating_overlay_caption_style(),
                        )
                    })
                    .unwrap_or_else(|| {
                        (
                            FloatingOverlayPosition::Off,
                            AppSettings::default().floating_overlay_caption_style(),
                        )
                    });
                let snapshot = caption_state.lock().ok().and_then(|mut runtime| {
                    runtime
                        .show_partial_for_source(
                            OverlayCaptionSource::LiveTranscription,
                            partial.chunk_id,
                            &partial.text,
                            overlay_position,
                            caption_style,
                        )
                        .then(|| runtime.snapshot())
                });
                if let Some(snapshot) = snapshot {
                    publish_overlay_caption_snapshot(app, snapshot, "cloud realtime partial");
                }
            }
        }
        OverlayCaptionSource::LiveTranscription | OverlayCaptionSource::Preview => {}
    }
    if let Err(error) = app.emit(
        EVENT_LIVE_PARTIAL,
        LivePartialPayload {
            source_key: partial.source_key,
            source_label: partial.source_label,
            microphone_slot: partial.microphone_slot,
            chunk_id: partial.chunk_id,
            text: partial.text,
        },
    ) {
        log_error!("[wakenote] WARN failed to emit cloud realtime partial: {error}");
    }
}

fn wire_live_transcription(
    app_handle: AppHandle,
    backend_state: BackendState,
    live_transcriber_state: LiveTranscriberState,
) {
    let model_directory = backend_state
        .lock()
        .map(|backend| backend.settings().model_directory)
        .unwrap_or_default();
    log_event!("[wakenote] wire_live_transcription: model_dir={model_directory}");

    let app_for_partial = app_handle.clone();
    let backend_for_partial = backend_state.clone();
    let on_partial: Arc<dyn Fn(LivePartialEvent) + Send + Sync> = Arc::new(
        move |event| match event {
            LivePartialEvent::Text(result) => {
                if dictation_suppresses_vor_live_transcription(&app_for_partial) {
                    return;
                }
                dispatch_auto_type(
                    &app_for_partial,
                    &result.source_key,
                    result.microphone_slot,
                    result.chunk_id,
                    AutoTypeUpdate::Partial(result.text.clone()),
                );
                log_event!(
                    "[wakenote] live partial -> FE chunk_id={} text_len={}",
                    result.chunk_id,
                    result.text.len()
                );
                if result.microphone_slot != Some(MicrophoneSlot::Secondary)
                    && let Some(caption_state) = app_for_partial.try_state::<OverlayCaptionState>()
                {
                    let (overlay_position, caption_style) = backend_for_partial
                        .lock()
                        .ok()
                        .map(|backend| {
                            let settings = backend.settings();
                            (
                                settings.effective_floating_overlay_position(),
                                settings.floating_overlay_caption_style(),
                            )
                        })
                        .unwrap_or_else(|| {
                            (
                                FloatingOverlayPosition::Off,
                                AppSettings::default().floating_overlay_caption_style(),
                            )
                        });
                    let snapshot = caption_state.lock().ok().map(|mut runtime| {
                        runtime.show_partial(
                            result.chunk_id,
                            &result.text,
                            overlay_position,
                            caption_style,
                        );
                        runtime.snapshot()
                    });
                    if let Some(snapshot) = snapshot {
                        publish_overlay_caption_snapshot(
                            &app_for_partial,
                            snapshot,
                            "live partial caption",
                        );
                    }
                }
                if let Err(error) = app_for_partial.emit(
                    EVENT_LIVE_PARTIAL,
                    LivePartialPayload {
                        source_key: result.source_key,
                        source_label: result.source_label,
                        microphone_slot: result.microphone_slot,
                        chunk_id: result.chunk_id,
                        text: result.text,
                    },
                ) {
                    log_error!("[wakenote] WARN failed to emit partial: {error}");
                }
            }
            LivePartialEvent::ModelMissing {
                source_key,
                source_label,
                microphone_slot,
                chunk_id,
                model_id,
            } => {
                if dictation_suppresses_vor_live_transcription(&app_for_partial) {
                    return;
                }
                log_error!(
                    "[wakenote] live partial: model missing chunk_id={chunk_id} model={model_id}"
                );
                let error = format!(
                    "Live transcription model {model_id} is not installed. Open Settings > Transcription to download it.",
                );
                if let Some(caption_state) = app_for_partial.try_state::<OverlayCaptionState>() {
                    let snapshot = caption_state.lock().ok().map(|mut runtime| {
                        runtime.hide_source(OverlayCaptionSource::LiveTranscription);
                        runtime.snapshot()
                    });
                    if let Some(snapshot) = snapshot {
                        publish_overlay_caption_snapshot(
                            &app_for_partial,
                            snapshot,
                            "live partial model missing",
                        );
                    }
                }
                if let Err(emit_error) = app_for_partial.emit(
                    EVENT_LIVE_FAILED,
                    LiveFailedPayload {
                        source_key,
                        source_label,
                        microphone_slot,
                        chunk_id: Some(chunk_id),
                        audio_path: String::new(),
                        recorded_at: chrono::Utc::now().to_rfc3339(),
                        error,
                    },
                ) {
                    log_error!("[wakenote] WARN failed to emit live-failed: {emit_error}");
                }
            }
            LivePartialEvent::EngineError {
                source_key,
                source_label,
                microphone_slot,
                chunk_id,
                message,
            } => {
                if dictation_suppresses_vor_live_transcription(&app_for_partial) {
                    return;
                }
                log_error!(
                    "[wakenote] live partial: engine error chunk_id={chunk_id} message={message}"
                );
                if let Some(caption_state) = app_for_partial.try_state::<OverlayCaptionState>() {
                    let snapshot = caption_state.lock().ok().map(|mut runtime| {
                        runtime.hide_source(OverlayCaptionSource::LiveTranscription);
                        runtime.snapshot()
                    });
                    if let Some(snapshot) = snapshot {
                        publish_overlay_caption_snapshot(
                            &app_for_partial,
                            snapshot,
                            "live partial engine error",
                        );
                    }
                }
                if let Err(emit_error) = app_for_partial.emit(
                    EVENT_LIVE_FAILED,
                    LiveFailedPayload {
                        source_key,
                        source_label,
                        microphone_slot,
                        chunk_id: Some(chunk_id),
                        audio_path: String::new(),
                        recorded_at: chrono::Utc::now().to_rfc3339(),
                        error: format!("Live partial decode failed: {message}"),
                    },
                ) {
                    log_error!("[wakenote] WARN failed to emit live-failed: {emit_error}");
                }
            }
        },
    );

    let service = Arc::new(LiveTranscriptionService::new(&model_directory, on_partial));
    if let Ok(mut slot) = live_transcriber_state.lock() {
        *slot = Some(service.clone());
    }
    if let Ok(backend) = backend_state.lock() {
        preload_dictation_model(&app_handle, &backend.settings());
    }

    let app_for_openai_realtime = app_handle.clone();
    let backend_for_openai_realtime = backend_state.clone();
    let openai_realtime = OpenAiRealtimeManager::new(Arc::new(move |partial| {
        emit_realtime_partial(
            &app_for_openai_realtime,
            &backend_for_openai_realtime,
            partial,
        );
    }));
    app_handle.manage(openai_realtime.clone());

    let app_for_soniox_realtime = app_handle.clone();
    let backend_for_soniox_realtime = backend_state.clone();
    let soniox_realtime = SonioxRealtimeManager::new(Arc::new(move |partial| {
        emit_realtime_partial(
            &app_for_soniox_realtime,
            &backend_for_soniox_realtime,
            partial,
        );
    }));
    app_handle.manage(soniox_realtime.clone());

    let app_for_handler = app_handle.clone();
    let model_directory_for_handler = model_directory.clone();
    let service_for_handler = service.clone();
    let openai_realtime_for_handler = openai_realtime.clone();
    let soniox_realtime_for_handler = soniox_realtime.clone();
    let handler: wakenote::commands::LiveEventHandler = Arc::new(move |event| match event {
        LiveTranscriptEvent::Discarded {
            source_key,
            chunk_id,
        } => {
            dispatch_auto_type(
                &app_for_handler,
                &source_key,
                None,
                chunk_id,
                AutoTypeUpdate::Failed,
            );
            let _ = app_for_handler.emit(
                "live-transcript-discarded",
                serde_json::json!({ "source_key": source_key, "chunk_id": chunk_id }),
            );
        }
        LiveTranscriptEvent::Started {
            source_key,
            source_label,
            microphone_slot,
            chunk_id,
            started_at,
            overlay_position,
        } => {
            dispatch_auto_type(
                &app_for_handler,
                &source_key,
                microphone_slot,
                chunk_id,
                AutoTypeUpdate::Started,
            );
            log_event!("[wakenote] handler: emit started chunk_id={chunk_id}");
            if microphone_slot != Some(MicrophoneSlot::Secondary)
                && let Some(caption_state) = app_for_handler.try_state::<OverlayCaptionState>()
            {
                let caption_style = app_for_handler
                    .try_state::<BackendState>()
                    .and_then(|state| {
                        state
                            .lock()
                            .ok()
                            .map(|backend| backend.settings().floating_overlay_caption_style())
                    })
                    .unwrap_or_else(|| AppSettings::default().floating_overlay_caption_style());
                let snapshot = caption_state.lock().ok().map(|mut runtime| {
                    runtime.start_chunk(chunk_id, overlay_position, caption_style);
                    runtime.snapshot()
                });
                if let Some(snapshot) = snapshot {
                    publish_overlay_caption_snapshot(
                        &app_for_handler,
                        snapshot,
                        "live started caption",
                    );
                }
            }
            if let Err(error) = app_for_handler.emit(
                EVENT_LIVE_STARTED,
                LiveStartedPayload {
                    source_key,
                    source_label,
                    microphone_slot,
                    chunk_id,
                    started_at: started_at.to_rfc3339(),
                },
            ) {
                log_error!("[wakenote] WARN emit started failed: {error}");
            }
        }
        LiveTranscriptEvent::SamplesReady {
            source_key,
            source_label,
            microphone_slot,
            chunk_id,
            model_id,
            language,
            suppress_low_confidence_transcripts,
            sample_rate,
            samples,
        } => {
            let preview_model_id = app_for_handler
                .try_state::<BackendState>()
                .and_then(|state| {
                    state.lock().ok().and_then(|backend| {
                        let mut settings = backend.settings();
                        settings.selected_model = model_id.clone();
                        live_preview_model_id(
                            &settings,
                            &backend.model_registry(),
                            &model_directory_for_handler,
                        )
                    })
                });
            let Some(preview_model_id) = preview_model_id else {
                log_event!(
                    "[wakenote] handler: no ready live preview model for final model={model_id}"
                );
                return;
            };
            if matches!(
                preview_model_id.as_str(),
                "openai-gpt-live-transcribe" | "soniox-realtime-v5"
            ) {
                let (dictionary, credentials, language_hints) = app_for_handler
                    .try_state::<BackendState>()
                    .and_then(|state| {
                        state.lock().ok().map(|backend| {
                            (
                                DictionaryContext::from_settings(&backend.settings()),
                                backend.transcription_credentials().unwrap_or_default(),
                                backend.settings().transcription_language_hints.clone(),
                            )
                        })
                    })
                    .unwrap_or_default();
                let request = RealtimeSamplesRequest {
                    source_key,
                    source_label,
                    microphone_slot,
                    chunk_id,
                    model_id: preview_model_id.clone(),
                    language,
                    language_hints,
                    dictionary,
                    sample_rate,
                    samples,
                    credentials,
                };
                match preview_model_id.as_str() {
                    "openai-gpt-live-transcribe" => {
                        openai_realtime_for_handler.submit_samples(request)
                    }
                    "soniox-realtime-v5" => soniox_realtime_for_handler.submit_samples(request),
                    _ => {}
                }
                return;
            }
            if !model_supports_live_partials(&model_directory_for_handler, &preview_model_id) {
                log_event!(
                    "[wakenote] handler: skip unsupported live preview model={preview_model_id} final_model={model_id}"
                );
                return;
            }
            log_event!(
                "[wakenote] handler: submit live partial chunk_id={chunk_id} preview_model={preview_model_id} final_model={model_id} samples={} rate={sample_rate}",
                samples.len()
            );
            let (dictionary, language_hints) = app_for_handler
                .try_state::<BackendState>()
                .and_then(|state| {
                    state.lock().ok().map(|backend| {
                        let settings = backend.settings();
                        (
                            DictionaryContext::from_settings(&settings),
                            settings.transcription_language_hints,
                        )
                    })
                })
                .unwrap_or_default();
            service_for_handler.submit(LivePartialRequest {
                source_key,
                source_label,
                microphone_slot,
                chunk_id,
                model_id: preview_model_id,
                language,
                language_hints,
                suppress_low_confidence_transcripts,
                dictionary,
                sample_rate,
                samples,
            });
        }
        LiveTranscriptEvent::Committed {
            source_key,
            source_label,
            microphone_slot,
            chunk_id,
            model_id,
            audio_path,
            overlay_position: _,
            will_transcribe,
        } => {
            if !will_transcribe {
                dispatch_auto_type(
                    &app_for_handler,
                    &source_key,
                    microphone_slot,
                    chunk_id,
                    AutoTypeUpdate::Failed,
                );
            }
            log_event!(
                "[wakenote] handler: emit committed chunk_id={chunk_id} path={}",
                audio_path.display()
            );
            match model_id.as_deref() {
                Some("openai-gpt-live-transcribe") => openai_realtime_for_handler.commit(
                    source_key.clone(),
                    chunk_id,
                    audio_path.clone(),
                ),
                Some("soniox-realtime-v5") => soniox_realtime_for_handler.commit(
                    source_key.clone(),
                    chunk_id,
                    audio_path.clone(),
                ),
                _ => {}
            }
            if microphone_slot != Some(MicrophoneSlot::Secondary)
                && let Some(caption_state) = app_for_handler.try_state::<OverlayCaptionState>()
            {
                let snapshot = caption_state.lock().ok().map(|mut runtime| {
                    runtime.mark_committed(chunk_id, audio_path.clone(), will_transcribe);
                    runtime.snapshot()
                });
                if let Some(snapshot) = snapshot {
                    publish_overlay_caption_snapshot(
                        &app_for_handler,
                        snapshot,
                        "live committed caption",
                    );
                }
            }
            if let Err(error) = app_for_handler.emit(
                EVENT_LIVE_COMMITTED,
                LiveCommittedPayload {
                    source_key,
                    source_label,
                    microphone_slot,
                    chunk_id,
                    audio_path: audio_path.to_string_lossy().to_string(),
                    will_transcribe,
                },
            ) {
                log_error!("[wakenote] WARN emit committed failed: {error}");
            }
        }
    });

    if let Ok(mut backend) = backend_state.lock() {
        backend.set_live_event_handler(handler);
    }
}

fn kick_transcription_worker(
    app: AppHandle,
    backend_state: BackendState,
    transcription_state: AutoTranscriptionState,
) {
    let Ok(update_activity) = RESTART_GATE.activity() else {
        return;
    };
    if transcription_state
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return;
    }

    thread::spawn(move || {
        let _update_activity = update_activity;
        log_event!(
            "[wakenote] queue worker thread started max_parallel={MAX_PARALLEL_TRANSCRIPTIONS}"
        );
        let (outcome_tx, outcome_rx) = mpsc::channel();
        let mut active_jobs = 0usize;

        loop {
            let started_jobs = match backend_state.lock() {
                // An update is draining work: finish only what cannot resume
                // after the relaunch so the restart is not held by a backlog.
                Ok(mut backend) if RESTART_GATE.is_capture_suspended() => {
                    backend.start_unresumable_transcription_jobs_up_to(MAX_PARALLEL_TRANSCRIPTIONS)
                }
                Ok(mut backend) => {
                    backend.start_transcription_jobs_up_to(MAX_PARALLEL_TRANSCRIPTIONS)
                }
                Err(_) => break,
            };
            if started_jobs.is_empty() && active_jobs == 0 {
                log_event!("[wakenote] queue worker: no pending jobs, exiting loop");
                break;
            }

            for started in started_jobs {
                spawn_transcription_job(
                    started,
                    outcome_tx.clone(),
                    app.clone(),
                    backend_state.clone(),
                );
                active_jobs = active_jobs.saturating_add(1);
            }

            if active_jobs == 0 {
                continue;
            }

            let Ok((audio_path, outcome)) = outcome_rx.recv() else {
                log_error!("[wakenote] queue worker: outcome channel closed");
                break;
            };
            log_event!(
                "[wakenote] queue worker: job id={} outcome={:?}",
                outcome.id,
                outcome.status
            );

            if let Err(error) = finish_worker_job(&app, &backend_state, audio_path, outcome) {
                log_error!("[wakenote] queue worker: failed to commit job outcome: {error}");
            }
            active_jobs = active_jobs.saturating_sub(1);
        }

        transcription_state.store(false, Ordering::Release);

        // Pending jobs left behind by an update drain are kicked again if the
        // update is abandoned, or resume after the relaunch.
        if !RESTART_GATE.is_capture_suspended() {
            kick_transcription_worker_if_needed(app, backend_state, transcription_state);
        }
    });
}

fn finish_worker_job(
    app: &AppHandle,
    backend_state: &BackendState,
    audio_path: PathBuf,
    outcome: TranscriptionJobOutcome,
) -> Result<(), String> {
    let cancelled = {
        let mut backend = backend_state.lock().map_err(|e| e.to_string())?;
        if backend.transcription_job_was_cancelled(outcome.id) {
            true
        } else {
            if let Err(error) = backend.finish_transcription_job(outcome.clone()) {
                drop(backend);
                release_auto_type_chunk(app, backend_state, &audio_path);
                return Err(error);
            }
            false
        }
    };
    if cancelled {
        release_auto_type_chunk(app, backend_state, &audio_path);
        let chunk = RecordedChunk::from_audio_path(audio_path.clone());
        if let Err(error) = TranscriptionSidecar::discard_cancelled_output(&chunk) {
            log_error!(
                "[wakenote] queue worker: failed to discard cancelled job {} output: {error}",
                outcome.id
            );
        }
        refresh_transcript_day_index(&audio_path);
        backend_state
            .lock()
            .map_err(|e| e.to_string())?
            .acknowledge_cancelled_transcription(outcome.id);
    } else {
        refresh_transcript_day_index(&audio_path);
        emit_outcome_to_frontend(app, backend_state, &audio_path, &outcome);
        record_job_transcription_cost(app, &outcome);
    }
    Ok(())
}

fn spawn_transcription_job(
    started: StartedTranscriptionJob,
    outcome_tx: mpsc::Sender<(PathBuf, TranscriptionJobOutcome)>,
    app: AppHandle,
    backend_state: BackendState,
) {
    thread::spawn(move || {
        let audio_path = started.job.audio_path.clone();
        let live_transcript = started
            .live_metadata
            .clone()
            .map(LiveWebhookTranscript::new);
        log_event!(
            "[wakenote] queue worker: processing job id={} path={} model={}",
            started.job.id,
            audio_path.display(),
            started.job.model_id
        );

        let cancel_backend = backend_state.clone();
        let job_id = started.job.id;
        let is_cancelled: Arc<dyn Fn() -> bool + Send + Sync> = Arc::new(move || {
            cancel_backend
                .lock()
                .map(|backend| backend.transcription_job_was_cancelled(job_id))
                .unwrap_or(true)
        });
        let replays_recorded_audio = started.replays_recorded_audio();
        let transcriber = match started.credentials.and_then(|credentials| {
            let replay = replays_recorded_audio.then(|| {
                wakenote::recorded_realtime::RecordedRealtimeOptions {
                    credentials: credentials.clone(),
                    is_cancelled: is_cancelled.clone(),
                }
            });
            RuntimeTranscriber::for_archival_with_credentials(started.model_directory, credentials)
                .map(|runtime| runtime.with_recorded_realtime(replay))
                .map_err(|error| error.to_string())
        }) {
            Ok(transcriber) => transcriber,
            Err(error) => {
                let _ = outcome_tx.send((
                    audio_path,
                    TranscriptionJobOutcome::failed(started.job.id, error),
                ));
                return;
            }
        };
        let partial_audio_path = audio_path.clone();
        let partial_app = app.clone();
        let partial_backend = backend_state.clone();
        let partial_callback: TranscriptionPartialCallback = Arc::new(move |text| {
            emit_file_stream_partial(&partial_app, &partial_backend, &partial_audio_path, text);
        });
        let transcriber = transcriber.with_file_streaming(
            started.transcription_options.streaming_enabled,
            Some(partial_callback),
        );
        let fallback = FallbackTranscriber::configured(
            transcriber.clone(),
            transcriber,
            started.transcription_options.fallback_model_id,
        )
        .with_cancellation(is_cancelled.clone())
        .with_notice(fallback_notice(app.clone()));
        let worker = TranscriptionWorker::with_options_and_dictionary(
            fallback,
            TranscriptionWorkerOptions {
                language: started.language,
                suppress_low_confidence_transcripts: started.suppress_low_confidence_transcripts,
            },
            started.dictionary,
        )
        .with_language_hints(&started.language_hints);
        let outcome = worker
            .process_started_job_with_edit(
                &started.job,
                |text| {
                    let edit = backend_state
                        .lock()
                        .map_err(|error| error.to_string())?
                        .prepare_transcription_edit(text)?;
                    edit.map(|edit| edit.run(|| is_cancelled())).transpose()
                },
                |execution| {
                    if let Some(transcript) = &live_transcript
                        && let Some(service) = app.try_state::<Arc<WebhookService>>()
                    {
                        // Serialize setting changes, cancellation, and finalization
                        // at the same boundary. No disk/network work in this lock.
                        if let Ok(backend) = backend_state.lock()
                            && !backend.transcription_job_was_cancelled(started.job.id)
                        {
                            transcript.finalize(&service, execution);
                        }
                    }
                },
            )
            .unwrap_or_else(|error| {
                log_error!("[wakenote] queue worker: process_started_job error: {error}");
                TranscriptionJobOutcome::failed(started.job.id, error.to_string())
            });

        let _ = outcome_tx.send((audio_path, outcome));
    });
}

fn emit_file_stream_partial(
    app: &AppHandle,
    backend_state: &BackendState,
    audio_path: &Path,
    text: String,
) {
    if !backend_state
        .lock()
        .map(|backend| backend.transcription_output_allowed(audio_path))
        .unwrap_or(false)
    {
        return;
    }
    let (chunk_id, capture_microphones) = backend_state
        .lock()
        .ok()
        .map(|backend| {
            (
                backend
                    .chunk_id_for_audio_path(audio_path)
                    .or_else(|| chunk_id_from_metadata(audio_path)),
                backend.settings().capture_microphones,
            )
        })
        .unwrap_or_else(|| (chunk_id_from_metadata(audio_path), Vec::new()));
    let Some(chunk_id) = chunk_id else {
        return;
    };
    let source = capture_source_identity_from_metadata(audio_path, &capture_microphones);
    if source.microphone_slot != Some(MicrophoneSlot::Secondary)
        && let Some(caption_state) = app.try_state::<OverlayCaptionState>()
    {
        let (overlay_position, caption_style) = backend_state
            .lock()
            .ok()
            .map(|backend| {
                let settings = backend.settings();
                (
                    settings.effective_floating_overlay_position(),
                    settings.floating_overlay_caption_style(),
                )
            })
            .unwrap_or_else(|| {
                (
                    FloatingOverlayPosition::Off,
                    AppSettings::default().floating_overlay_caption_style(),
                )
            });
        let snapshot = caption_state.lock().ok().map(|mut runtime| {
            runtime.show_partial(chunk_id, &text, overlay_position, caption_style);
            runtime.snapshot()
        });
        if let Some(snapshot) = snapshot {
            publish_overlay_caption_snapshot(app, snapshot, "OpenAI file stream partial");
        }
    }
    if let Err(error) = app.emit(
        EVENT_LIVE_PARTIAL,
        LivePartialPayload {
            source_key: source.source_key,
            source_label: source.source_label,
            microphone_slot: source.microphone_slot,
            chunk_id,
            text,
        },
    ) {
        log_error!("[wakenote] WARN failed to emit OpenAI stream partial: {error}");
    }
}

fn emit_outcome_to_frontend(
    app: &AppHandle,
    backend_state: &BackendState,
    audio_path: &Path,
    outcome: &TranscriptionJobOutcome,
) {
    let (chunk_id, settings_for_log) = backend_state
        .lock()
        .ok()
        .map(|backend| {
            (
                backend
                    .chunk_id_for_audio_path(audio_path)
                    .or_else(|| chunk_id_from_metadata(audio_path)),
                backend.settings(),
            )
        })
        .unwrap_or_else(|| (chunk_id_from_metadata(audio_path), AppSettings::default()));
    let audio_path_str = audio_path.to_string_lossy().to_string();
    let recorded_at = recorded_at_for_audio_path(audio_path);
    let source_identity =
        capture_source_identity_from_metadata(audio_path, &settings_for_log.capture_microphones);

    match &outcome.status {
        TranscriptionJobStatus::Completed => {
            let transcript_path = audio_path.with_extension("txt");
            let text = std::fs::read_to_string(&transcript_path)
                .map(|content| content.trim_end().to_string())
                .unwrap_or_default();
            if text.is_empty() {
                if let Some(id) = chunk_id {
                    dispatch_auto_type(
                        app,
                        &source_identity.source_key,
                        source_identity.microphone_slot,
                        id,
                        AutoTypeUpdate::Failed,
                    );
                }
                log_event!(
                    "[wakenote] emit_outcome_to_frontend: empty sidecar at {}",
                    transcript_path.display()
                );
                return;
            }
            log_event!(
                "[wakenote] emit final chunk_id={:?} path={} text_len={}",
                chunk_id,
                audio_path_str,
                text.len()
            );
            if chunk_id.is_some()
                && source_identity.microphone_slot != Some(MicrophoneSlot::Secondary)
                && let Some(caption_state) = app.try_state::<OverlayCaptionState>()
            {
                let snapshot = caption_state.lock().ok().and_then(|mut runtime| {
                    if runtime.show_final_at(
                        chunk_id,
                        audio_path.to_path_buf(),
                        &text,
                        settings_for_log.effective_floating_overlay_position(),
                        settings_for_log.floating_overlay_caption_style(),
                    ) {
                        Some(runtime.snapshot())
                    } else {
                        None
                    }
                });
                if let Some(snapshot) = snapshot {
                    publish_overlay_caption_snapshot(app, snapshot, "live final caption");
                }
            }
            if let Some(id) = chunk_id {
                dispatch_auto_type(
                    app,
                    &source_identity.source_key,
                    source_identity.microphone_slot,
                    id,
                    AutoTypeUpdate::Final(text.clone()),
                );
            }
            if let Err(error) = app.emit(
                EVENT_LIVE_FINAL,
                LiveFinalPayload {
                    source_key: source_identity.source_key,
                    source_label: source_identity.source_label,
                    microphone_slot: source_identity.microphone_slot,
                    chunk_id,
                    audio_path: audio_path_str,
                    recorded_at,
                    text,
                },
            ) {
                log_error!("[wakenote] WARN emit final failed: {error}");
            }
        }
        TranscriptionJobStatus::Failed(error) => {
            if let Some(id) = chunk_id {
                dispatch_auto_type(
                    app,
                    &source_identity.source_key,
                    source_identity.microphone_slot,
                    id,
                    AutoTypeUpdate::Failed,
                );
            }
            log_error!(
                "[wakenote] emit failed chunk_id={:?} path={} error={}",
                chunk_id,
                audio_path_str,
                error
            );
            if source_identity.microphone_slot != Some(MicrophoneSlot::Secondary)
                && let Some(caption_state) = app.try_state::<OverlayCaptionState>()
            {
                let snapshot = caption_state.lock().ok().map(|mut runtime| {
                    runtime.hide_source(OverlayCaptionSource::LiveTranscription);
                    runtime.snapshot()
                });
                if let Some(snapshot) = snapshot {
                    publish_overlay_caption_snapshot(app, snapshot, "live final failed");
                }
            }
            if let Err(emit_error) = app.emit(
                EVENT_LIVE_FAILED,
                LiveFailedPayload {
                    source_key: source_identity.source_key,
                    source_label: source_identity.source_label,
                    microphone_slot: source_identity.microphone_slot,
                    chunk_id,
                    audio_path: audio_path_str,
                    recorded_at,
                    error: error.clone(),
                },
            ) {
                log_error!("[wakenote] WARN emit failed event failed: {emit_error}");
            }
        }
    }
}

/// A job that ends without a final, because it was cancelled or its outcome
/// could not be saved, still releases its auto-type slot so later chunks type.
fn release_auto_type_chunk(app: &AppHandle, backend_state: &BackendState, audio_path: &Path) {
    let (chunk_id, capture_microphones) = backend_state
        .lock()
        .ok()
        .map(|backend| {
            (
                backend
                    .chunk_id_for_audio_path(audio_path)
                    .or_else(|| chunk_id_from_metadata(audio_path)),
                backend.settings().capture_microphones,
            )
        })
        .unwrap_or_else(|| (chunk_id_from_metadata(audio_path), Vec::new()));
    let Some(chunk_id) = chunk_id else {
        return;
    };
    let source_identity = capture_source_identity_from_metadata(audio_path, &capture_microphones);
    dispatch_auto_type(
        app,
        &source_identity.source_key,
        source_identity.microphone_slot,
        chunk_id,
        AutoTypeUpdate::Failed,
    );
}

fn chunk_id_from_metadata(audio_path: &Path) -> Option<u64> {
    let metadata_path = audio_path.with_extension("json");
    let bytes = std::fs::read(&metadata_path).ok()?;
    let metadata: ChunkMetadata = serde_json::from_slice(&bytes).ok()?;
    metadata.live_capture_chunk_id
}

struct CaptureSourceIdentity {
    source_key: String,
    source_label: String,
    microphone_slot: Option<MicrophoneSlot>,
}

fn capture_source_identity_from_metadata(
    audio_path: &Path,
    capture_microphones: &[CaptureMicrophoneEntry],
) -> CaptureSourceIdentity {
    let metadata = std::fs::read(audio_path.with_extension("json"))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<ChunkMetadata>(&bytes).ok());
    let Some(metadata) = metadata else {
        return CaptureSourceIdentity {
            source_key: "microphone".to_string(),
            source_label: "Mic".to_string(),
            microphone_slot: None,
        };
    };
    if metadata.source == wakenote::recorder::ChunkSource::System {
        let label = metadata
            .source_label
            .filter(|label| !label.is_empty())
            .unwrap_or_else(|| "System".to_string());
        return CaptureSourceIdentity {
            source_key: format!("system:{label}"),
            source_label: label,
            microphone_slot: None,
        };
    }
    let source_label = if metadata.device_name.trim().is_empty() {
        "Mic".to_string()
    } else {
        metadata.device_name
    };
    let device_id = metadata.device_id.trim();
    let source_key = match metadata.microphone_slot {
        Some(slot) => microphone_source_key(device_id, slot, capture_microphones),
        None if device_id.is_empty() => "microphone".to_string(),
        None => format!("microphone:{device_id}"),
    };
    CaptureSourceIdentity {
        source_key,
        source_label,
        microphone_slot: metadata.microphone_slot,
    }
}

fn apply_launch_at_login_action(
    app: &AppHandle,
    action: LaunchAtLoginAction,
) -> Result<(), String> {
    match action {
        LaunchAtLoginAction::Enable => apply_launch_at_login_preference(app, true),
        LaunchAtLoginAction::Disable => apply_launch_at_login_preference(app, false),
        LaunchAtLoginAction::Unchanged => Ok(()),
    }
}

/// Spawn the microphone-input recovery watchdog. The watchdog runs for the
/// lifetime of the process: every [`MIC_RECOVERY_TICK_INTERVAL`] it polls the
/// backend for a [`MicHealthAction`] and orchestrates a capture restart (or
/// fallback to the system default device) when the stream is wedged.
fn spawn_mic_recovery_watchdog(
    app: AppHandle,
    backend_state: BackendState,
    transcription_state: AutoTranscriptionState,
) {
    thread::spawn(move || {
        loop {
            thread::sleep(MIC_RECOVERY_TICK_INTERVAL);
            // An update stopped Capture input on purpose, or an abandoned one
            // is reopening it; recovery would only race it.
            if RESTART_GATE.is_capture_suspended() || RESTART_GATE.is_capture_restore_pending() {
                continue;
            }
            let (live_running, runtime_error) = match app.try_state::<LiveCaptureState>() {
                Some(state) => match state.lock() {
                    Ok(live) => live
                        .diagnostic(MicrophoneSlot::Primary)
                        .map(|diagnostic| (diagnostic.running, diagnostic.runtime_error))
                        .unwrap_or((false, None)),
                    Err(_) => continue,
                },
                None => continue,
            };
            let secondary_config = backend_state
                .lock()
                .ok()
                .and_then(|backend| backend.secondary_microphone_to_recover());
            if let Some(configured) = secondary_config {
                let secondary_healthy = app
                    .try_state::<LiveCaptureState>()
                    .and_then(|state| {
                        state
                            .lock()
                            .ok()
                            .and_then(|live| live.diagnostic(MicrophoneSlot::Secondary))
                    })
                    .is_some_and(|diagnostic| {
                        diagnostic.running && diagnostic.runtime_error.is_none()
                    });
                if !secondary_healthy && let Some(state) = app.try_state::<LiveCaptureState>() {
                    let _ = stop_live_capture_slot_runtime(
                        &backend_state,
                        state.inner(),
                        MicrophoneSlot::Secondary,
                    );
                    if let Err(error) = start_live_capture_slot_runtime(
                        &app,
                        &backend_state,
                        state.inner(),
                        transcription_state.clone(),
                        MicrophoneSlot::Secondary,
                        configured,
                    ) && let Ok(mut backend) = backend_state.lock()
                    {
                        backend.set_microphone_slot_warning(
                            MicrophoneSlot::Secondary,
                            format!(
                                "Secondary microphone disconnected; waiting for the same device: {error}"
                            ),
                        );
                    }
                }
            }
            // Decide whether this tick should do anything at all. We act when
            // the stream is running (normal heartbeat/silence watching) OR
            // when no stream is running but the user still wants recording
            // AND the backend is mid-recovery from a previous start failure.
            let (should_evaluate, recovery_pending) = match backend_state.lock() {
                Ok(backend) => (
                    backend.live_capture_should_run() || live_running,
                    backend.mic_recovery_pending(),
                ),
                Err(_) => continue,
            };
            if !live_running && !recovery_pending {
                continue;
            }
            if !should_evaluate {
                continue;
            }
            // If cpal explicitly told us the stream broke, latch that as a
            // pending recovery so the same tick fires an action immediately —
            // no need to wait for heartbeat/silence thresholds.
            if let Some(error) = runtime_error
                && let Ok(mut backend) = backend_state.lock()
            {
                backend.notify_stream_error(format!("audio stream error: {error}"));
            }
            let action = match backend_state.lock() {
                Ok(mut backend) => backend.evaluate_microphone_health(),
                Err(_) => continue,
            };
            // Surface a UI warning once the watchdog has been escalating
            // without recovery long enough that the user is likely to
            // benefit from intervention (Refresh / change priority).
            // Static text — the warning key on the frontend hashes the
            // content, and we want it stable across ticks so a dismiss
            // sticks until conditions change.
            if let Ok(mut backend) = backend_state.lock() {
                let escalations = backend.mic_escalations_since_first_frame();
                if escalations >= MIC_WEDGE_WARNING_THRESHOLD {
                    backend.set_microphone_warning(
                        "Microphone has not produced audio after several recovery attempts. \
                         Try Refresh or change the microphone priority.",
                    );
                }
            }
            let Some(action) = action else {
                continue;
            };
            apply_mic_recovery_action(&app, &backend_state, &transcription_state, action);
        }
    });
}

fn apply_mic_recovery_action(
    app: &AppHandle,
    backend_state: &BackendState,
    transcription_state: &AutoTranscriptionState,
    action: MicHealthAction,
) {
    let live_state = match app.try_state::<LiveCaptureState>() {
        Some(state) => state,
        None => return,
    };
    match action {
        MicHealthAction::SwitchTo { device_id, reason } => {
            log_event!("[mic-watchdog] restarting primary {device_id}: {reason}");
            if let Err(error) = stop_live_capture_slot_runtime(
                backend_state,
                live_state.inner(),
                MicrophoneSlot::Primary,
            ) {
                log_error!("[mic-watchdog] stop primary before restart failed: {error}");
            }
            // CoreAudio frequently retains wedged state for ~tens of ms
            // after a device is released. A brief settling delay before
            // reopening avoids handing us back the same wedged stream.
            thread::sleep(MIC_RECOVERY_SETTLING_DELAY);
            let configured = backend_state
                .lock()
                .ok()
                .and_then(|backend| backend.settings().capture_microphones.first().cloned());
            let restart = configured
                .ok_or_else(|| "Primary microphone is not configured".to_string())
                .and_then(|entry| {
                    start_live_capture_slot_runtime(
                        app,
                        backend_state,
                        live_state.inner(),
                        transcription_state.clone(),
                        MicrophoneSlot::Primary,
                        entry,
                    )
                });
            if let Err(error) = restart {
                log_error!("[mic-watchdog] primary restart failed: {error}");
                if let Ok(mut backend) = backend_state.lock() {
                    backend.capture_slot_start_failed(
                        MicrophoneSlot::Primary,
                        format!(
                            "Primary microphone recovery failed: {error}. Try Refresh or reconnect the same device."
                        ),
                    );
                }
            }
        }
    }
}

fn apply_live_capture_runtime_action(
    app: &AppHandle,
    backend_state: &BackendState,
    live_state: &LiveCaptureState,
    transcription_state: AutoTranscriptionState,
    action: LiveCaptureRuntimeAction,
) -> Result<(), String> {
    match action {
        LiveCaptureRuntimeAction::Start => {
            start_live_capture_runtime(app, backend_state, live_state, transcription_state)
                .map_err(|error| error.to_string())?;
            Ok(())
        }
        LiveCaptureRuntimeAction::Stop => {
            stop_live_capture_runtime(app, backend_state, live_state)?;
            Ok(())
        }
        LiveCaptureRuntimeAction::Restart => {
            stop_live_capture_runtime(app, backend_state, live_state)?;
            start_live_capture_runtime(app, backend_state, live_state, transcription_state)
                .map_err(|error| error.to_string())?;
            Ok(())
        }
        LiveCaptureRuntimeAction::Reconcile => {
            start_live_capture_runtime(app, backend_state, live_state, transcription_state)
                .map_err(|error| error.to_string())?;
            Ok(())
        }
        LiveCaptureRuntimeAction::Unchanged => Ok(()),
    }
}

fn launch_auto_start_retry_delay_secs(settings: &AppSettings) -> &'static [u64] {
    if live_capture_should_start_on_launch(settings) {
        &LAUNCH_AUTO_START_RETRY_DELAY_SECS
    } else {
        &[]
    }
}

fn normalize_recent_transcript_limit(limit: Option<usize>) -> usize {
    limit
        .unwrap_or(DEFAULT_RECENT_TRANSCRIPT_LIMIT)
        .min(MAX_RECENT_TRANSCRIPT_LIMIT)
}

#[cfg(any(target_os = "macos", windows, target_os = "linux"))]
fn apply_launch_at_login_preference(app: &AppHandle, enabled: bool) -> Result<(), String> {
    use tauri_plugin_autostart::ManagerExt;

    let autostart = app.autolaunch();
    if enabled {
        autostart.enable()
    } else {
        autostart.disable()
    }
    .map_err(|error| error.to_string())
}

#[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
fn apply_launch_at_login_preference(_app: &AppHandle, _enabled: bool) -> Result<(), String> {
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DockIconRuntimeMode {
    Visible,
    Hidden,
}

fn dock_icon_runtime_mode(settings: &AppSettings) -> DockIconRuntimeMode {
    if settings.show_dock_icon {
        DockIconRuntimeMode::Visible
    } else {
        DockIconRuntimeMode::Hidden
    }
}

/// WakeNote starts in the menu bar, unless its icon is hidden or the welcome
/// tour is still to be seen.
fn settings_window_should_open_on_launch(settings: &AppSettings) -> bool {
    !settings.show_tray_icon || !settings.permission_onboarding_seen
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AppMenuAction {
    HideSettingsWindow,
    IntentionalQuit,
    Zoom(InterfaceZoomStep),
    Noop,
}

fn app_menu_action(menu_id: &str) -> AppMenuAction {
    match menu_id {
        CLOSE_SETTINGS_WINDOW_MENU_ID => AppMenuAction::HideSettingsWindow,
        "quit" => AppMenuAction::IntentionalQuit,
        ZOOM_IN_MENU_ID => AppMenuAction::Zoom(InterfaceZoomStep::Larger),
        ZOOM_OUT_MENU_ID => AppMenuAction::Zoom(InterfaceZoomStep::Smaller),
        ACTUAL_SIZE_MENU_ID => AppMenuAction::Zoom(InterfaceZoomStep::Actual),
        _ => AppMenuAction::Noop,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ExitRequestDecision {
    Allow,
    Prevent,
}

fn exit_request_decision(
    code: Option<i32>,
    show_tray_icon: bool,
    runtime_active: bool,
    intentional_quit: bool,
) -> ExitRequestDecision {
    if code.is_some() || intentional_quit || !show_tray_icon || !runtime_active {
        ExitRequestDecision::Allow
    } else {
        ExitRequestDecision::Prevent
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SettingsWindowRequest {
    Show { show_dock_icon: bool },
}

fn settings_window_request_for_reopen(settings: Option<&AppSettings>) -> SettingsWindowRequest {
    SettingsWindowRequest::Show {
        show_dock_icon: settings
            .map(|settings| settings.show_dock_icon)
            .unwrap_or(true),
    }
}

fn settings_window_request_from_app(app: &AppHandle) -> SettingsWindowRequest {
    let settings = app
        .try_state::<BackendState>()
        .and_then(|state| state.lock().ok().map(|backend| backend.settings()));
    settings_window_request_for_reopen(settings.as_ref())
}

fn handle_app_menu_event(app: &AppHandle, menu_id: &str) {
    match app_menu_action(menu_id) {
        AppMenuAction::HideSettingsWindow => {
            if let Err(error) = hide_settings_window(app) {
                log_error!("[window] failed to close settings window: {error}");
            }
        }
        AppMenuAction::IntentionalQuit => {
            mark_intentional_quit(app, "app menu");
            app.exit(0);
        }
        AppMenuAction::Zoom(step) => step_interface_zoom(app, step),
        AppMenuAction::Noop => {}
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum InterfaceZoomStep {
    Larger,
    Smaller,
    Actual,
}

/// The chosen size, kept here so a resize reads it without the settings lock.
static INTERFACE_ZOOM: AtomicU16 = AtomicU16::new(100);

/// The largest percentage at which a window this wide still shows whole rows.
fn widest_interface_zoom(window_width: f64) -> u16 {
    ((window_width / MAIN_WINDOW_NARROWEST_PAGE * 100.0) as u16).clamp(100, INTERFACE_ZOOM_MAX)
}

fn main_window_widest_zoom(window: &tauri::WebviewWindow) -> tauri::Result<u16> {
    let width = window.inner_size()?.to_logical::<f64>(window.scale_factor()?);
    Ok(widest_interface_zoom(width.width))
}

/// Shows the main window at the chosen size, or at the largest one that fits.
fn apply_interface_zoom(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return;
    };
    let chosen = INTERFACE_ZOOM.load(Ordering::Relaxed);
    if let Err(error) = main_window_widest_zoom(&window).and_then(|widest| {
        let scale = f64::from(chosen.clamp(INTERFACE_ZOOM_MIN, widest)) / 100.0;
        show_main_window_at(&window, scale)
    }) {
        log_error!("[window] could not change the text size: {error}");
    }
}

/// The zoom of WebKit never draws text below 9 points, while everything around
/// it goes on shrinking. Below the actual size the whole view is scaled instead.
#[cfg(target_os = "macos")]
fn show_main_window_at(window: &tauri::WebviewWindow, scale: f64) -> tauri::Result<()> {
    use objc2::{msg_send, runtime::AnyObject, sel};

    window.with_webview(move |webview| {
        // `_WKLayoutModeViewSize` and `_WKLayoutModeDynamicSizeComputedFromViewScale`.
        let layout_mode: usize = if scale < 1.0 { 2 } else { 0 };
        // SAFETY: tauri hands over its live WKWebView on the main thread. The two
        // private setters are called only where they exist, with the types WebKit
        // declares: NSUInteger and CGFloat.
        unsafe {
            let webview = &*webview.inner().cast::<AnyObject>();
            let scales: bool = msg_send![webview, respondsToSelector: sel!(_setViewScale:)];
            let lays_out: bool = msg_send![webview, respondsToSelector: sel!(_setLayoutMode:)];
            let (zoom, view_scale) = if scales && lays_out {
                (scale.max(1.0), scale.min(1.0))
            } else {
                (scale, 1.0)
            };
            let _: () = msg_send![webview, setPageZoom: zoom];
            if scales && lays_out {
                let _: () = msg_send![webview, _setLayoutMode: layout_mode];
                let _: () = msg_send![webview, _setViewScale: view_scale];
            }
        }
    })
}

#[cfg(not(target_os = "macos"))]
fn show_main_window_at(window: &tauri::WebviewWindow, scale: f64) -> tauri::Result<()> {
    window.set_zoom(scale)
}

fn step_interface_zoom(app: &AppHandle, step: InterfaceZoomStep) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return;
    };
    let widest = main_window_widest_zoom(&window).unwrap_or(100);
    patch_from_tray(app, |settings| SettingsPatch {
        interface_zoom: Some(match step {
            InterfaceZoomStep::Larger => {
                stepped_interface_zoom(settings.interface_zoom, widest, true)
            }
            InterfaceZoomStep::Smaller => {
                stepped_interface_zoom(settings.interface_zoom, widest, false)
            }
            InterfaceZoomStep::Actual => 100,
        }),
        ..SettingsPatch::default()
    });
}

/// ⌘= without Shift, which the menu's ⌘+ does not take.
#[tauri::command]
fn zoom_in(app: AppHandle) {
    step_interface_zoom(&app, InterfaceZoomStep::Larger);
}

/// Save whatever is being recorded. Quit from the menu bar, ⌘Q, the Dock and
/// logout share only `RunEvent::Exit`; ⌘Q and logout never ask first.
fn finish_recordings_before_exit(app: &AppHandle) {
    finalize_manual_meeting_before_exit(app);
    if let Err(error) = save_dictation_before_exit(app) {
        log_error!("[dictation] could not save the recording before exit: {error}");
    }
    DictationSave::wait_for_all(Duration::from_secs(10));
    if let Some(state) = app.try_state::<LiveCaptureState>()
        && let Ok(mut live_capture) = state.lock()
    {
        live_capture.stop_all();
    }
    if let Some(state) = app.try_state::<SystemCaptureState>()
        && let Ok(mut system_capture) = state.lock()
    {
        *system_capture = None;
    }
    let Some(state) = app.try_state::<BackendState>() else {
        return;
    };
    let Ok(mut backend) = state.lock() else {
        return;
    };
    for result in [
        backend.stop_capture_session(),
        backend.stop_system_capture_session(),
    ] {
        if let Err(error) = result {
            log_error!("[wakenote] WARN could not save a recording before exit: {error}");
        }
    }
}

/// Keeps a dictation that quitting cuts off. Its text appears in Transcripts
/// after the next launch and is never typed.
fn save_dictation_before_exit(app: &AppHandle) -> Result<(), String> {
    let (Some(dictation), Some(backend)) = (
        app.try_state::<DictationState>(),
        app.try_state::<BackendState>(),
    ) else {
        return Ok(());
    };
    let capture = {
        let mut dictation = dictation.lock().map_err(|error| error.to_string())?;
        dictation
            .current_operation_id()
            .and_then(|operation_id| dictation.stop_if_recording(operation_id))
    };
    let Some(capture) = capture.transpose()? else {
        return Ok(());
    };
    let recording = &capture.recording;
    if prepare_dictation_audio(&recording.samples, recording.sample_rate)?.is_none() {
        return Ok(());
    }
    let chunk =
        archive_dictation_recording(recording, &capture.settings, env!("CARGO_PKG_VERSION"))?;
    backend
        .lock()
        .map_err(|error| error.to_string())?
        .enqueue_audio_file(
            chunk.audio_path,
            Some(capture.settings.effective_dictation_model().to_string()),
        );
    Ok(())
}

fn finalize_manual_meeting_before_exit(app: &AppHandle) {
    let Some(state) = app.try_state::<ManualMeetingRecordingState>() else {
        return;
    };
    let state = state.inner().clone();
    let generation = state
        .lock()
        .ok()
        .and_then(|runtime| runtime.session.as_ref().map(|session| session.generation));
    let Some(generation) = generation else {
        return;
    };
    if let Err(error) = finalize_manual_meeting_recording(
        app,
        &state,
        generation,
        ManualMeetingStopReason::ApplicationQuit,
    ) {
        log_error!("[wakenote] WARN could not finalize Meeting Mode before exit: {error}");
    }
}

fn mark_intentional_quit(app: &AppHandle, reason: &'static str) {
    if let Some(state) = app.try_state::<IntentionalQuitState>() {
        state.store(true, Ordering::SeqCst);
    }
    debug_log::event(format!("[app] quit requested reason={reason}"));
}

fn hide_settings_window(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL)
        && main_window_close_action(window.label()) == MainWindowCloseAction::HideToTray
    {
        window.hide()?;
    }
    Ok(())
}

fn schedule_settings_window_for_reopen(app: &AppHandle, reason: &'static str) {
    let app_handle = app.clone();
    if let Err(error) = app.run_on_main_thread(move || {
        if let Err(error) = open_settings_window_for_reopen(&app_handle) {
            log_error!("[window] failed to open settings window on {reason}: {error}");
        }
    }) {
        log_error!("[window] failed to schedule settings window on {reason}: {error}");
    }
}

fn open_settings_window_for_reopen(app: &AppHandle) -> tauri::Result<()> {
    match settings_window_request_from_app(app) {
        SettingsWindowRequest::Show { show_dock_icon } => {
            ensure_main_window_visible(app, show_dock_icon)
        }
    }
}

fn prepare_main_window_for_launch(
    app: &AppHandle,
    settings: &AppSettings,
    show_dock_icon: bool,
) -> tauri::Result<()> {
    if settings_window_should_open_on_launch(settings) {
        ensure_main_window_visible(app, show_dock_icon)?;
    } else {
        apply_dock_icon_visibility(app, show_dock_icon)?;
        if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
            window.hide()?;
        }
        apply_interface_zoom(app);
    }
    Ok(())
}

fn apply_dock_icon_visibility(app: &AppHandle, show_dock_icon: bool) -> tauri::Result<()> {
    #[cfg(target_os = "macos")]
    {
        let mode = if show_dock_icon {
            tauri::ActivationPolicy::Regular
        } else {
            tauri::ActivationPolicy::Accessory
        };
        // The policy hides the Dock icon by itself. `set_dock_visibility` also
        // makes every window ignore Hide (Command-H), and never undoes it.
        app.set_activation_policy(mode)?;
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, show_dock_icon);
    }

    Ok(())
}

fn ensure_main_window_visible(app: &AppHandle, show_dock_icon: bool) -> tauri::Result<()> {
    #[cfg(target_os = "macos")]
    {
        apply_dock_icon_visibility(app, show_dock_icon)?;
        app.show()?;
    }
    #[cfg(not(target_os = "macos"))]
    let _ = show_dock_icon;

    let window = if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        window
    } else {
        // Reuse the configured window so a recreated one keeps its title bar.
        let config = app
            .config()
            .app
            .windows
            .iter()
            .find(|window| window.label == MAIN_WINDOW_LABEL)
            .cloned()
            .unwrap_or_default();
        tauri::WebviewWindowBuilder::from_config(app, &config)?
            .visible(true)
            .focused(true)
            .build()?
    };

    window.set_min_size(Some(LogicalSize::new(
        MAIN_WINDOW_MIN_WIDTH,
        MAIN_WINDOW_MIN_HEIGHT,
    )))?;
    if window.is_minimized().unwrap_or(false) {
        window.unminimize()?;
    }
    apply_interface_zoom(app);
    window.show()?;
    let size = window.inner_size()?;
    if main_window_needs_size_restore(size.width, size.height) {
        window.set_size(LogicalSize::new(MAIN_WINDOW_WIDTH, MAIN_WINDOW_HEIGHT))?;
        if let Err(error) = window.center() {
            log_error!("[window] failed to center settings window: {error}");
        }
    }
    if let Err(error) = window.set_focus() {
        log_error!("[window] failed to focus settings window: {error}");
    }
    Ok(())
}

fn main_window_needs_size_restore(width: u32, height: u32) -> bool {
    width < MAIN_WINDOW_MIN_WIDTH as u32 || height < MAIN_WINDOW_MIN_HEIGHT as u32
}

fn show_app_menu(app: &AppHandle, language: Language) {
    if let Err(error) = build_app_menu(app, language).and_then(|menu| app.set_menu(menu)) {
        log_error!("[menu] could not change the language: {error}");
    }
}

/// `None` keeps the English text that comes with a standard item. The Korean
/// ones are those of other Mac apps.
fn build_app_menu(app: &AppHandle, language: Language) -> tauri::Result<Menu<Wry>> {
    let standard = |korean| language.pick([None, Some(korean)]);
    let pkg_info = app.package_info();
    let config = app.config();
    let about_metadata = AboutMetadata {
        name: Some(pkg_info.name.clone()),
        version: Some(pkg_info.version.to_string()),
        copyright: config.bundle.copyright.clone(),
        authors: config
            .bundle
            .publisher
            .clone()
            .map(|publisher| vec![publisher]),
        ..Default::default()
    };
    let close_window = MenuItem::with_id(
        app,
        CLOSE_SETTINGS_WINDOW_MENU_ID,
        language.pick(["Close Window", "윈도우 닫기"]),
        true,
        Some("CmdOrCtrl+W"),
    )?;
    let file_menu = Submenu::with_items(
        app,
        language.pick(["File", "파일"]),
        true,
        &[
            &close_window,
            #[cfg(not(target_os = "macos"))]
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;
    let window_menu = Submenu::with_id_and_items(
        app,
        WINDOW_SUBMENU_ID,
        language.pick(["Window", "윈도우"]),
        true,
        &[
            &PredefinedMenuItem::minimize(app, standard("최소화"))?,
            &PredefinedMenuItem::maximize(app, standard("확대/축소"))?,
        ],
    )?;
    let help_menu = Submenu::with_id_and_items(
        app,
        HELP_SUBMENU_ID,
        language.pick(["Help", "도움말"]),
        true,
        &[
            #[cfg(not(target_os = "macos"))]
            &PredefinedMenuItem::about(app, None, Some(about_metadata))?,
        ],
    )?;

    Menu::with_items(
        app,
        &[
            #[cfg(target_os = "macos")]
            &Submenu::with_items(
                app,
                pkg_info.name.clone(),
                true,
                &[
                    &PredefinedMenuItem::about(
                        app,
                        standard("WakeNote에 관하여"),
                        Some(about_metadata),
                    )?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::services(app, standard("서비스"))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::hide(app, standard("WakeNote 가리기"))?,
                    &PredefinedMenuItem::hide_others(app, standard("기타 가리기"))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::quit(app, standard("WakeNote 종료"))?,
                ],
            )?,
            &file_menu,
            &Submenu::with_items(
                app,
                language.pick(["Edit", "편집"]),
                true,
                &[
                    &PredefinedMenuItem::undo(app, standard("실행 취소"))?,
                    &PredefinedMenuItem::redo(app, standard("실행 복귀"))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::cut(app, standard("오려두기"))?,
                    &PredefinedMenuItem::copy(app, standard("복사하기"))?,
                    &PredefinedMenuItem::paste(app, standard("붙여넣기"))?,
                    &PredefinedMenuItem::select_all(app, standard("전체 선택"))?,
                ],
            )?,
            #[cfg(target_os = "macos")]
            &Submenu::with_items(
                app,
                language.pick(["View", "보기"]),
                true,
                &[
                    &MenuItem::with_id(
                        app,
                        ACTUAL_SIZE_MENU_ID,
                        language.pick(["Actual Size", "실제 크기"]),
                        true,
                        Some("CmdOrCtrl+0"),
                    )?,
                    // The keypad code is what draws and matches a plain "+".
                    &MenuItem::with_id(
                        app,
                        ZOOM_IN_MENU_ID,
                        language.pick(["Zoom In", "확대"]),
                        true,
                        Some("CmdOrCtrl+NumpadAdd"),
                    )?,
                    &MenuItem::with_id(
                        app,
                        ZOOM_OUT_MENU_ID,
                        language.pick(["Zoom Out", "축소"]),
                        true,
                        Some("CmdOrCtrl+-"),
                    )?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::fullscreen(app, standard("전체 화면 시작"))?,
                ],
            )?,
            &window_menu,
            &help_menu,
        ],
    )
}

/// Read-only commands the UI polls (the level meter runs every 100 ms);
/// logging each call would bury the events worth reading.
fn is_polled_query_command(command: &str) -> bool {
    matches!(
        command,
        "app_status"
            | "chat_endpoint_status"
            | "custom_endpoint_status"
            | "dictionary_file_status"
            | "get_settings"
            | "get_live_webhook_stats"
            | "list_microphones"
            | "list_models"
            | "list_webhook_history"
            | "live_status"
            | "log_frontend_error"
            | "manual_meeting_recording_status"
            | "microphone_input_levels"
            | "openai_key_status"
            | "openrouter_key_status"
            | "permission_snapshot"
            | "pressed_modifier_shortcut"
            | "queue_snapshot"
            | "soniox_key_status"
            | "update_install_readiness"
    )
}

fn with_command_logging<R: tauri::Runtime>(
    handler: impl Fn(tauri::ipc::Invoke<R>) -> bool + Send + Sync + 'static,
) -> impl Fn(tauri::ipc::Invoke<R>) -> bool + Send + Sync + 'static {
    move |invoke| {
        let command = invoke.message.command();
        if debug_log::enabled() && !is_polled_query_command(command) {
            debug_log::event(format!("[command] {command}"));
        }
        handler(invoke)
    }
}

/// Receives errors the UI surfaced or failed to handle.
#[tauri::command]
fn log_frontend_error(message: String) {
    const MAX_MESSAGE_CHARS: usize = 8_000;
    let message: String = message.chars().take(MAX_MESSAGE_CHARS).collect();
    debug_log::error(format!("[frontend] {message}"));
}

fn main() {
    let default_panic_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        debug_log::record_panic(info);
        default_panic_hook(info);
    }));

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            schedule_settings_window_for_reopen(app, "single-instance launch");
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init());

    #[cfg(target_os = "macos")]
    let builder = builder.plugin(tauri_nspanel::init());

    builder
        .menu(|app| build_app_menu(app, Language::of_system()))
        .on_menu_event(|app, event| {
            handle_app_menu_event(app, event.id().as_ref());
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && main_window_close_action(window.label()) == MainWindowCloseAction::HideToTray
            {
                api.prevent_close();
                let _ = window.hide();
            }
            if let tauri::WindowEvent::Resized(_) = event
                && window.label() == MAIN_WINDOW_LABEL
                && INTERFACE_ZOOM.load(Ordering::Relaxed) > 100
            {
                apply_interface_zoom(window.app_handle());
            }
            if matches!(event, tauri::WindowEvent::Focused(_)) {
                refresh_dictation_cancel_keys(window.app_handle());
            }
        })
        .setup(|app| {
            #[cfg(any(target_os = "macos", windows, target_os = "linux"))]
            app.handle().plugin(tauri_plugin_autostart::init(
                tauri_plugin_autostart::MacosLauncher::LaunchAgent,
                None,
            ))?;

            let app_data_dir = app.path().app_data_dir()?;
            let mut backend =
                AppBackend::load_from_dir(&app_data_dir).unwrap_or_default();
            let (dictionary_store, dictionary_startup_outcome) = initialize_dictionary_file(
                &mut backend,
                app_data_dir.join("dictionary.txt"),
            );
            let initial_settings_for_runtime = backend.settings();
            INTERFACE_ZOOM.store(
                initial_settings_for_runtime.interface_zoom,
                Ordering::Relaxed,
            );
            let language = Language::from(initial_settings_for_runtime.app_language);
            if language != Language::of_system() {
                show_app_menu(app.handle(), language);
            }
            let initial_dock_mode = dock_icon_runtime_mode(&initial_settings_for_runtime);
            let show_dock_icon = initial_dock_mode == DockIconRuntimeMode::Visible;
            prepare_main_window_for_launch(
                app.handle(),
                &initial_settings_for_runtime,
                show_dock_icon,
            )?;
            let backend_state = Arc::new(Mutex::new(backend));
            let dictionary_state: DictionaryFileState =
                Arc::new(Mutex::new(dictionary_store));
            let transcription_state = Arc::new(AtomicBool::new(false));
            let live_transcriber_state: LiveTranscriberState = Arc::new(Mutex::new(None));
            let overlay_caption_state: OverlayCaptionState =
                Arc::new(Mutex::new(OverlayCaptionRuntime::default()));
            let subtitle_preview_state: SubtitlePreviewState = Arc::new(AtomicU64::new(0));
            let intentional_quit_state: IntentionalQuitState = Arc::new(AtomicBool::new(false));
            let system_capture_state: SystemCaptureState = Arc::new(Mutex::new(None));
            let source_capture_lifecycle_state: SourceCaptureLifecycleState =
                Arc::new(Mutex::new(SourceCaptureLifecycle::Idle));
            let detected_source_state: DetectedSourceState = Arc::new(Mutex::new(None));
            let source_capture_pause_state: SourceCapturePauseState =
                Arc::new(Mutex::new(HashSet::new()));
            let source_meeting_microphone_lease_state: SourceMeetingMicrophoneLeaseState =
                Arc::new(Mutex::new(None));
            let meeting_state: MeetingState = Arc::new(Mutex::new(MeetingRuntime::default()));
            let manual_meeting_recording_state: ManualMeetingRecordingState =
                Arc::new(Mutex::new(ManualMeetingRecordingRuntime::default()));
            let transcription_cost_state: TranscriptionCostState = Arc::new(Mutex::new(
                TranscriptionCostLedger::load(ledger_path(&app_data_dir)),
            ));
            let llm_run_state: LlmRunState =
                Arc::new(Mutex::new(LlmRunRuntime::default()));
            let microphone_level_state: MicrophoneLevelState = Arc::new(
                MicrophoneLevelService::new(PlatformVolumeBackend::new()),
            );
            let voice_leveling_policy = VoiceLevelingPolicy::new(
                initial_settings_for_runtime.voice_auto_level_enabled,
            );
            let input_monitor_state: InputMonitorState =
                Arc::new(Mutex::new(InputMonitorRuntime::new()));
            let dictation_state: DictationState =
                Arc::new(Mutex::new(DictationRuntime::default()));
            let modifier_shortcut_state: ModifierShortcutState =
                Arc::new(Mutex::new(DictationModifierShortcuts::default()));
            let dictation_shortcut_dispatcher =
                spawn_dictation_shortcut_worker(app.handle().clone())?;
            let live_webhook = Arc::new(WebhookService::new(
                initial_settings_for_runtime.live_transcription_webhook.clone(),
                app_data_dir.join("webhook-history.sqlite3"),
            ));
            if let Ok(mut backend) = backend_state.lock() {
                backend.set_live_webhook(live_webhook.clone());
                backend.attach_diagnostic_log();
            }
            app.manage(live_webhook);
            app.manage(backend_state.clone());
            app.manage(dictionary_state.clone());
            app.manage(transcription_state.clone());
            app.manage(Mutex::new(
                MultiCaptureRuntime::<CpalAudioInput>::default(),
            ));
            app.manage(input_monitor_state);
            app.manage(dictation_state);
            app.manage(dictation_shortcut_dispatcher);
            app.manage(spawn_dictation_cancel_key_worker(app.handle().clone())?);
            app.manage(DictationShortcutSuspension::default());
            app.manage(modifier_shortcut_state.clone());
            app.manage(live_transcriber_state.clone());
            app.manage(AutoTypeState::default());
            app.manage(TextTransformJobs::default());
            app.manage(SubtitleTranslationState::default());
            app.manage(overlay_caption_state);
            app.manage(subtitle_preview_state);
            app.manage(intentional_quit_state);
            app.manage(system_capture_state.clone());
            app.manage(source_capture_lifecycle_state.clone());
            app.manage(detected_source_state.clone());
            app.manage(source_capture_pause_state.clone());
            app.manage(source_meeting_microphone_lease_state);
            app.manage(meeting_state.clone());
            app.manage(manual_meeting_recording_state);
            app.manage(transcription_cost_state);
            app.manage(llm_run_state);
            app.manage(microphone_level_state.clone());
            app.manage(voice_leveling_policy);
            spawn_microphone_input_level_observer(
                app.handle().clone(),
                backend_state.clone(),
                microphone_level_state,
            );

            if let Ok(store) = dictionary_state.lock() {
                emit_dictionary_outcome(
                    app.handle(),
                    &dictionary_startup_outcome,
                    &store.status(),
                );
            }
            spawn_dictionary_file_watcher(
                app.handle().clone(),
                backend_state.clone(),
                dictionary_state,
            );

            install_modifier_shortcut_monitors(app.handle(), modifier_shortcut_state)?;

            for (shortcut, action) in active_dictation_shortcuts(&initial_settings_for_runtime) {
                if let Err(error) =
                    register_dictation_shortcut(app.handle(), &shortcut, action.clone())
                {
                    log_error!("[dictation] startup registration failed action={action:?}: {error}");
                }
            }

            let startup_recovery_cutoff = chrono::Utc::now();
            spawn_startup_document_recovery(
                app.handle().clone(),
                meeting_state.clone(),
                initial_settings_for_runtime.clone(),
                startup_recovery_cutoff,
            );

            spawn_source_watcher(
                app.handle().clone(),
                backend_state.clone(),
                system_capture_state,
                source_capture_lifecycle_state,
                detected_source_state,
                meeting_state,
                source_capture_pause_state,
                transcription_state.clone(),
            );

            wire_live_transcription(
                app.handle().clone(),
                backend_state.clone(),
                live_transcriber_state.clone(),
            );
            spawn_mic_recovery_watchdog(
                app.handle().clone(),
                backend_state.clone(),
                transcription_state.clone(),
            );
            if let Err(error) = overlay::create_overlay_window(app.handle()) {
                log_error!("[overlay] initial hidden overlay creation failed: {error}");
            }
            maybe_show_debug_overlay_caption_from_env(app.handle());
            let initial = backend_state
                .lock()
                .ok()
                .map(|backend| (backend.settings(), backend.app_status()));
            let (initial_settings, initial_status) = match initial {
                Some((settings, status)) => (Some(settings), Some(status)),
                None => (None, None),
            };
            app.manage(Mutex::new(
                initial_settings
                    .as_ref()
                    .zip(initial_status.as_ref())
                    .map(|(settings, status)| {
                        tray_presentation_snapshot(settings, status, DictationStage::Idle)
                    }),
            ));
            app.manage(TrayLevelTitleState::default());
            let tray_menu_items =
                setup_tray(app, initial_settings.as_ref(), initial_status.as_ref())?;
            if let Some(settings) = initial_settings.as_ref() {
                let _ = apply_launch_at_login_preference(app.handle(), settings.launch_at_login);
            }
            app.manage(tray_menu_items);
            let app_handle_for_initial = app.handle().clone();
            let launch_auto_start_delays = initial_settings
                .as_ref()
                .map(launch_auto_start_retry_delay_secs)
                .unwrap_or(&[])
                .to_vec();
            if !launch_auto_start_delays.is_empty() {
                let app_handle_for_capture = app.handle().clone();
                let backend_state_for_capture = backend_state.clone();
                let transcription_state_for_capture = transcription_state.clone();
                thread::spawn(move || {
                    for delay_secs in launch_auto_start_delays {
                        thread::sleep(Duration::from_secs(delay_secs));
                        let should_start = backend_state_for_capture
                            .lock()
                            .map(|backend| {
                                live_capture_should_start_on_launch(&backend.settings())
                            })
                            .unwrap_or(false);
                        if !should_start {
                            log_event!(
                                "[capture] launch auto-start stopped because settings no longer allow live input"
                            );
                            break;
                        }

                        let live_state = app_handle_for_capture.state::<LiveCaptureState>();
                        match start_live_capture_runtime(
                            &app_handle_for_capture,
                            &backend_state_for_capture,
                            live_state.inner(),
                            transcription_state_for_capture.clone(),
                        ) {
                            Ok(status) => {
                                let settings = backend_state_for_capture
                                    .lock()
                                    .map(|backend| backend.settings())
                                    .ok();
                                if let Some(settings) = settings {
                                    update_tray_presentation(
                                        &app_handle_for_capture,
                                        &settings,
                                        &status,
                                    );
                                }
                                if status.live_input_active {
                                    log_event!("[capture] launch auto-start succeeded");
                                    break;
                                }
                                log_event!(
                                    "[capture] launch auto-start did not activate input; retrying if attempts remain"
                                );
                            }
                            Err(error) => {
                                log_error!(
                                    "[capture] launch auto-start attempt failed: {error}"
                                );
                                if !launch_auto_start_should_retry(&error) {
                                    log_error!(
                                        "[capture] launch auto-start stopped because Microphone permission is unavailable"
                                    );
                                    break;
                                }
                            }
                        }
                    }
                });
            }
            kick_transcription_worker_if_needed(
                app_handle_for_initial,
                backend_state,
                transcription_state,
            );
            Ok(())
        })
        .invoke_handler(with_command_logging(tauri::generate_handler![
            log_frontend_error,
            zoom_in,
            app_updater::check_for_update,
            app_updater::update_install_readiness,
            app_updater::open_update_release,
            app_updater::download_and_install_update,
            enhanced_dictation_event,
            transform_text,
            cancel_text_transform,
            get_settings,
            get_live_webhook_stats,
            list_webhook_history,
            get_webhook_history_detail,
            retry_webhook_history,
            dictionary_file_status,
            open_dictionary_file,
            reload_dictionary_file,
            load_list_visibility,
            set_list_visibility,
            openrouter_key_status,
            save_openrouter_api_key,
            delete_openrouter_api_key,
            openai_key_status,
            save_openai_api_key,
            delete_openai_api_key,
            soniox_key_status,
            save_soniox_api_key,
            delete_soniox_api_key,
            chat_endpoint_status,
            save_chat_endpoint,
            delete_chat_endpoint,
            custom_endpoint_status,
            save_custom_endpoint,
            delete_custom_endpoint,
            overlay_caption_snapshot,
            preview_subtitle,
            debug_show_overlay_caption,
            debug_hide_overlay_caption,
            suspend_dictation_shortcut,
            resume_dictation_shortcut,
            pressed_modifier_shortcut,
            update_settings,
            app_status,
            live_status,
            list_microphones,
            microphone_input_levels,
            set_microphone_input_volume,
            merge_transcript_audio,
            list_models,
            verify_model,
            download_model,
            cancel_model_download,
            delete_model,
            queue_snapshot,
            permission_snapshot,
            request_accessibility_permission,
            open_accessibility_permission_settings,
            request_microphone_permission,
            open_microphone_permission_settings,
            request_screen_recording_permission,
            open_screen_recording_settings,
            open_permission_drag_shelf,
            recent_transcripts,
            recent_dictations,
            copy_last_dictation,
            transcript_days,
            transcripts_for_day,
            search_transcripts,
            export_all_transcript_days,
            export_transcript_day,
            rebuild_transcript_day_index,
            start_llm_report,
            list_llm_report_runs,
            cancel_llm_report,
            retry_llm_report,
            list_llm_report_history,
            load_llm_report_history_detail,
            export_llm_report,
            allow_audio_playback,
            upload_audio_file,
            analyze_audio_waveform,
            enqueue_audio_file,
            enqueue_backlog,
            retry_job,
            regenerate_transcript,
            reprocess_jobs,
            trash_activity_jobs,
            trash_transcripts,
            open_transcript_folder,
            skip_job,
            mark_all_activity_read,
            cancel_current_transcription,
            cancel_activity_job,
            dictation_state,
            cancel_dictation,
            cancel_current_operation,
            reveal_save_folder,
            process_next_transcription,
            transcription_cost_snapshot,
            transcription_cost_details,
            start_live_capture,
            stop_live_capture,
            list_recognized_sources,
            source_capture_status,
            start_source_capture,
            stop_source_capture,
            manual_meeting_recording_status,
            start_manual_meeting_recording,
            stop_manual_meeting_recording,
            list_meetings,
            import_meeting_recording,
            meeting_detail,
            search_meetings,
            rename_meeting,
            name_meeting_speaker,
            trash_meetings,
            start_meeting_transcription,
            cancel_meeting,
            resume_meeting
        ]))
        .build(tauri::generate_context!())
        .expect("failed to build WakeNote")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                finish_recordings_before_exit(app);
                if let Some(service) = app.try_state::<Arc<WebhookService>>() {
                    service.shutdown();
                }
            }
            match event {
                #[cfg(target_os = "macos")]
                tauri::RunEvent::Reopen { .. } => {
                    schedule_settings_window_for_reopen(app, "macOS reopen");
                }
                tauri::RunEvent::ExitRequested { code, api, .. } => {
                    let (settings, mut runtime_active) = app
                        .try_state::<BackendState>()
                        .and_then(|state| {
                            state.lock().ok().map(|backend| {
                                let status = backend.app_status();
                                let runtime_active = status.live_input_active
                                    || status.queue.running_count > 0
                                    || backend.live_capture_should_run();
                                (backend.settings(), runtime_active)
                            })
                        })
                        .unwrap_or_else(|| (AppSettings::default(), false));
                    let manual_meeting_active = app
                        .try_state::<ManualMeetingRecordingState>()
                        .and_then(|state| {
                            state
                                .lock()
                                .ok()
                                .map(|runtime| runtime.session.is_some())
                        })
                        .unwrap_or(false);
                    runtime_active |= manual_meeting_active;
                    let show_tray_icon = settings
                        .show_tray_icon;
                    let intentional_quit = app
                        .try_state::<IntentionalQuitState>()
                        .map(|state| state.load(Ordering::SeqCst))
                        .unwrap_or(false);
                    let decision =
                        exit_request_decision(code, show_tray_icon, runtime_active, intentional_quit);
                    debug_log::event(format!(
                            "[app] exit_requested code={code:?} show_tray_icon={show_tray_icon} runtime_active={runtime_active} intentional_quit={intentional_quit} decision={decision:?}"
                        ));
                    if matches!(decision, ExitRequestDecision::Prevent) {
                        api.prevent_exit();
                    }
                }
                // whisper.cpp's GGML Metal backend aborts inside its
                // static destructor (`ggml_metal_rsets_free` -> `ggml_abort`)
                // when the process tears down via libc `exit()` ->
                // `__cxa_finalize`. The Metal device is already gone by then,
                // so the cleanup trips an internal assertion and SIGABRTs on
                // every quit that ran a transcription. Bypass the C++ static
                // destructors entirely with `_exit`: the kernel reclaims the
                // GPU resources anyway, and all durable state (settings,
                // transcription queue) is already persisted on write.
                #[cfg(target_os = "macos")]
                tauri::RunEvent::Exit => {
                    debug_log::event("[app] exit");
                    debug_log::flush(Duration::from_millis(500));
                    unsafe { libc::_exit(0) };
                }
                _ => {}
            }
        });
}

const TRAY_OUTPUT_MODE_PREFIX: &str = "output-mode:";

/// Fills in the texts and check marks with `apply_tray_menu`.
fn build_tray_menu(app: &tauri::AppHandle) -> tauri::Result<(Menu<Wry>, TrayMenuItems)> {
    let info = || MenuItem::new(app, "", false, None::<&str>);
    let toggle = |id: &str| CheckMenuItem::with_id(app, id, "", true, false, None::<&str>);
    let action =
        |id: &str, accelerator: Option<&str>| MenuItem::with_id(app, id, "", true, accelerator);
    let items = TrayMenuItems {
        shown: Mutex::default(),
        status: info()?,
        recording: toggle("toggle-recording")?,
        transcription: toggle("toggle-transcription")?,
        subtitles: toggle("toggle-subtitles")?,
        auto_type: toggle("toggle-auto-type")?,
        dictation: toggle("toggle-dictation")?,
        output_mode: Submenu::new(app, "", true)?,
        dictation_translation: toggle("toggle-dictation-translation")?,
        microphone: info()?,
        model: info()?,
        threshold: info()?,
        pause: action("pause-all", None)?,
        cancel: action("cancel-current-operation", None)?,
        open: action("open-window", None)?,
        copy_dictation: action("copy-last-dictation", None)?,
        reveal_save_folder: action("reveal-save-folder", None)?,
        quit: action("quit", Some("CmdOrCtrl+Q"))?,
    };
    let separator = || PredefinedMenuItem::separator(app);
    let menu = Menu::with_items(
        app,
        &[
            &items.status,
            &items.open,
            &separator()?,
            &items.recording,
            &items.transcription,
            &items.subtitles,
            &items.auto_type,
            &items.dictation,
            &separator()?,
            &items.output_mode,
            &items.dictation_translation,
            &items.copy_dictation,
            &separator()?,
            &items.microphone,
            &items.model,
            &items.threshold,
            &separator()?,
            &items.pause,
            &items.cancel,
            &separator()?,
            &items.reveal_save_folder,
            &items.quit,
        ],
    )?;
    Ok((menu, items))
}

/// Menus read a single `&` as the mark of a mnemonic and drop it.
fn menu_text(text: &str) -> String {
    text.replace('&', "&&")
}

/// Appends an item with its shortcut, or without one when it uses a key that
/// menus cannot show, which only settings edited by hand can name.
fn append_with_shortcut<T: tauri::menu::IsMenuItem<Wry>>(
    menu: &Submenu<Wry>,
    shortcut: Option<&str>,
    item: impl Fn(Option<&str>) -> tauri::Result<T>,
) -> tauri::Result<()> {
    item(shortcut)
        .and_then(|item| menu.append(&item))
        .or_else(|_| menu.append(&item(None)?))
}

fn apply_tray_menu(
    app: &tauri::AppHandle,
    items: &TrayMenuItems,
    menu: TrayMenuPresentation,
) -> tauri::Result<()> {
    items.status.set_text(&menu.status_text)?;
    for (item, toggle) in [
        (&items.recording, &menu.recording),
        (&items.transcription, &menu.transcription),
        (&items.subtitles, &menu.subtitles),
        (&items.auto_type, &menu.auto_type),
        (&items.dictation, &menu.dictation),
        (&items.dictation_translation, &menu.dictation_translation),
    ] {
        item.set_checked(toggle.checked)?;
        item.set_text(&toggle.text)?;
    }
    items
        .output_mode
        .set_text(menu_text(&menu.output_mode_text))?;
    items
        .microphone
        .set_text(menu_text(&menu.microphone_text))?;
    items.model.set_text(menu_text(&menu.model_text))?;
    items.threshold.set_text(&menu.threshold_text)?;
    items.pause.set_text(menu.pause_text)?;
    items.cancel.set_text(menu.cancel_text)?;
    items.cancel.set_enabled(menu.cancel_enabled)?;

    for (item, text) in [
        (&items.open, ["Open WakeNote", "WakeNote 열기"]),
        (
            &items.copy_dictation,
            ["Copy Last Dictation", "마지막 받아쓰기 복사"],
        ),
        (
            &items.reveal_save_folder,
            ["Reveal Save Folder", "저장 폴더 보기"],
        ),
        (&items.quit, ["Quit WakeNote", "WakeNote 종료"]),
    ] {
        item.set_text(menu.language.pick(text))?;
    }

    let mut shown = items.shown.lock().unwrap_or_else(PoisonError::into_inner);
    if shown.as_ref().is_some_and(|shown| {
        shown.language == menu.language
            && shown.output_modes == menu.output_modes
            && shown.next_mode_shortcut == menu.next_mode_shortcut
    }) {
        return Ok(());
    }
    while items.output_mode.remove_at(0)?.is_some() {}
    for mode in &menu.output_modes {
        append_with_shortcut(&items.output_mode, mode.shortcut.as_deref(), |shortcut| {
            CheckMenuItem::with_id(
                app,
                format!("{TRAY_OUTPUT_MODE_PREFIX}{}", mode.id),
                menu_text(&mode.name),
                true,
                mode.selected,
                shortcut,
            )
        })?;
    }
    items
        .output_mode
        .append(&PredefinedMenuItem::separator(app)?)?;
    append_with_shortcut(
        &items.output_mode,
        menu.next_mode_shortcut.as_deref(),
        |shortcut| {
            let text = menu.language.pick(["Next Mode", "다음 모드"]);
            MenuItem::with_id(app, "next-output-mode", text, true, shortcut)
        },
    )?;
    *shown = Some(menu);
    Ok(())
}

fn setup_tray(
    app: &mut tauri::App,
    initial_settings: Option<&AppSettings>,
    initial_status: Option<&AppStatus>,
) -> tauri::Result<TrayMenuItems> {
    let (menu, items) = build_tray_menu(app.handle())?;
    if let Some((settings, status)) = initial_settings.zip(initial_status) {
        let menu = tray_menu_presentation(settings, status, DictationStage::Idle);
        apply_tray_menu(app.handle(), &items, menu)?;
    }

    let presentation = initial_settings
        .zip(initial_status)
        .map(|(settings, status)| tray_runtime_presentation(settings, status))
        .unwrap_or_else(|| wakenote::commands::TrayRuntimePresentation {
            icon: tray_presentation_for_state(wakenote::commands::TrayState::Listening),
            visible: true,
        });
    let language =
        initial_settings.map_or_else(Language::of_system, |settings| settings.app_language.into());
    let icon_image = tray_icon_image_for_presentation(presentation.icon);
    let icon = Image::new_owned(icon_image.rgba, icon_image.width, icon_image.height);
    let tray = TrayIconBuilder::with_id("wakenote")
        .tooltip(language.pick(presentation.icon.tooltip))
        .icon(icon)
        .icon_as_template(false)
        .menu(&menu)
        .show_menu_on_left_click(
            initial_settings
                .map(tray_show_menu_on_left_click)
                .unwrap_or(false),
        )
        .on_menu_event(|app, event| {
            handle_tray_menu(app, event.id().as_ref());
        })
        .on_tray_icon_event(|tray, event| {
            handle_tray_icon_event(tray.app_handle(), event);
        })
        .build(app)?;
    tray.set_visible(presentation.visible)?;
    #[cfg(target_os = "macos")]
    {
        wakenote::menu_bar_icon::enable_menu_bar_icon_repositioning();
        wakenote::menu_bar_icon::remember_menu_bar_icon_position(&tray, presentation.visible);
    }

    Ok(items)
}

fn tray_presentation_update_payload(
    settings: &AppSettings,
    status: &AppStatus,
    dictation_stage: DictationStage,
) -> TrayPresentationUpdate {
    TrayPresentationUpdate {
        settings: settings.clone(),
        status: status.clone(),
        dictation_stage,
    }
}

fn tray_presentation_snapshot(
    settings: &AppSettings,
    status: &AppStatus,
    dictation_stage: DictationStage,
) -> TrayPresentationSnapshot {
    TrayPresentationSnapshot {
        runtime: tray_runtime_presentation(settings, status),
        menu: tray_menu_presentation(settings, status, dictation_stage),
        show_menu_on_left_click: tray_show_menu_on_left_click(settings),
        dictation_stage,
        level_replaces_icon: tray_level_replaces_icon(settings, status),
    }
}

fn next_tray_presentation_update(
    cache: &mut Option<TrayPresentationSnapshot>,
    settings: &AppSettings,
    status: &AppStatus,
    dictation_stage: DictationStage,
) -> Option<TrayPresentationUpdate> {
    let snapshot = tray_presentation_snapshot(settings, status, dictation_stage);
    if cache.as_ref() == Some(&snapshot) {
        return None;
    }

    *cache = Some(snapshot);
    Some(tray_presentation_update_payload(
        settings,
        status,
        dictation_stage,
    ))
}

fn update_tray_presentation(app: &tauri::AppHandle, settings: &AppSettings, status: &AppStatus) {
    update_tray_level_title(app, settings, status);
    let app_handle = app.clone();
    let dictation_stage = app
        .try_state::<DictationState>()
        .and_then(|state| state.lock().ok().map(|runtime| runtime.stage()))
        .unwrap_or(DictationStage::Idle);
    let payload = if let Some(cache) = app.try_state::<TrayPresentationCache>() {
        match cache.lock() {
            Ok(mut cache) => {
                next_tray_presentation_update(&mut cache, settings, status, dictation_stage)
            }
            Err(_) => Some(tray_presentation_update_payload(
                settings,
                status,
                dictation_stage,
            )),
        }
    } else {
        Some(tray_presentation_update_payload(
            settings,
            status,
            dictation_stage,
        ))
    };
    let Some(payload) = payload else {
        return;
    };
    if let Err(error) = app.run_on_main_thread(move || {
        apply_tray_presentation(
            &app_handle,
            &payload.settings,
            &payload.status,
            payload.dictation_stage,
        );
    }) {
        log_error!("[tray] failed to schedule presentation update: {error}");
    }
}

fn apply_tray_presentation(
    app: &tauri::AppHandle,
    settings: &AppSettings,
    status: &AppStatus,
    dictation_stage: DictationStage,
) {
    let Some(tray) = app.tray_by_id("wakenote") else {
        return;
    };
    let presentation = tray_runtime_presentation(settings, status);
    let icon = tray_presentation_for_dictation(dictation_stage).unwrap_or(presentation.icon);
    let level_replaces_icon = tray_level_replaces_icon(settings, status);
    if level_replaces_icon {
        let _ = tray.set_icon(None);
    } else {
        let icon_image = tray_icon_image_for_presentation(icon);
        let _ = tray.set_icon(Some(Image::new_owned(
            icon_image.rgba,
            icon_image.width,
            icon_image.height,
        )));
    }
    let level_color = level_replaces_icon
        .then(|| tray_level_color(icon))
        .flatten();
    let recolor = app
        .try_state::<TrayLevelTitleState>()
        .and_then(|state| {
            state.lock().ok().map(|mut level| {
                let changed = level.color != level_color;
                level.color = level_color;
                changed
            })
        })
        .unwrap_or(false);
    if recolor {
        apply_tray_level_title(app);
    }
    let _ = tray.set_tooltip(Some(
        Language::from(settings.app_language).pick(icon.tooltip),
    ));
    let _ = tray.set_visible(presentation.visible);
    #[cfg(target_os = "macos")]
    wakenote::menu_bar_icon::remember_menu_bar_icon_position(&tray, presentation.visible);
    let _ = tray.set_show_menu_on_left_click(tray_show_menu_on_left_click(settings));

    if let Some(items) = app.try_state::<TrayMenuItems>() {
        let menu = tray_menu_presentation(settings, status, dictation_stage);
        if let Err(error) = apply_tray_menu(app, &items, menu) {
            log_error!("[tray] could not update the menu: {error}");
        }
    }
}

fn update_tray_level_title(app: &tauri::AppHandle, settings: &AppSettings, status: &AppStatus) {
    let Some(state) = app.try_state::<TrayLevelTitleState>() else {
        return;
    };
    let title = tray_level_title(settings, status);
    let changed = state
        .lock()
        .map(|mut level| level.advance(title, Instant::now()))
        .unwrap_or(false);
    if !changed {
        return;
    }
    let app_handle = app.clone();
    if let Err(error) = app.run_on_main_thread(move || apply_tray_level_title(&app_handle)) {
        log_error!("[tray] failed to schedule level update: {error}");
    }
}

fn apply_tray_level_title(app: &tauri::AppHandle) {
    let Some(tray) = app.tray_by_id("wakenote") else {
        return;
    };
    // Updates can arrive out of order; always apply the newest readout.
    let (title, color) = app
        .try_state::<TrayLevelTitleState>()
        .and_then(|state| {
            state
                .lock()
                .ok()
                .map(|level| (level.desired.clone(), level.color))
        })
        .unwrap_or_default();
    #[cfg(target_os = "macos")]
    wakenote::menu_bar_icon::set_menu_bar_icon_title(&tray, title.as_deref(), color);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = color;
        let _ = tray.set_title(title.as_deref());
    }
}

fn tray_show_menu_on_left_click(settings: &AppSettings) -> bool {
    settings.tray_left_click_action == TrayClickAction::OpenMenu
}

fn tray_click_action_for_button(
    settings: &AppSettings,
    button: MouseButton,
) -> Option<TrayClickAction> {
    match button {
        MouseButton::Left => Some(settings.tray_left_click_action),
        MouseButton::Right => Some(settings.tray_right_click_action()),
        MouseButton::Middle => None,
    }
}

fn handle_tray_icon_event(app: &tauri::AppHandle, event: TrayIconEvent) {
    let TrayIconEvent::Click {
        button,
        button_state,
        ..
    } = event
    else {
        return;
    };
    if button_state != MouseButtonState::Up {
        return;
    }

    let action = app
        .try_state::<BackendState>()
        .and_then(|state| {
            state
                .lock()
                .ok()
                .and_then(|backend| tray_click_action_for_button(&backend.settings(), button))
        })
        .unwrap_or(TrayClickAction::OpenMenu);

    if action == TrayClickAction::TogglePause {
        patch_from_tray(app, |settings| SettingsPatch {
            pause_all: Some(!settings.pause_all),
            ..SettingsPatch::default()
        });
    }
}

fn handle_tray_menu(app: &tauri::AppHandle, id: &str) {
    match id {
        "toggle-recording" => patch_from_tray(app, |settings| SettingsPatch {
            recording_enabled: Some(!settings.recording_enabled),
            ..SettingsPatch::default()
        }),
        "toggle-transcription" => patch_from_tray(app, |settings| SettingsPatch {
            transcription_enabled: Some(!settings.transcription_enabled),
            ..SettingsPatch::default()
        }),
        "toggle-subtitles" => patch_from_tray(app, |settings| SettingsPatch {
            show_floating_overlay: Some(!settings.show_floating_overlay),
            ..SettingsPatch::default()
        }),
        "toggle-auto-type" => patch_from_tray(app, |settings| SettingsPatch {
            auto_transcript_input_enabled: Some(!settings.auto_transcript_input_enabled),
            ..SettingsPatch::default()
        }),
        "toggle-dictation" => toggle_dictation_from_tray(app),
        "toggle-dictation-translation" => toggle_dictation_translation(app),
        "copy-last-dictation" => copy_last_dictation_from_tray(app),
        "next-output-mode" => select_output_mode(app, AppSettings::next_output_mode),
        "pause-all" => patch_from_tray(app, |settings| SettingsPatch {
            pause_all: Some(!settings.pause_all),
            ..SettingsPatch::default()
        }),
        "reveal-save-folder" => {
            let state = app.state::<BackendState>();
            let request = state
                .lock()
                .map(|backend| reveal_save_folder_request(&backend.settings()))
                .ok();
            if let Some(request) = request {
                let _ = wakenote::host::reveal_path_command(&request.path, request.reveal).spawn();
            }
        }
        "cancel-current-operation" => {
            if cancel_dictation_runtime(app).unwrap_or(false) {
                return;
            }
            let state = app.state::<BackendState>();
            let presentation = if let Ok(mut backend) = state.lock() {
                let _ = backend.cancel_running_transcription();
                Some((backend.settings(), backend.app_status()))
            } else {
                None
            };
            if let Some((settings, status)) = presentation {
                update_tray_presentation(app, &settings, &status);
            }
        }
        "open-window" => {
            let show_dock_icon = app
                .try_state::<BackendState>()
                .and_then(|state| {
                    state
                        .lock()
                        .ok()
                        .map(|backend| backend.settings().show_dock_icon)
                })
                .unwrap_or(true);
            if let Err(error) = ensure_main_window_visible(app, show_dock_icon) {
                log_error!("[window] failed to open settings window: {error}");
            }
        }
        "quit" => {
            mark_intentional_quit(app, "tray menu");
            app.exit(0);
        }
        id => {
            if let Some(mode) = id.strip_prefix(TRAY_OUTPUT_MODE_PREFIX) {
                select_output_mode(app, |_| mode.into());
            }
        }
    }
    redraw_tray_menu(app);
}

/// macOS flips the check mark of a clicked item by itself, which is wrong when
/// the change failed or the chosen mode was already selected.
fn redraw_tray_menu(app: &tauri::AppHandle) {
    if let Some(items) = app.try_state::<TrayMenuItems>() {
        *items.shown.lock().unwrap_or_else(PoisonError::into_inner) = None;
    }
    if let Some(cache) = app.try_state::<TrayPresentationCache>() {
        *cache.lock().unwrap_or_else(PoisonError::into_inner) = None;
    }
    refresh_tray_from_backend(app);
}

/// Another app may own one of Dictation's shortcuts, so turning it on can fail.
fn toggle_dictation_from_tray(app: &tauri::AppHandle) {
    let Ok(current) = app
        .state::<BackendState>()
        .lock()
        .map(|backend| backend.settings())
    else {
        return;
    };
    let patch = SettingsPatch {
        dictation_enabled: Some(!current.dictation_enabled),
        ..SettingsPatch::default()
    };
    let registered = candidate_dictation_settings(&current, &patch).and_then(|next| {
        cancel_all_dictations(app)?;
        reconcile_dictation_shortcut_registration(app, &current, &next)?;
        Ok(next)
    });
    match registered {
        Ok(next) => {
            patch_from_tray(app, |_| patch);
            preload_dictation_model(app, &next);
        }
        Err(error) => {
            log_error!("[dictation] could not turn on from the menu bar: {error}");
            show_idle_bubble(
                app,
                overlay::DictationOverlayState::Error,
                "Dictation shortcut unavailable".into(),
            );
        }
    }
}

fn patch_from_tray(app: &tauri::AppHandle, patch: impl FnOnce(AppSettings) -> SettingsPatch) {
    let state = app.state::<BackendState>();
    let live_state = app.state::<LiveCaptureState>();
    let transcription_state = app.state::<AutoTranscriptionState>();
    let (live_capture_action, handler, events, interface_zoom, overlay_settings) =
        if let Ok(mut backend) = state.lock() {
            let current = backend.settings();
            let patch = patch(current.clone());
            let live_capture_action = live_capture_runtime_action_for_patch(&current, &patch);
            backend.update_settings(patch);
            let next = backend.settings();
            let interface_zoom =
                (next.interface_zoom != current.interface_zoom).then_some(next.interface_zoom);
            let overlay_settings =
                overlay_presentation_settings_changed(&current, &next).then_some(next);
            let (handler, events) = live_events_for_dispatch(&mut backend);
            (
                live_capture_action,
                handler,
                events,
                interface_zoom,
                overlay_settings,
            )
        } else {
            return;
        };
    dispatch_live_events(handler, events);

    let _ = apply_live_capture_runtime_action(
        app,
        state.inner(),
        live_state.inner(),
        transcription_state.inner().clone(),
        live_capture_action,
    );
    let _ = apply_input_monitor_settings(app, state.inner());
    if let Some(settings) = overlay_settings {
        apply_overlay_settings_change(app, &settings);
    }
    if let Some(zoom) = interface_zoom {
        INTERFACE_ZOOM.store(zoom, Ordering::Relaxed);
        apply_interface_zoom(app);
    }
    let presentation = state
        .lock()
        .map(|backend| (backend.settings(), backend.app_status()))
        .ok();
    if let Some((settings, status)) = presentation {
        update_tray_presentation(app, &settings, &status);
    }
    notify_settings_changed(app);
    kick_transcription_worker_if_needed(
        app.clone(),
        state.inner().clone(),
        transcription_state.inner().clone(),
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;
    use wakenote::settings::{DictionaryEntry, SourceAutoPromptEntry};

    struct CaptionTestStream;

    impl AudioStreamHandle for CaptionTestStream {}

    #[derive(Default)]
    struct CaptionTestInput;

    impl wakenote::live_capture::AudioInputBackend for CaptionTestInput {
        fn start(
            &mut self,
            _config: AudioInputConfig,
            _on_frame: Arc<dyn Fn(AudioFrame) + Send + Sync>,
        ) -> Result<Box<dyn AudioStreamHandle>, LiveCaptureError> {
            Ok(Box::new(CaptionTestStream))
        }
    }

    fn dictation_resolution_settings() -> AppSettings {
        AppSettings {
            capture_microphones: vec![
                CaptureMicrophoneEntry {
                    id: "primary".to_string(),
                    label: "Wired".to_string(),
                    core_audio_uid: Some("primary-uid".to_string()),
                },
                CaptureMicrophoneEntry {
                    id: "secondary".to_string(),
                    label: "Wireless".to_string(),
                    core_audio_uid: Some("secondary-uid".to_string()),
                },
            ],
            ..AppSettings::default()
        }
    }

    fn resolved_dictation_device(entry: &CaptureMicrophoneEntry) -> ResolvedCpalInputDevice {
        ResolvedCpalInputDevice {
            device_id: entry.id.clone(),
            device_name: entry.label.clone(),
            used_fallback_device: false,
            core_audio_uid: entry.core_audio_uid.clone(),
            sample_rate: 48_000,
        }
    }

    #[test]
    fn dictation_accepts_the_same_physical_microphone_on_both_slots() {
        let mut settings = dictation_resolution_settings();
        settings.capture_microphones[0].id = "default".into();
        let distinct =
            resolve_dictation_inputs_with(&settings, |entry| Ok(resolved_dictation_device(entry)));
        assert_eq!(distinct.ready.len(), 2);
        assert!(distinct.failures.is_empty());
        let duplicate = resolve_dictation_inputs_with(&settings, |entry| {
            let mut resolved = resolved_dictation_device(entry);
            resolved.core_audio_uid = Some("same-hardware".into());
            Ok(resolved)
        });
        assert_eq!(duplicate.ready.len(), 2);
        assert!(duplicate.failures.is_empty());
        assert_eq!(
            duplicate
                .ready
                .iter()
                .map(|input| input.input.slot)
                .collect::<Vec<_>>(),
            vec![MicrophoneSlot::Primary, MicrophoneSlot::Secondary],
        );
    }

    #[test]
    fn dictation_start_resolution_keeps_ready_slots_in_order_when_one_fails() {
        for (failing_id, expected_ready, expected_failures) in [
            (
                None,
                vec![MicrophoneSlot::Primary, MicrophoneSlot::Secondary],
                vec![],
            ),
            (
                Some("primary"),
                vec![MicrophoneSlot::Secondary],
                vec![MicrophoneSlot::Primary],
            ),
            (
                Some("secondary"),
                vec![MicrophoneSlot::Primary],
                vec![MicrophoneSlot::Secondary],
            ),
        ] {
            let result = resolve_dictation_inputs_with(&dictation_resolution_settings(), |entry| {
                if Some(entry.id.as_str()) == failing_id {
                    Err(format!("{} disconnected", entry.label))
                } else {
                    Ok(resolved_dictation_device(entry))
                }
            });

            assert_eq!(
                result
                    .ready
                    .iter()
                    .map(|input| input.input.slot)
                    .collect::<Vec<_>>(),
                expected_ready,
                "failing entry {failing_id:?}"
            );
            assert_eq!(
                result
                    .failures
                    .iter()
                    .map(|failure| failure.slot)
                    .collect::<Vec<_>>(),
                expected_failures,
                "failing entry {failing_id:?}"
            );
        }
    }

    #[test]
    fn dictation_start_resolution_combines_two_safe_failures() {
        let result = resolve_dictation_inputs_with(&dictation_resolution_settings(), |entry| {
            Err(format!("{} disconnected", entry.label))
        });

        assert_eq!(
            dictation_start_error(&result.failures),
            "Primary: Wired disconnected; Secondary: Wireless disconnected",
        );
    }

    #[test]
    fn dictation_start_resolution_rejects_fallback_devices() {
        let result = resolve_dictation_inputs_with(
            &AppSettings {
                capture_microphones: vec![CaptureMicrophoneEntry {
                    id: "primary".to_string(),
                    label: "Wired".to_string(),
                    core_audio_uid: Some("primary-uid".to_string()),
                }],
                ..AppSettings::default()
            },
            |entry| {
                let mut resolved = resolved_dictation_device(entry);
                resolved.used_fallback_device = true;
                Ok(resolved)
            },
        );

        assert!(result.ready.is_empty());
        assert_eq!(result.failures[0].slot, MicrophoneSlot::Primary);
        assert_eq!(result.failures[0].error, "Wired is not connected");
    }

    fn active_caption_test_dictation_state() -> (Arc<Mutex<DictationRuntime<CaptionTestInput>>>, u64)
    {
        let mut runtime = DictationRuntime::<CaptionTestInput>::default();
        let operation_id = record_caption_test_dictation(&mut runtime);
        (Arc::new(Mutex::new(runtime)), operation_id)
    }

    fn record_caption_test_dictation(runtime: &mut DictationRuntime<CaptionTestInput>) -> u64 {
        assert_eq!(
            runtime.handle_shortcut_event(DictationShortcutEvent::Pressed),
            DictationAction::StartRecording
        );
        let operation_id = runtime
            .start_recording(AudioInputConfig {
                device_id: "test".to_string(),
                sample_rate: Some(16_000),
                label_hint: None,
                core_audio_uid: None,
            })
            .expect("test Dictation recording starts");
        assert_eq!(
            runtime.handle_shortcut_event(DictationShortcutEvent::Released),
            DictationAction::StopAndTranscribe
        );
        runtime.stop_recording().expect("test recording stops");
        operation_id
    }

    #[test]
    fn subtitles_show_only_the_newest_dictation() {
        let (dictation_state, first) = active_caption_test_dictation_state();
        let second = record_caption_test_dictation(&mut dictation_state.lock().unwrap());
        let caption_state = Arc::new(Mutex::new(OverlayCaptionRuntime::default()));
        let settings = AppSettings {
            show_floating_overlay: true,
            floating_overlay_position: FloatingOverlayPosition::Top,
            ..AppSettings::default()
        };
        for (operation_id, shown) in [(first, false), (second, true)] {
            let caption = apply_dictation_caption_update(
                &dictation_state,
                &caption_state,
                operation_id,
                DictationCaptionUpdate::Partial("spoken".to_string()),
                &settings,
            );
            assert_eq!(caption.is_some(), shown);
        }
    }

    #[test]
    fn dictation_caption_updates_require_an_active_enabled_operation() {
        let (dictation_state, operation_id) = active_caption_test_dictation_state();
        let caption_state = Arc::new(Mutex::new(OverlayCaptionRuntime::default()));
        let mut settings = AppSettings {
            show_floating_overlay: true,
            floating_overlay_position: FloatingOverlayPosition::Top,
            ..AppSettings::default()
        };

        let partial = apply_dictation_caption_update(
            &dictation_state,
            &caption_state,
            operation_id,
            DictationCaptionUpdate::Partial("  딕테이션 중간 자막  ".to_string()),
            &settings,
        )
        .expect("active Dictation partial is shown");
        assert_eq!(partial.source, OverlayCaptionSource::Dictation);
        assert_eq!(partial.text, "딕테이션 중간 자막");

        assert!(
            apply_dictation_caption_update(
                &dictation_state,
                &caption_state,
                operation_id + 1,
                DictationCaptionUpdate::Partial("stale".to_string()),
                &settings,
            )
            .is_none()
        );
        assert!(
            apply_dictation_caption_update(
                &dictation_state,
                &caption_state,
                operation_id,
                DictationCaptionUpdate::Partial("  ".to_string()),
                &settings,
            )
            .is_none()
        );
        assert!(
            apply_dictation_caption_update(
                &dictation_state,
                &caption_state,
                operation_id,
                DictationCaptionUpdate::Final {
                    audio_path: PathBuf::from("/tmp/empty.m4a"),
                    text: " \n ".to_string(),
                },
                &settings,
            )
            .is_none()
        );

        settings.subtitle_source_mode = wakenote::settings::SubtitleSourceMode::LiveTranscription;
        assert!(
            apply_dictation_caption_update(
                &dictation_state,
                &caption_state,
                operation_id,
                DictationCaptionUpdate::Partial("disabled".to_string()),
                &settings,
            )
            .is_none()
        );
        settings.subtitle_source_mode = wakenote::settings::SubtitleSourceMode::Both;

        let final_caption = apply_dictation_caption_update(
            &dictation_state,
            &caption_state,
            operation_id,
            DictationCaptionUpdate::Final {
                audio_path: PathBuf::from("/tmp/dictation.m4a"),
                text: "최종 딕테이션 자막".to_string(),
            },
            &settings,
        )
        .expect("active Dictation final is shown");
        assert_eq!(
            final_caption.phase,
            wakenote::overlay_caption::OverlayCaptionPhase::Final
        );
        assert_eq!(final_caption.text, "최종 딕테이션 자막");
        assert!(
            apply_dictation_caption_update(
                &dictation_state,
                &caption_state,
                operation_id,
                DictationCaptionUpdate::Partial("late partial".to_string()),
                &settings,
            )
            .is_none()
        );

        assert!(dictation_state.lock().unwrap().cancel_active());
        assert!(
            apply_dictation_caption_update(
                &dictation_state,
                &caption_state,
                operation_id,
                DictationCaptionUpdate::Partial("cancelled".to_string()),
                &settings,
            )
            .is_none()
        );
    }

    #[test]
    fn subtitle_preview_tokens_keep_only_the_latest_preview_active() {
        let state = AtomicU64::new(0);
        assert!(!subtitle_preview_is_active(&state));

        let first = begin_subtitle_preview(&state);
        assert!(subtitle_preview_is_active(&state));
        let second = begin_subtitle_preview(&state);
        assert_ne!(first, second);

        assert!(!finish_subtitle_preview(&state, first));
        assert!(subtitle_preview_is_active(&state));
        assert!(finish_subtitle_preview(&state, second));
        assert!(!subtitle_preview_is_active(&state));
    }

    #[test]
    fn stale_hidden_caption_publication_selects_the_current_visible_react_payload() {
        let mut runtime = OverlayCaptionRuntime::default();
        let style = AppSettings::default().floating_overlay_caption_style();
        runtime.show_partial(
            7,
            "older caption",
            FloatingOverlayPosition::Top,
            style.clone(),
        );
        runtime.hide();
        let stale_hidden = runtime.snapshot();

        runtime.show_partial(8, "newer caption", FloatingOverlayPosition::Top, style);
        let current_visible = runtime.snapshot();
        let published =
            caption_snapshot_for_publication(stale_hidden.clone(), Some(current_visible.clone()));

        assert_eq!(published, current_visible);
        assert!(published.visible);
        assert_eq!(published.text, "newer caption");
        assert!(!runtime.hide_if_generation(stale_hidden.generation));
        assert_eq!(runtime.snapshot(), current_visible);
    }

    fn dictionary_entry(id: &str, term: &str, aliases: &[&str]) -> DictionaryEntry {
        DictionaryEntry {
            id: id.to_string(),
            term: term.to_string(),
            aliases: aliases.iter().map(|alias| (*alias).to_string()).collect(),
            enabled: true,
        }
    }

    #[test]
    fn dictionary_file_state_applies_valid_poll_as_complete_patch() {
        let mut backend = AppBackend::default();
        let entries = vec![dictionary_entry("dictionary-1", "WakeNote", &["wake note"])];

        let outcome = apply_dictionary_poll(&mut backend, DictionaryPoll::Changed(entries.clone()));

        assert!(matches!(outcome, DictionaryApplyOutcome::Changed(_)));
        assert_eq!(backend.settings().dictionary, entries);
    }

    #[test]
    fn dictionary_file_state_invalid_poll_preserves_backend_settings() {
        let existing = vec![dictionary_entry("dictionary-1", "WakeNote", &["wake note"])];
        let mut backend = AppBackend::default();
        backend.update_settings(SettingsPatch {
            dictionary: Some(existing.clone()),
            ..Default::default()
        });
        let error = wakenote::dictionary_file::parse_dictionary_text("WakeNote\nwakenote\n", &[])
            .unwrap_err();

        let outcome = apply_dictionary_poll(&mut backend, DictionaryPoll::Invalid(error));

        assert!(matches!(outcome, DictionaryApplyOutcome::Invalid(_)));
        assert_eq!(backend.settings().dictionary, existing);
    }

    #[test]
    fn dictionary_file_state_keeps_saved_settings_when_file_rewrite_fails() {
        let directory = tempfile::tempdir().unwrap();
        let blocking_parent = directory.path().join("not-a-directory");
        std::fs::write(&blocking_parent, "file").unwrap();
        let mut store = DictionaryFileStore::new(blocking_parent.join("dictionary.txt"));
        let mut backend = AppBackend::default();
        let entries = vec![dictionary_entry("dictionary-1", "WakeNote", &["wake note"])];

        let settings = backend.update_settings(SettingsPatch {
            dictionary: Some(entries.clone()),
            ..Default::default()
        });
        assert!(store.save_entries(&settings.dictionary).is_err());

        assert_eq!(backend.settings().dictionary, entries);
        assert!(!store.status().in_sync);
    }

    #[test]
    fn dictionary_file_state_startup_applies_existing_valid_file() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("dictionary.txt");
        std::fs::write(&path, "WakeNote = wake note, wake-note\n").unwrap();
        let mut backend = AppBackend::default();

        let (store, outcome) = initialize_dictionary_file(&mut backend, path);

        assert!(matches!(outcome, DictionaryApplyOutcome::Changed(_)));
        assert_eq!(backend.settings().dictionary[0].term, "WakeNote");
        assert!(store.status().in_sync);
    }

    #[test]
    fn dictionary_file_state_startup_invalid_file_keeps_settings_and_error() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("dictionary.txt");
        std::fs::write(&path, "WakeNote\nwakenote\n").unwrap();
        let existing = vec![dictionary_entry(
            "dictionary-9",
            "Qwen3 ASR",
            &["qwen 3 asr"],
        )];
        let mut backend = AppBackend::default();
        backend.update_settings(SettingsPatch {
            dictionary: Some(existing.clone()),
            ..Default::default()
        });

        let (store, outcome) = initialize_dictionary_file(&mut backend, path);

        assert!(matches!(outcome, DictionaryApplyOutcome::Invalid(_)));
        assert_eq!(backend.settings().dictionary, existing);
        assert_eq!(store.status().error_line, Some(2));
    }

    #[test]
    fn overlay_presentation_settings_changed_table() {
        let previous = AppSettings::default();

        for (label, next, expected) in [
            (
                "active dictation opacity",
                AppSettings {
                    dictation_bubble_background_opacity: 24,
                    ..previous.clone()
                },
                true,
            ),
            (
                "dictation bubble position",
                AppSettings {
                    dictation_bubble_position:
                        wakenote::settings::DictationBubblePosition::BottomRight,
                    ..previous.clone()
                },
                true,
            ),
            (
                "unrelated autoplay preference",
                AppSettings {
                    autoplay_next_transcript: !previous.autoplay_next_transcript,
                    ..previous.clone()
                },
                false,
            ),
        ] {
            assert_eq!(
                overlay_presentation_settings_changed(&previous, &next),
                expected,
                "{label}"
            );
        }
    }

    #[test]
    fn recognized_source_infos_use_default_auto_prompt_unless_overridden() {
        let settings = AppSettings::default();
        let infos = recognized_source_infos(&settings);
        assert_eq!(infos.len(), 3);
        let meet = infos.iter().find(|i| i.id == "meet").expect("meet listed");
        let zoom = infos.iter().find(|i| i.id == "zoom").expect("zoom listed");
        let youtube = infos
            .iter()
            .find(|i| i.id == "youtube")
            .expect("youtube listed");
        assert_eq!(meet.label, "Google Meet");
        assert_eq!(
            meet.description,
            "Google Meet tabs and floating meet.google.com call windows"
        );
        assert!(meet.auto_prompt);
        assert_eq!(
            meet.title_patterns,
            vec!["google meet", "meet - ", "meet.google.com"]
        );
        assert_eq!(zoom.label, "Zoom");
        assert!(zoom.auto_prompt);
        assert_eq!(zoom.title_patterns, vec!["zoom", "zoom meeting"]);
        assert!(youtube.auto_prompt);
        assert_eq!(youtube.title_patterns, vec!["- youtube", "youtube"]);
        assert!(!youtube.custom);

        let overridden = recognized_source_infos(&AppSettings {
            source_auto_prompt: vec![SourceAutoPromptEntry {
                source_id: "youtube".into(),
                auto_prompt: false,
            }],
            ..Default::default()
        });
        let auto_prompt = |id: &str| {
            overridden
                .iter()
                .find(|i| i.id == id)
                .expect("source listed")
                .auto_prompt
        };
        assert!(!auto_prompt("youtube"));
        assert!(auto_prompt("meet"));
        assert!(auto_prompt("zoom"));
    }

    #[test]
    fn recognized_source_infos_include_custom_sources() {
        let mut settings = AppSettings::default();
        settings.custom_sources = vec![wakenote::settings::CustomSourceEntry {
            id: "spotify".into(),
            label: "Spotify".into(),
            title_patterns: vec!["Spotify".into()],
            auto_prompt: true,
        }];

        let infos = recognized_source_infos(&settings);
        let spotify = infos
            .iter()
            .find(|i| i.id == "spotify")
            .expect("spotify listed");

        assert_eq!(spotify.label, "Spotify");
        assert!(spotify.custom);
        assert_eq!(spotify.title_patterns, vec!["Spotify"]);
        assert!(spotify.auto_prompt);
    }

    #[test]
    fn recording_source_label_uses_custom_label_and_builtin_id() {
        let custom = DetectedSource {
            source_id: "custom-source-2".into(),
            label: "Spotify".into(),
            app_name: "Spotify".into(),
            pid: 42,
        };
        let builtin = DetectedSource {
            source_id: "youtube".into(),
            label: "YouTube".into(),
            app_name: "Google Chrome".into(),
            pid: 43,
        };

        assert_eq!(recording_source_label(&custom), "Spotify");
        assert_eq!(recording_source_label(&builtin), "youtube");
    }

    #[test]
    fn system_capture_settings_action_table() {
        let enabled = AppSettings {
            system_audio_enabled: true,
            ..Default::default()
        };
        assert!(enabled.recording_enabled);
        assert!(!enabled.pause_all);

        for (label, settings, capturing, expected) in [
            (
                "no active session",
                AppSettings::default(),
                false,
                SystemCaptureSettingsAction::None,
            ),
            (
                "enabled and recording",
                enabled.clone(),
                true,
                SystemCaptureSettingsAction::Sync,
            ),
            (
                "feature disabled",
                AppSettings::default(),
                true,
                SystemCaptureSettingsAction::Stop,
            ),
            (
                "recording off",
                AppSettings {
                    recording_enabled: false,
                    ..enabled.clone()
                },
                true,
                SystemCaptureSettingsAction::Stop,
            ),
            (
                "paused",
                AppSettings {
                    pause_all: true,
                    ..enabled.clone()
                },
                true,
                SystemCaptureSettingsAction::Stop,
            ),
        ] {
            assert_eq!(
                system_capture_settings_action(&settings, capturing),
                expected,
                "{label}"
            );
            if expected == SystemCaptureSettingsAction::Stop {
                assert!(
                    !should_auto_capture_source(
                        system_capture_allowed(&settings),
                        true,
                        false,
                        false
                    ),
                    "{label} must not start again by itself"
                );
            }
        }
    }

    #[test]
    fn input_monitor_runtime_action_table() {
        let enabled = AppSettings {
            input_monitoring_enabled: true,
            ..Default::default()
        };
        let disabled = AppSettings::default();

        for (label, settings, live_input_running, monitor_running, expected) in [
            (
                "enabled with live input",
                &enabled,
                true,
                false,
                InputMonitorRuntimeAction::Start,
            ),
            (
                "enabled without live input",
                &enabled,
                false,
                false,
                InputMonitorRuntimeAction::Unchanged,
            ),
            (
                "disabled while running",
                &disabled,
                true,
                true,
                InputMonitorRuntimeAction::Stop,
            ),
            (
                "live input stopped while running",
                &enabled,
                false,
                true,
                InputMonitorRuntimeAction::Stop,
            ),
        ] {
            assert_eq!(
                input_monitor_runtime_action(settings, live_input_running, monitor_running),
                expected,
                "{label}"
            );
        }
    }

    #[test]
    fn source_watcher_enumerates_windows_only_after_screen_recording_grant() {
        let mut settings = AppSettings {
            system_audio_enabled: true,
            ..Default::default()
        };

        assert!(!source_watcher_should_enumerate_windows(
            &settings,
            permissions::PermissionGrantStatus::NotDetermined
        ));
        assert!(!source_watcher_should_enumerate_windows(
            &settings,
            permissions::PermissionGrantStatus::Denied
        ));
        assert!(source_watcher_should_enumerate_windows(
            &settings,
            permissions::PermissionGrantStatus::Granted
        ));

        settings.system_audio_enabled = false;
        assert!(!source_watcher_should_enumerate_windows(
            &settings,
            permissions::PermissionGrantStatus::Granted
        ));
    }

    #[test]
    fn automatic_meeting_sources_and_microphone_lease_ownership_are_explicit() {
        assert!(source_uses_automatic_meeting_capture("meet"));
        assert!(source_uses_automatic_meeting_capture("zoom"));
        assert!(!source_uses_automatic_meeting_capture("youtube"));

        let automatic = SourceMeetingMicrophoneLease {
            source_id: "meet".into(),
            generation: 1,
            auto_started: true,
            user_owned: false,
        };
        assert!(source_meeting_microphone_should_stop(&automatic));
        assert!(!source_meeting_microphone_should_stop(
            &SourceMeetingMicrophoneLease {
                user_owned: true,
                ..automatic.clone()
            }
        ));
        assert!(!source_meeting_microphone_should_stop(
            &SourceMeetingMicrophoneLease {
                auto_started: false,
                user_owned: true,
                ..automatic
            }
        ));
    }

    #[test]
    fn source_watcher_diagnostics_retain_app_shape_without_meeting_titles() {
        let windows = vec![wakenote::source_watcher::WindowSnapshot {
            title: "Confidential customer weekly sync".into(),
            app_name: "Google Chrome".into(),
            pid: 42,
        }];

        let summary = redacted_source_window_summary(&windows);

        assert!(summary.contains("Google Chrome"));
        assert!(summary.contains("other-title"));
        assert!(!summary.contains("Confidential"));
        assert!(!summary.contains("customer"));
    }

    #[test]
    fn source_capture_start_decision_blocks_duplicate_starts() {
        let now = Instant::now();
        let starting = SourceCaptureLifecycle::Starting {
            source_id: "meet".into(),
            attempt: 1,
        };
        let running = SourceCaptureLifecycle::Running {
            source_id: "meet".into(),
        };

        assert_eq!(
            source_capture_start_decision(&starting, "meet", now),
            SourceCaptureStartDecision::AlreadyStarting
        );
        assert_eq!(
            source_capture_start_decision(&running, "meet", now),
            SourceCaptureStartDecision::AlreadyRunning
        );
    }

    #[test]
    fn source_capture_start_decision_backs_off_after_failed_start() {
        let now = Instant::now();
        let failed = SourceCaptureLifecycle::Failed {
            source_id: "meet".into(),
            failed_at: now,
            attempts: 1,
        };

        assert_eq!(
            source_capture_start_decision(&failed, "meet", now + Duration::from_secs(1)),
            SourceCaptureStartDecision::BackingOff {
                retry_after: Duration::from_secs(1),
            }
        );
        assert_eq!(
            source_capture_start_decision(&failed, "meet", now + Duration::from_secs(2)),
            SourceCaptureStartDecision::Start { attempt: 2 }
        );
    }

    #[test]
    fn source_capture_retry_delay_steps_then_caps() {
        assert_eq!(source_capture_retry_delay(1), Duration::from_secs(2));
        assert_eq!(source_capture_retry_delay(2), Duration::from_secs(5));
        assert_eq!(source_capture_retry_delay(3), Duration::from_secs(10));
        assert_eq!(source_capture_retry_delay(8), Duration::from_secs(10));
    }

    #[test]
    fn source_capture_lifecycle_preserves_failed_attempt_count() {
        let now = Instant::now();
        let mut lifecycle = SourceCaptureLifecycle::Idle;

        source_capture_mark_starting(&mut lifecycle, "meet", 1);
        assert_eq!(
            lifecycle,
            SourceCaptureLifecycle::Starting {
                source_id: "meet".into(),
                attempt: 1,
            }
        );

        source_capture_mark_failed(&mut lifecycle, "meet", now);
        assert_eq!(
            lifecycle,
            SourceCaptureLifecycle::Failed {
                source_id: "meet".into(),
                failed_at: now,
                attempts: 1,
            }
        );

        source_capture_mark_starting(&mut lifecycle, "meet", 2);
        source_capture_mark_failed(&mut lifecycle, "meet", now + Duration::from_secs(3));
        assert_eq!(
            source_capture_start_decision(&lifecycle, "meet", now + Duration::from_secs(7)),
            SourceCaptureStartDecision::BackingOff {
                retry_after: Duration::from_secs(1),
            }
        );
    }

    #[test]
    fn failed_source_capture_requests_recovery_only_for_the_same_source() {
        let lifecycle = SourceCaptureLifecycle::Failed {
            source_id: "youtube".into(),
            failed_at: Instant::now(),
            attempts: 1,
        };

        assert!(source_capture_recovery_pending(&lifecycle, "youtube"));
        assert!(should_auto_capture_source(
            true,
            source_capture_recovery_pending(&lifecycle, "youtube"),
            false,
            false,
        ));
        assert!(!source_capture_recovery_pending(&lifecycle, "meet"));
        assert!(!source_capture_recovery_pending(
            &SourceCaptureLifecycle::Idle,
            "youtube"
        ));
    }

    #[test]
    fn source_capture_failure_diagnostic_includes_permission_and_retry_context() {
        let message = source_capture_failure_diagnostic(
            "meet",
            2,
            permissions::PermissionGrantStatus::Granted,
            "system-audio capture failed: cpal error: timed out querying shareable content elapsed_ms=10000",
        );

        assert_eq!(
            message,
            "[source-capture] error source_id=meet attempt=2 screen_recording_status=Granted next_retry_ms=5000 error=system-audio capture failed: cpal error: timed out querying shareable content elapsed_ms=10000"
        );
    }

    #[test]
    fn dictation_preloads_the_effective_dictation_whisper_model() {
        let mut settings = AppSettings::default();
        assert_eq!(dictation_model_to_preload(&settings), None);

        settings.dictation_enabled = true;
        settings.selected_model = "whisper-medium".to_string();
        assert_eq!(
            dictation_model_to_preload(&settings),
            Some("whisper-medium".to_string())
        );

        settings.selected_model = "qwen3-asr-0.6b".to_string();
        settings.dictation_model = "whisper-small".to_string();
        assert_eq!(
            dictation_model_to_preload(&settings),
            Some("whisper-small".to_string())
        );

        settings.selected_model = "whisper-medium".to_string();
        settings.dictation_model = "qwen3-asr-0.6b".to_string();
        assert_eq!(dictation_model_to_preload(&settings), None);
    }

    #[test]
    fn dictation_permission_guidance_blocks_only_the_relevant_boundaries() {
        let recording = dictation_recording_permission_guidance(
            DictationShortcutEvent::Pressed,
            DictationStage::Idle,
            PermissionGrantStatus::Denied,
        );
        assert_eq!(
            recording,
            Some(PermissionGuidancePayload::dictation_recording())
        );
        assert_eq!(
            dictation_recording_permission_guidance(
                DictationShortcutEvent::Pressed,
                DictationStage::Transcribing,
                PermissionGrantStatus::Denied,
            ),
            recording
        );
        assert_eq!(
            dictation_recording_permission_guidance(
                DictationShortcutEvent::Pressed,
                DictationStage::Idle,
                PermissionGrantStatus::Granted,
            ),
            None
        );
        assert_eq!(
            dictation_recording_permission_guidance(
                DictationShortcutEvent::Released,
                DictationStage::Idle,
                PermissionGrantStatus::Denied,
            ),
            None
        );
        assert_eq!(
            dictation_recording_permission_guidance(
                DictationShortcutEvent::Pressed,
                DictationStage::Recording,
                PermissionGrantStatus::Denied,
            ),
            None
        );

        assert_eq!(
            dictation_insertion_permission_guidance(PermissionGrantStatus::Restricted),
            Some(PermissionGuidancePayload::dictation_insertion())
        );
        assert_eq!(
            dictation_insertion_permission_guidance(PermissionGrantStatus::Granted),
            None
        );
    }

    struct FakeSystemAudioStream;

    impl AudioStreamHandle for FakeSystemAudioStream {}

    struct FailedSystemAudioStream;

    impl AudioStreamHandle for FailedSystemAudioStream {
        fn runtime_error(&self) -> Option<String> {
            Some("ScreenCaptureKit stream stopped".to_string())
        }
    }

    #[test]
    fn failed_system_audio_stream_is_removed_for_watcher_recovery() {
        let state: SystemCaptureState =
            Arc::new(Mutex::new(Some(Box::new(FailedSystemAudioStream))));

        assert!(!source_capture_stream_is_healthy(&state));
        assert_eq!(
            take_source_capture_runtime_error(&state).as_deref(),
            Some("ScreenCaptureKit stream stopped")
        );
        assert!(state.lock().expect("stream state").is_none());
    }

    struct FakeSourceCaptureStarter {
        calls: usize,
        outcomes: std::collections::VecDeque<Result<(), LiveCaptureError>>,
    }

    impl FakeSourceCaptureStarter {
        fn new(outcomes: Vec<Result<(), LiveCaptureError>>) -> Self {
            Self {
                calls: 0,
                outcomes: outcomes.into(),
            }
        }
    }

    impl SourceCaptureStreamStarter for FakeSourceCaptureStarter {
        fn start_source_capture_stream(
            &mut self,
            source: &DetectedSource,
            sample_rate: u32,
            _on_frame: Arc<dyn Fn(AudioFrame) + Send + Sync>,
        ) -> Result<Box<dyn AudioStreamHandle>, LiveCaptureError> {
            self.calls += 1;
            assert_eq!(source.source_id, "meet");
            assert_eq!(source.app_name, "Google Chrome");
            assert_eq!(sample_rate, PIPELINE_SAMPLE_RATE);
            match self.outcomes.pop_front().expect("fake outcome") {
                Ok(()) => Ok(Box::new(FakeSystemAudioStream)),
                Err(error) => Err(error),
            }
        }
    }

    #[test]
    fn source_capture_start_failure_backoff_retry_preserves_existing_queue() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let queued_audio = tmp.path().join("existing.wav");
        std::fs::write(&queued_audio, b"existing audio").expect("queued audio");

        let mut backend = AppBackend::default();
        backend.update_settings(SettingsPatch {
            save_root: Some(tmp.path().to_string_lossy().to_string()),
            audio_format: Some(wakenote::settings::AudioFormat::Wav),
            transcription_enabled: Some(true),
            ..SettingsPatch::default()
        });
        let queued_before = backend.enqueue_audio_file(&queued_audio, None);

        let backend_state: BackendState = Arc::new(Mutex::new(backend));
        let system_capture_state: SystemCaptureState = Arc::new(Mutex::new(None));
        let lifecycle_state: SourceCaptureLifecycleState =
            Arc::new(Mutex::new(SourceCaptureLifecycle::Idle));
        let source = DetectedSource {
            source_id: "meet".into(),
            label: "Google Meet".into(),
            app_name: "Google Chrome".into(),
            pid: 42,
        };
        let on_frame: Arc<dyn Fn(AudioFrame) + Send + Sync> = Arc::new(|_| {});
        let frame_generation = AtomicU64::new(0);
        let now = Instant::now();
        let mut starter = FakeSourceCaptureStarter::new(vec![
            Err(LiveCaptureError::Cpal(
                "timed out starting system-audio capture elapsed_ms=10000".into(),
            )),
            Ok(()),
        ]);

        let error = attempt_source_capture_start(
            &source,
            &backend_state,
            &system_capture_state,
            &lifecycle_state,
            on_frame.clone(),
            &frame_generation,
            &mut starter,
            now,
            permissions::PermissionGrantStatus::Granted,
        )
        .expect_err("first ScreenCaptureKit start fails");

        assert!(error.contains("system-audio capture failed"));
        assert_eq!(starter.calls, 1);
        assert!(system_capture_state.lock().expect("stream state").is_none());
        {
            let backend = backend_state.lock().expect("backend");
            assert!(!backend.is_system_capturing());
            assert_eq!(backend.queue_snapshot(), queued_before);
        }
        assert!(wakenote::meeting::list_meetings(tmp.path()).is_empty());
        assert!(matches!(
            &*lifecycle_state.lock().expect("lifecycle"),
            SourceCaptureLifecycle::Failed { source_id, attempts, .. }
                if source_id == "meet" && *attempts == 1
        ));

        let deferred = attempt_source_capture_start(
            &source,
            &backend_state,
            &system_capture_state,
            &lifecycle_state,
            on_frame.clone(),
            &frame_generation,
            &mut starter,
            now + Duration::from_secs(1),
            permissions::PermissionGrantStatus::Granted,
        )
        .expect("retry inside backoff is deferred");

        assert_eq!(deferred.outcome, SourceCaptureAttemptOutcome::Deferred);
        assert_eq!(starter.calls, 1);
        assert!(system_capture_state.lock().expect("stream state").is_none());
        assert_eq!(
            backend_state.lock().expect("backend").queue_snapshot(),
            queued_before
        );

        let started = attempt_source_capture_start(
            &source,
            &backend_state,
            &system_capture_state,
            &lifecycle_state,
            on_frame,
            &frame_generation,
            &mut starter,
            now + Duration::from_secs(2),
            permissions::PermissionGrantStatus::Granted,
        )
        .expect("retry after backoff starts capture");

        assert_eq!(started.outcome, SourceCaptureAttemptOutcome::Started);
        assert_eq!(starter.calls, 2);
        assert!(system_capture_state.lock().expect("stream state").is_some());
        {
            let backend = backend_state.lock().expect("backend");
            assert!(backend.is_system_capturing());
            assert_eq!(backend.queue_snapshot(), queued_before);
        }
        assert!(matches!(
            &*lifecycle_state.lock().expect("lifecycle"),
            SourceCaptureLifecycle::Running { source_id } if source_id == "meet"
        ));
    }

    #[test]
    fn finalized_meet_capture_is_recorded_once_without_auto_transcription() {
        for model_present in [false, true] {
            let tmp = tempfile::tempdir().expect("tempdir");
            let model_directory = tmp.path().join("models");
            if model_present {
                std::fs::create_dir_all(&model_directory).expect("model directory");
                std::fs::write(model_directory.join("whisper-medium.bin"), b"model")
                    .expect("meeting model");
            }
            let mut backend = AppBackend::default();
            backend.update_settings(SettingsPatch {
                save_root: Some(tmp.path().to_string_lossy().to_string()),
                model_directory: Some(model_directory.to_string_lossy().to_string()),
                transcription_enabled: Some(true),
                ..SettingsPatch::default()
            });
            let base_time = chrono::Utc.with_ymd_and_hms(2026, 5, 6, 12, 0, 0).unwrap();

            backend
                .start_system_capture_session(
                    16_000,
                    base_time,
                    "Google Chrome".into(),
                    "meet".into(),
                    "meet".into(),
                )
                .expect("start meet system capture");
            backend
                .process_system_audio_frame(AudioFrame {
                    samples: vec![0.5; 1_600],
                    duration_ms: 100,
                    captured_at: base_time + chrono::Duration::milliseconds(100),
                })
                .expect("meet audio frame");
            backend
                .stop_system_capture_session()
                .expect("stop meet system capture");

            let meetings = wakenote::meeting::list_meetings(tmp.path());
            let finished = backend.take_finished_system_meetings();

            assert_eq!(meetings.len(), 1, "model present: {model_present}");
            assert_eq!(
                meetings[0].status,
                wakenote::meeting::MeetingStatus::Recorded,
                "model present: {model_present}"
            );
            assert_eq!(finished.len(), 1, "model present: {model_present}");
            assert_eq!(
                finished[0].id, meetings[0].id,
                "model present: {model_present}"
            );
            assert_eq!(
                finished[0].status,
                wakenote::meeting::MeetingStatus::Recorded,
                "model present: {model_present}"
            );
            assert!(
                backend.take_finished_system_meetings().is_empty(),
                "model present: {model_present}"
            );
            assert!(
                pending_meeting_job_actions(&backend.settings()).is_empty(),
                "model present: {model_present}"
            );
        }
    }

    #[test]
    fn busy_meeting_worker_queues_auto_capture_and_claims_it_on_completion() {
        let mut runtime = MeetingRuntime::default();
        let job = |id: &str| MeetingJobSpec {
            id: id.into(),
            save_root: PathBuf::from("/tmp/meetings"),
            model_directory: PathBuf::from("/tmp/models"),
            model_id: "whisper-medium".into(),
            fallback_model_id: None,
            suppress_low_confidence: false,
            dictionary: DictionaryContext::default(),
        };

        let (first_outcome, first_cancel) = schedule_meeting_job(&mut runtime, job("first"), false)
            .expect("idle worker accepts first meeting");
        assert_eq!(first_outcome, MeetingJobScheduleOutcome::Started);
        assert!(first_cancel.is_some());

        let (second_outcome, second_cancel) =
            schedule_meeting_job(&mut runtime, job("second"), true)
                .expect("automatic meeting queues behind busy worker");
        assert_eq!(second_outcome, MeetingJobScheduleOutcome::Queued);
        assert!(second_cancel.is_none());
        assert_eq!(runtime.current.as_deref(), Some("first"));

        let (next_job, next_cancel) = complete_meeting_job(&mut runtime, "first")
            .expect("queued meeting is claimed when current worker finishes");
        assert_eq!(next_job.id, "second");
        assert!(!next_cancel.load(Ordering::Acquire));
        assert_eq!(runtime.current.as_deref(), Some("second"));
        assert!(runtime.cancel.is_some());

        assert!(complete_meeting_job(&mut runtime, "second").is_none());
        assert!(runtime.current.is_none());
        assert!(runtime.cancel.is_none());
    }

    #[test]
    fn cloud_meeting_models_are_ready_without_local_artifacts() {
        let tmp = tempfile::tempdir().expect("tempdir");
        for model_id in ["openrouter-qwen3-asr-flash", "openai-gpt-transcribe"] {
            let job = MeetingJobSpec {
                id: "cloud".into(),
                save_root: tmp.path().to_path_buf(),
                model_directory: tmp.path().join("models"),
                model_id: model_id.into(),
                fallback_model_id: None,
                suppress_low_confidence: true,
                dictionary: DictionaryContext::default(),
            };
            assert!(meeting_job_model_is_ready(&job));
        }
    }

    #[test]
    fn meeting_request_validation_accepts_realtime_and_artifact_backed_unloaded_models() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let backend = AppBackend::default();
        let models = backend.model_registry();
        let realtime = models
            .iter()
            .find(|model| model.id == "soniox-realtime-v5")
            .expect("realtime model");
        let mut unready = models
            .iter()
            .find(|model| model.id == "whisper-medium")
            .expect("local model")
            .clone();
        unready.status = ModelStatus::Missing;
        let request = StartMeetingTranscriptionRequest {
            language_hints: None,
            model_id: realtime.id.clone(),
            language: TranscriptionLanguage::Auto,
            streaming_enabled: true,
            speaker_separation_enabled: false,
        };

        assert_eq!(
            validate_meeting_transcription_request(realtime, tmp.path(), &request),
            Ok(MeetingTranscriptionRequest {
                language_hints: wakenote::settings::default_transcription_language_hints(),
                model_id: realtime.id.clone(),
                language: TranscriptionLanguage::Auto,
                streaming_enabled: true,
                speaker_separation_enabled: false,
            })
        );
        assert!(
            validate_meeting_transcription_request(
                &unready,
                tmp.path(),
                &StartMeetingTranscriptionRequest {
                    language_hints: None,
                    model_id: unready.id.clone(),
                    ..request.clone()
                },
            )
            .expect_err("unready local must fail")
            .contains("not currently runnable")
        );

        let mut unloaded = unready;
        unloaded.status = ModelStatus::Unloaded;
        unloaded.checksum_sha256 = None;
        std::fs::create_dir_all(tmp.path()).expect("model directory");
        std::fs::write(tmp.path().join(format!("{}.bin", unloaded.id)), b"artifact")
            .expect("model artifact");
        assert!(
            validate_meeting_transcription_request(
                &unloaded,
                tmp.path(),
                &StartMeetingTranscriptionRequest {
                    language_hints: None,
                    model_id: unloaded.id.clone(),
                    ..request
                },
            )
            .is_ok()
        );
    }

    #[test]
    fn meeting_request_validation_preserves_supported_diarization() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let backend = AppBackend::default();
        let model = backend
            .model_registry()
            .into_iter()
            .find(|model| model.id == "openai-gpt-4o-transcribe-diarize")
            .expect("diarization model");
        let request = StartMeetingTranscriptionRequest {
            language_hints: None,
            model_id: model.id.clone(),
            language: TranscriptionLanguage::Ko,
            streaming_enabled: true,
            speaker_separation_enabled: true,
        };

        assert_eq!(
            validate_meeting_transcription_request(&model, tmp.path(), &request),
            Ok(MeetingTranscriptionRequest {
                language_hints: wakenote::settings::default_transcription_language_hints(),
                model_id: model.id,
                language: TranscriptionLanguage::Ko,
                streaming_enabled: true,
                speaker_separation_enabled: true,
            })
        );
    }

    #[test]
    fn saved_meeting_job_uses_its_request_model_not_the_live_model() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let source = tmp.path().join("meeting.wav");
        std::fs::write(&source, b"fake wav").expect("source");
        let imported = wakenote::meeting::import_meeting(
            tmp.path(),
            &source,
            "soniox-realtime-v5",
            TranscriptionLanguage::Auto,
            "test",
            chrono::Local
                .with_ymd_and_hms(2026, 8, 10, 12, 0, 0)
                .unwrap(),
        )
        .expect("import");
        wakenote::meeting::start_recorded_meeting_transcription(
            tmp.path(),
            &imported.id,
            MeetingTranscriptionRequest {
                language_hints: wakenote::settings::default_transcription_language_hints(),
                model_id: "soniox-async-v5".into(),
                language: TranscriptionLanguage::Ko,
                streaming_enabled: false,
                speaker_separation_enabled: false,
            },
        )
        .expect("configure");
        let settings = AppSettings {
            save_root: tmp.path().to_string_lossy().to_string(),
            selected_model: "soniox-realtime-v5".into(),
            ..AppSettings::default()
        };

        let job = meeting_job_spec_for_saved_record(imported.id, &settings).expect("job");

        assert_eq!(job.model_id, "soniox-async-v5");
    }

    #[test]
    fn pending_meeting_without_a_job_can_be_canceled() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let source = tmp.path().join("meeting.wav");
        std::fs::write(&source, b"fake wav").expect("source");
        let id = wakenote::meeting::import_meeting(
            tmp.path(),
            &source,
            "record-model",
            TranscriptionLanguage::Auto,
            "test",
            chrono::Local
                .with_ymd_and_hms(2026, 8, 10, 12, 0, 0)
                .unwrap(),
        )
        .expect("import")
        .id;
        let mut runtime = MeetingRuntime::default();
        assert!(
            cancel_waiting_meeting(&mut runtime, tmp.path(), &id)
                .expect("a recorded meeting has nothing to cancel")
                .is_none()
        );
        wakenote::meeting::start_recorded_meeting_transcription(
            tmp.path(),
            &id,
            MeetingTranscriptionRequest {
                language_hints: wakenote::settings::default_transcription_language_hints(),
                model_id: "record-model".into(),
                language: TranscriptionLanguage::Auto,
                streaming_enabled: false,
                speaker_separation_enabled: false,
            },
        )
        .expect("mark pending");

        let canceled = cancel_waiting_meeting(&mut runtime, tmp.path(), &id)
            .expect("cancel")
            .expect("finished event");

        assert_eq!(canceled.id, id);
        assert_eq!(canceled.status, MeetingStatus::Canceled);
        assert_eq!(
            wakenote::meeting::meeting_detail(tmp.path(), &id)
                .expect("detail")
                .record
                .status,
            MeetingStatus::Canceled
        );
    }

    #[test]
    fn trash_moves_what_it_can_and_says_why_a_meeting_stays() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let source = tmp.path().join("meeting.wav");
        std::fs::write(&source, b"fake wav").expect("source");
        let import = |minute| {
            wakenote::meeting::import_meeting(
                tmp.path(),
                &source,
                "record-model",
                TranscriptionLanguage::Auto,
                "test",
                chrono::Local
                    .with_ymd_and_hms(2026, 8, 10, 12, minute, 0)
                    .unwrap(),
            )
            .expect("import")
            .id
        };
        // Both jobs were scheduled a moment ago and have not written that yet.
        let [running, queued, finished] = [import(0), import(1), import(2)];
        let job = |id: &str| MeetingJobSpec {
            id: id.to_string(),
            save_root: tmp.path().to_path_buf(),
            model_directory: PathBuf::from("/tmp/models"),
            model_id: "record-model".to_string(),
            fallback_model_id: None,
            suppress_low_confidence: false,
            dictionary: DictionaryContext::default(),
        };
        let meetings: MeetingState = Arc::new(Mutex::new(MeetingRuntime::default()));
        {
            let mut runtime = meetings.lock().expect("runtime");
            schedule_meeting_job(&mut runtime, job(&running), false).expect("start");
            schedule_meeting_job(&mut runtime, job(&queued), true).expect("queue");
        }

        let mut moved = Vec::new();
        let result = trash_meetings_with(
            &meetings,
            tmp.path(),
            vec![running.clone(), queued.clone(), finished.clone()],
            |path| {
                moved.push(path.to_path_buf());
                Ok(path.to_path_buf())
            },
        );

        assert_eq!(result.removed_ids, [finished.clone()]);
        assert_eq!(moved.len(), 1);
        assert!(moved[0].ends_with(Path::new("meetings").join(&finished)));
        let failure = |id: &str, error: &str| TrashMeetingFailure {
            id: id.to_string(),
            error: error.to_string(),
        };
        assert_eq!(
            result.failures,
            [
                failure(&running, wakenote::meeting::MEETING_RUNS),
                failure(&queued, wakenote::meeting::MEETING_WAITS),
            ]
        );
    }

    #[test]
    fn queued_meeting_keeps_its_own_capture_configuration() {
        let mut runtime = MeetingRuntime::default();
        let first = MeetingJobSpec {
            id: "first".into(),
            save_root: PathBuf::from("/tmp/first-root"),
            model_directory: PathBuf::from("/tmp/first-models"),
            model_id: "first-model".into(),
            fallback_model_id: None,
            suppress_low_confidence: false,
            dictionary: DictionaryContext::default(),
        };
        let second = MeetingJobSpec {
            id: "second".into(),
            save_root: PathBuf::from("/tmp/second-root"),
            model_directory: PathBuf::from("/tmp/second-models"),
            model_id: "second-model".into(),
            fallback_model_id: None,
            suppress_low_confidence: true,
            dictionary: DictionaryContext::default(),
        };

        schedule_meeting_job(&mut runtime, first, false).expect("start first");
        schedule_meeting_job(&mut runtime, second, true).expect("queue second");

        let (next, _) = complete_meeting_job(&mut runtime, "first").expect("promote second");
        assert_eq!(next.id, "second");
        assert_eq!(next.save_root, PathBuf::from("/tmp/second-root"));
        assert_eq!(next.model_directory, PathBuf::from("/tmp/second-models"));
        assert_eq!(next.model_id, "second-model");
        assert!(next.suppress_low_confidence);
    }

    #[test]
    fn automatic_meeting_queue_is_fifo_deduplicated_and_ignores_stale_completion() {
        let mut runtime = MeetingRuntime::default();
        let job = |id: &str| MeetingJobSpec {
            id: id.into(),
            save_root: PathBuf::from("/tmp/meetings"),
            model_directory: PathBuf::from("/tmp/models"),
            model_id: "whisper-medium".into(),
            fallback_model_id: None,
            suppress_low_confidence: false,
            dictionary: DictionaryContext::default(),
        };

        schedule_meeting_job(&mut runtime, job("first"), false).expect("start first");
        schedule_meeting_job(&mut runtime, job("second"), true).expect("queue second");
        schedule_meeting_job(&mut runtime, job("third"), true).expect("queue third");
        let (duplicate, cancel) =
            schedule_meeting_job(&mut runtime, job("second"), true).expect("deduplicate second");
        assert_eq!(duplicate, MeetingJobScheduleOutcome::AlreadyScheduled);
        assert!(cancel.is_none());
        assert_eq!(runtime.queued.len(), 2);

        assert!(complete_meeting_job(&mut runtime, "stale").is_none());
        assert_eq!(runtime.current.as_deref(), Some("first"));

        let (second, _) = complete_meeting_job(&mut runtime, "first").expect("promote second");
        assert_eq!(second.id, "second");
        let (third, _) = complete_meeting_job(&mut runtime, "second").expect("promote third");
        assert_eq!(third.id, "third");
    }

    #[test]
    fn startup_recovery_queues_pending_meetings_oldest_first_using_record_model() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let model_dir = tmp.path().join("models");
        std::fs::create_dir_all(&model_dir).expect("model dir");
        std::fs::write(model_dir.join("record-model.bin"), b"fake model").expect("model file");
        let source = tmp.path().join("capture.wav");
        std::fs::write(&source, b"fake wav").expect("source");

        let older = wakenote::meeting::import_meeting(
            tmp.path(),
            &source,
            "record-model",
            wakenote::settings::TranscriptionLanguage::Ko,
            "test",
            chrono::Local
                .with_ymd_and_hms(2026, 7, 21, 10, 0, 0)
                .unwrap(),
        )
        .expect("older meeting");
        let newer = wakenote::meeting::import_meeting(
            tmp.path(),
            &source,
            "record-model",
            wakenote::settings::TranscriptionLanguage::Ko,
            "test",
            chrono::Local
                .with_ymd_and_hms(2026, 7, 21, 11, 0, 0)
                .unwrap(),
        )
        .expect("newer meeting");
        for id in [&older.id, &newer.id] {
            wakenote::meeting::start_recorded_meeting_transcription(
                tmp.path(),
                id,
                MeetingTranscriptionRequest {
                    language_hints: wakenote::settings::default_transcription_language_hints(),
                    model_id: "record-model".into(),
                    language: wakenote::settings::TranscriptionLanguage::Ko,
                    streaming_enabled: false,
                    speaker_separation_enabled: false,
                },
            )
            .expect("queue imported meeting");
        }
        let settings = AppSettings {
            save_root: tmp.path().to_string_lossy().to_string(),
            model_directory: model_dir.to_string_lossy().to_string(),
            selected_model: "different-selected-model".into(),
            transcription_enabled: true,
            transcription_options: wakenote::settings::TranscriptionOptions {
                fallback_model_id: None,
                ..Default::default()
            },
            ..AppSettings::default()
        };

        assert_eq!(
            pending_meeting_job_actions(&settings),
            vec![
                FinishedSystemMeetingJobAction::Start(MeetingJobSpec {
                    id: older.id,
                    save_root: tmp.path().to_path_buf(),
                    model_directory: model_dir.clone(),
                    model_id: "record-model".into(),
                    fallback_model_id: None,
                    suppress_low_confidence: settings.suppress_low_confidence_transcripts,
                    dictionary: DictionaryContext::default(),
                }),
                FinishedSystemMeetingJobAction::Start(MeetingJobSpec {
                    id: newer.id,
                    save_root: tmp.path().to_path_buf(),
                    model_directory: model_dir,
                    model_id: "record-model".into(),
                    fallback_model_id: None,
                    suppress_low_confidence: settings.suppress_low_confidence_transcripts,
                    dictionary: DictionaryContext::default(),
                }),
            ]
        );
    }

    #[test]
    fn delayed_startup_scan_ignores_pending_meetings_created_after_launch_cutoff() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let model_dir = tmp.path().join("models");
        std::fs::create_dir_all(&model_dir).expect("model dir");
        std::fs::write(model_dir.join("record-model.bin"), b"fake model").expect("model file");
        let source = tmp.path().join("capture.wav");
        std::fs::write(&source, b"fake wav").expect("source");

        let before_launch = wakenote::meeting::import_meeting(
            tmp.path(),
            &source,
            "record-model",
            wakenote::settings::TranscriptionLanguage::Ko,
            "test",
            chrono::Local
                .with_ymd_and_hms(2026, 7, 21, 10, 0, 0)
                .unwrap(),
        )
        .expect("meeting before launch");
        wakenote::meeting::import_meeting(
            tmp.path(),
            &source,
            "record-model",
            wakenote::settings::TranscriptionLanguage::Ko,
            "test",
            chrono::Local
                .with_ymd_and_hms(2026, 7, 21, 11, 0, 0)
                .unwrap(),
        )
        .and_then(|record| {
            wakenote::meeting::start_recorded_meeting_transcription(
                tmp.path(),
                &record.id,
                MeetingTranscriptionRequest {
                    language_hints: wakenote::settings::default_transcription_language_hints(),
                    model_id: "record-model".into(),
                    language: wakenote::settings::TranscriptionLanguage::Ko,
                    streaming_enabled: false,
                    speaker_separation_enabled: false,
                },
            )
        })
        .expect("meeting after launch");
        wakenote::meeting::start_recorded_meeting_transcription(
            tmp.path(),
            &before_launch.id,
            MeetingTranscriptionRequest {
                language_hints: wakenote::settings::default_transcription_language_hints(),
                model_id: "record-model".into(),
                language: wakenote::settings::TranscriptionLanguage::Ko,
                streaming_enabled: false,
                speaker_separation_enabled: false,
            },
        )
        .expect("queue meeting before launch");
        let settings = AppSettings {
            save_root: tmp.path().to_string_lossy().to_string(),
            model_directory: model_dir.to_string_lossy().to_string(),
            transcription_enabled: true,
            ..AppSettings::default()
        };

        let actions = pending_meeting_job_actions_before(
            &settings,
            chrono::Utc.with_ymd_and_hms(2026, 7, 21, 1, 30, 0).unwrap(),
        );

        assert_eq!(actions.len(), 1);
        assert!(matches!(
            &actions[0],
            FinishedSystemMeetingJobAction::Start(job) if job.id == before_launch.id
        ));
    }

    #[test]
    fn startup_meeting_recovery_does_not_block_the_launch_thread() {
        let (scan_started_tx, scan_started_rx) = mpsc::channel();
        let (release_scan_tx, release_scan_rx) = mpsc::channel();
        let (caller_returned_tx, caller_returned_rx) = mpsc::channel();
        let (actions_applied_tx, actions_applied_rx) = mpsc::channel();

        let caller = thread::spawn(move || {
            let worker = spawn_startup_meeting_recovery_worker(
                move || {
                    scan_started_tx.send(()).expect("announce blocked scan");
                    release_scan_rx.recv().expect("release blocked scan");
                    vec!["pending-meeting"]
                },
                move |actions| {
                    actions_applied_tx
                        .send(actions)
                        .expect("publish recovered actions");
                },
            );
            caller_returned_tx
                .send(worker)
                .expect("announce caller return");
        });

        scan_started_rx
            .recv_timeout(Duration::from_secs(1))
            .expect("recovery scan started");
        let returned = caller_returned_rx.recv_timeout(Duration::from_millis(100));
        release_scan_tx.send(()).expect("release recovery scan");

        let worker = returned.expect("launch caller returned while scan remained blocked");
        assert_eq!(
            actions_applied_rx
                .recv_timeout(Duration::from_secs(1))
                .expect("recovered actions applied"),
            vec!["pending-meeting"]
        );
        worker.join().expect("recovery worker completed");
        caller.join().expect("caller completed");
    }

    fn scanned_device(id: &str) -> MicrophoneDevice {
        MicrophoneDevice {
            id: id.to_string(),
            label: id.to_string(),
            core_audio_uid: None,
            available: true,
            fallback: false,
        }
    }

    #[test]
    fn microphone_scans_run_one_at_a_time_and_reuse_recent_results() {
        let start = Instant::now();
        let mut scans = MicrophoneScans::new();

        assert_eq!(scans.step(start), MicrophoneScanStep::Start(1));
        assert_eq!(
            scans.step(start + Duration::from_millis(100)),
            MicrophoneScanStep::Wait
        );
        scans.finish(
            1,
            vec![scanned_device("usb")],
            start + Duration::from_millis(200),
        );
        assert_eq!(scans.running, None);
        assert_eq!(
            scans.step(start + Duration::from_millis(300)),
            MicrophoneScanStep::Reuse(vec![scanned_device("usb")])
        );
        assert_eq!(
            scans.step(start + Duration::from_millis(200) + MICROPHONE_SCAN_REUSE),
            MicrophoneScanStep::Start(2)
        );
    }

    #[test]
    fn a_stalled_microphone_scan_is_replaced_and_its_late_result_kept() {
        let start = Instant::now();
        let mut scans = MicrophoneScans::new();

        assert_eq!(scans.step(start), MicrophoneScanStep::Start(1));
        assert_eq!(
            scans.step(start + MICROPHONE_SCAN_STALL),
            MicrophoneScanStep::Start(2)
        );
        let late = start + MICROPHONE_SCAN_STALL + Duration::from_millis(50);
        scans.finish(1, vec![scanned_device("late")], late);
        assert!(scans.running.is_some_and(|(id, _)| id == 2));
        assert_eq!(
            scans.latest.as_ref().map(|(_, devices)| devices.clone()),
            Some(vec![scanned_device("late")])
        );
    }

    #[test]
    #[ignore = "reads real macOS Core Audio devices"]
    fn concurrent_microphone_polls_share_core_audio_scans() {
        const CALLERS: usize = 32;
        const POLLS: usize = 10;
        let started = Instant::now();
        let scans_before = MICROPHONE_SCANS.scans.lock().expect("scans").next_id;
        let callers = (0..CALLERS)
            .map(|_| {
                thread::spawn(|| {
                    (0..POLLS)
                        .filter(|_| {
                            scanned_microphones().is_some_and(|devices| !devices.is_empty())
                        })
                        .count()
                })
            })
            .collect::<Vec<_>>();
        let answered: usize = callers
            .into_iter()
            .map(|caller| caller.join().expect("caller"))
            .sum();
        let scans = MICROPHONE_SCANS.scans.lock().expect("scans").next_id - scans_before;
        let reuse_windows = started.elapsed().as_millis() / MICROPHONE_SCAN_REUSE.as_millis() + 1;

        assert_eq!(answered, CALLERS * POLLS);
        assert!(
            u128::from(scans) <= reuse_windows,
            "{scans} Core Audio scans for {} polls in {} reuse windows",
            CALLERS * POLLS,
            reuse_windows
        );
    }

    #[test]
    fn scanned_microphones_mark_system_default_as_fallback_per_settings() {
        let mut settings = AppSettings::default();
        let devices = vec![scanned_device("default"), scanned_device("usb")];

        let flagged = with_fallback_flags(&settings, devices.clone());
        assert!(flagged.iter().all(|device| !device.fallback));

        settings.selected_microphone = "usb".to_string();
        let flagged = with_fallback_flags(&settings, devices);
        assert!(flagged[0].fallback);
        assert!(!flagged[1].fallback);
    }

    #[test]
    fn tray_level_title_shows_and_hides_at_once_but_throttles_level_changes() {
        let start = Instant::now();
        let mut level = TrayLevelTitle::default();

        assert!(!level.advance(None, start));
        assert!(level.advance(Some("-42 dB".into()), start));
        assert!(!level.advance(Some("-42 dB".into()), start));
        assert!(!level.advance(Some("-41 dB".into()), start + Duration::from_millis(100)));
        assert_eq!(level.desired.as_deref(), Some("-42 dB"));
        assert!(level.advance(Some("-40 dB".into()), start + TRAY_LEVEL_TITLE_INTERVAL));
        assert!(level.advance(None, start + TRAY_LEVEL_TITLE_INTERVAL));
        assert_eq!(level.desired, None);
        assert!(level.advance(Some("-39 dB".into()), start + TRAY_LEVEL_TITLE_INTERVAL));
    }

    #[test]
    fn dictation_cues_use_selected_bundled_resources_and_volume() {
        assert_eq!(
            dictation_cue_resource_name(DictationCue::Start, DictationCueSound::Original),
            "dictation-start.wav"
        );
        assert_eq!(
            dictation_cue_resource_name(DictationCue::Stop, DictationCueSound::Original),
            "dictation-stop.wav"
        );
        assert_eq!(
            dictation_cue_resource_name(DictationCue::End, DictationCueSound::Original),
            "dictation-stop.wav"
        );
        assert_eq!(
            dictation_cue_resource_name(DictationCue::Start, DictationCueSound::Alternative),
            "dict-start-0.mp3"
        );
        assert_eq!(
            dictation_cue_resource_name(DictationCue::Stop, DictationCueSound::Alternative),
            "dict-start-0.mp3"
        );
        assert_eq!(
            dictation_cue_resource_name(DictationCue::End, DictationCueSound::Alternative),
            "dict-end-0.mp3"
        );
        assert_eq!(dictation_cue_volume_arg(DictationCueVolume::Muted), None);
        assert_eq!(
            dictation_cue_volume_arg(DictationCueVolume::Small),
            Some("0.55")
        );
        assert_eq!(
            dictation_cue_volume_arg(DictationCueVolume::Medium),
            Some("1.0")
        );
        assert_eq!(
            dictation_cue_volume_arg(DictationCueVolume::Large),
            Some("1.45")
        );

        let settings = AppSettings {
            dictation_end_sound: DictationCueSound::Alternative,
            ..Default::default()
        };
        assert_eq!(
            dictation_cue_sound(DictationCue::End, &settings),
            DictationCueSound::Alternative
        );
    }

    #[test]
    fn dictation_cue_task_returns_before_audio_playback_finishes() {
        let (task_started_tx, task_started_rx) = mpsc::channel();
        let (release_task_tx, release_task_rx) = mpsc::channel();
        let (caller_returned_tx, caller_returned_rx) = mpsc::channel();

        let caller = thread::spawn(move || {
            spawn_dictation_cue_task(move || {
                task_started_tx.send(()).expect("announce cue start");
                release_task_rx.recv().expect("release cue task");
            })
            .expect("cue task starts");
            caller_returned_tx.send(()).expect("announce caller return");
        });

        task_started_rx
            .recv_timeout(Duration::from_secs(1))
            .expect("cue task started");
        let returned_before_playback_finished =
            caller_returned_rx.recv_timeout(Duration::from_millis(100));
        release_task_tx.send(()).expect("release cue task");
        caller.join().expect("cue caller completed");

        assert!(
            returned_before_playback_finished.is_ok(),
            "shortcut worker must not wait for cue playback"
        );
    }

    #[test]
    fn captions_leave_the_overlay_window_alone_while_the_bubble_needs_it() {
        use DictationStage::{Idle, Recording, Transcribing};
        use OverlayCaptionSource::{Dictation, LiveTranscription};
        // (stage, caption source, caption visible, bubble shown) -> allowed
        for (stage, source, visible, bubble, allowed) in [
            (Transcribing, Dictation, true, true, true),
            // Hiding Dictation's text must not take the bubble with it.
            (Transcribing, Dictation, false, true, false),
            (Transcribing, LiveTranscription, true, true, false),
            (Recording, Dictation, true, true, false),
            (Idle, LiveTranscription, true, false, true),
            (Idle, LiveTranscription, false, false, true),
            // "Mode failed" stays up after Dictation is already idle.
            (Idle, Dictation, false, true, false),
            (Idle, LiveTranscription, true, true, false),
        ] {
            assert_eq!(
                caption_may_change_overlay_window(stage, source, visible, bubble),
                allowed,
                "{stage:?} {source:?} visible={visible} bubble={bubble}"
            );
        }
    }

    #[test]
    fn unchanged_tray_presentation_is_not_dispatched_again() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let backend = AppBackend::load_from_dir(tmp.path()).expect("backend");
        let settings = backend.settings();
        let status = backend.app_status();
        let mut cache = None;

        assert!(
            next_tray_presentation_update(&mut cache, &settings, &status, DictationStage::Idle,)
                .is_some()
        );
        assert!(
            next_tray_presentation_update(&mut cache, &settings, &status, DictationStage::Idle,)
                .is_none()
        );
        assert!(
            next_tray_presentation_update(
                &mut cache,
                &settings,
                &status,
                DictationStage::Recording,
            )
            .is_some()
        );
    }

    #[test]
    fn colored_level_option_reapplies_the_tray_presentation() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let backend = AppBackend::load_from_dir(tmp.path()).expect("backend");
        let mut settings = backend.settings();
        settings.show_menu_bar_level = true;
        let mut status = backend.app_status();
        status.live_input_active = true;
        let mut cache = None;

        assert!(
            next_tray_presentation_update(&mut cache, &settings, &status, DictationStage::Idle)
                .is_some()
        );
        settings.menu_bar_level_colored = true;
        assert!(
            next_tray_presentation_update(&mut cache, &settings, &status, DictationStage::Idle)
                .is_some(),
            "turning the option on must hide the dot"
        );
        status.live_input_active = false;
        assert!(
            next_tray_presentation_update(&mut cache, &settings, &status, DictationStage::Idle)
                .is_some(),
            "losing the level must bring the dot back"
        );
    }

    #[test]
    fn tray_left_click_menu_flag_follows_click_action_setting() {
        let mut settings = AppSettings::default();
        assert!(tray_show_menu_on_left_click(&settings));

        settings.tray_left_click_action = wakenote::settings::TrayClickAction::TogglePause;
        assert!(!tray_show_menu_on_left_click(&settings));
    }

    #[test]
    fn main_window_size_restore_table() {
        let min_width = MAIN_WINDOW_MIN_WIDTH as u32;
        let min_height = MAIN_WINDOW_MIN_HEIGHT as u32;

        for (width, height, expected) in [
            (0, 0, true),
            (100, min_height, true),
            (min_width, 100, true),
            (min_width, min_height, false),
        ] {
            assert_eq!(
                main_window_needs_size_restore(width, height),
                expected,
                "{width}x{height}"
            );
        }
    }

    #[test]
    fn dock_icon_runtime_mode_follows_setting() {
        let mut settings = AppSettings::default();
        assert_eq!(
            dock_icon_runtime_mode(&settings),
            DockIconRuntimeMode::Visible
        );

        settings.show_dock_icon = false;
        assert_eq!(
            dock_icon_runtime_mode(&settings),
            DockIconRuntimeMode::Hidden
        );
    }

    #[test]
    fn window_opens_on_launch_for_the_tour_or_without_a_menu_bar_icon() {
        let mut settings = AppSettings::default();
        assert!(settings_window_should_open_on_launch(&settings));

        settings.permission_onboarding_seen = true;
        assert!(!settings_window_should_open_on_launch(&settings));

        settings.show_tray_icon = false;
        assert!(settings_window_should_open_on_launch(&settings));
    }

    #[test]
    fn app_menu_action_maps_menu_ids() {
        for (menu_id, expected) in [
            (
                CLOSE_SETTINGS_WINDOW_MENU_ID,
                AppMenuAction::HideSettingsWindow,
            ),
            ("quit", AppMenuAction::IntentionalQuit),
            (
                ZOOM_IN_MENU_ID,
                AppMenuAction::Zoom(InterfaceZoomStep::Larger),
            ),
            ("open-window", AppMenuAction::Noop),
        ] {
            assert_eq!(app_menu_action(menu_id), expected, "{menu_id}");
        }
    }

    #[test]
    fn text_size_never_outgrows_the_window() {
        for (width, widest) in [(300.0, 100), (760.0, 223), (1040.0, 300), (1600.0, 300)] {
            assert_eq!(widest_interface_zoom(width), widest, "{width}");
        }
    }

    #[test]
    fn exit_request_decision_table() {
        for (label, code, show_tray_icon, runtime_active, intentional_quit, expected) in [
            (
                "unexpected exit from tray app",
                None,
                true,
                true,
                false,
                ExitRequestDecision::Prevent,
            ),
            (
                "explicit exit code",
                Some(0),
                true,
                true,
                false,
                ExitRequestDecision::Allow,
            ),
            (
                "intentional quit",
                None,
                true,
                true,
                true,
                ExitRequestDecision::Allow,
            ),
            (
                "tray icon disabled",
                None,
                false,
                true,
                false,
                ExitRequestDecision::Allow,
            ),
            (
                "runtime idle",
                None,
                true,
                false,
                false,
                ExitRequestDecision::Allow,
            ),
        ] {
            assert_eq!(
                exit_request_decision(code, show_tray_icon, runtime_active, intentional_quit),
                expected,
                "{label}"
            );
        }
    }

    #[test]
    fn reopen_request_always_shows_settings_window() {
        let mut settings = AppSettings::default();
        assert_eq!(
            settings_window_request_for_reopen(Some(&settings)),
            SettingsWindowRequest::Show {
                show_dock_icon: true
            }
        );

        settings.show_dock_icon = false;
        assert_eq!(
            settings_window_request_for_reopen(Some(&settings)),
            SettingsWindowRequest::Show {
                show_dock_icon: false
            }
        );
        assert_eq!(
            settings_window_request_for_reopen(None),
            SettingsWindowRequest::Show {
                show_dock_icon: true
            }
        );
    }

    #[test]
    fn launch_auto_start_uses_retry_delays_only_when_enabled() {
        let settings = AppSettings {
            permission_onboarding_seen: true,
            ..AppSettings::default()
        };

        assert_eq!(
            launch_auto_start_retry_delay_secs(&settings),
            &[2, 5, 10, 20, 30, 60]
        );

        assert!(
            launch_auto_start_retry_delay_secs(&AppSettings {
                start_live_input_on_launch: false,
                permission_onboarding_seen: true,
                ..AppSettings::default()
            })
            .is_empty()
        );
        assert!(
            launch_auto_start_retry_delay_secs(&AppSettings {
                recording_enabled: false,
                permission_onboarding_seen: true,
                ..AppSettings::default()
            })
            .is_empty()
        );
        assert!(
            launch_auto_start_retry_delay_secs(&AppSettings {
                pause_all: true,
                permission_onboarding_seen: true,
                ..AppSettings::default()
            })
            .is_empty()
        );
    }

    #[test]
    fn live_capture_permission_allows_only_a_granted_microphone() {
        assert_eq!(
            live_capture_permission_result(PermissionGrantStatus::Granted),
            Ok(())
        );

        for status in [
            PermissionGrantStatus::Unknown,
            PermissionGrantStatus::NotDetermined,
            PermissionGrantStatus::Denied,
            PermissionGrantStatus::Restricted,
            PermissionGrantStatus::Unsupported,
        ] {
            let error = live_capture_permission_result(status).expect_err("unavailable");
            assert_eq!(error, LiveCaptureStartError::MicrophonePermission(status));
            assert!(!launch_auto_start_should_retry(&error));
            assert!(error.to_string().contains("WakeNote Settings > Audio"));
        }
        assert!(launch_auto_start_should_retry(
            &LiveCaptureStartError::Runtime("device warming up".to_string())
        ));
    }

    #[test]
    fn recent_transcript_limit_defaults_and_clamps_for_runtime_command() {
        assert_eq!(
            normalize_recent_transcript_limit(None),
            DEFAULT_RECENT_TRANSCRIPT_LIMIT
        );
        assert_eq!(normalize_recent_transcript_limit(Some(0)), 0);
        assert_eq!(normalize_recent_transcript_limit(Some(12)), 12);
        assert_eq!(
            normalize_recent_transcript_limit(Some(MAX_RECENT_TRANSCRIPT_LIMIT + 1)),
            MAX_RECENT_TRANSCRIPT_LIMIT
        );
    }

    #[test]
    fn fallback_microphones_flags_default_only_for_pinned_selection() {
        for (selected_microphone, expected_fallback) in
            [("default", false), ("input-0-external", true)]
        {
            let devices = fallback_microphones(&AppSettings {
                selected_microphone: selected_microphone.to_string(),
                ..AppSettings::default()
            });

            assert_eq!(devices.len(), 1, "{selected_microphone}");
            assert_eq!(devices[0].id, "default", "{selected_microphone}");
            assert_eq!(
                devices[0].fallback, expected_fallback,
                "{selected_microphone}"
            );
        }
    }

    #[test]
    fn fallback_microphones_preserves_configured_capture_devices() {
        let settings = AppSettings {
            selected_microphone: "input-primary".to_string(),
            selected_microphone_label: "Studio Mic".to_string(),
            capture_microphones: vec![
                wakenote::settings::CaptureMicrophoneEntry {
                    id: "input-primary".to_string(),
                    label: "Studio Mic".to_string(),
                    core_audio_uid: None,
                },
                wakenote::settings::CaptureMicrophoneEntry {
                    id: "input-secondary".to_string(),
                    label: "Desk Mic".to_string(),
                    core_audio_uid: None,
                },
            ],
            ..AppSettings::default()
        };

        let devices = fallback_microphones(&settings);

        assert_eq!(devices.len(), 3);
        assert_eq!(devices[0].id, "default");
        assert_eq!(devices[1].id, "input-primary");
        assert_eq!(devices[1].label, "Studio Mic");
        assert!(!devices[1].available);
        assert_eq!(devices[2].id, "input-secondary");
        assert_eq!(devices[2].label, "Desk Mic");
        assert!(!devices[2].available);
    }

    #[test]
    fn stable_microphones_hide_a_stale_duplicate_when_one_same_name_device_is_active() {
        let settings = AppSettings {
            capture_microphones: vec![wakenote::settings::CaptureMicrophoneEntry {
                id: "input-4-boya-cm40".to_string(),
                label: "BOYA CM40".to_string(),
                core_audio_uid: Some("uid-stale".to_string()),
            }],
            ..AppSettings::default()
        };
        let devices = stable_microphone_options(
            &settings,
            vec![MicrophoneDevice {
                id: "input-2-boya-cm40".to_string(),
                label: "BOYA CM40".to_string(),
                core_audio_uid: Some("uid-active".to_string()),
                available: true,
                fallback: false,
            }],
        );

        assert_eq!(devices.len(), 1);
        assert_eq!(devices[0].id, "input-2-boya-cm40");
        assert!(devices[0].available);
    }

    #[test]
    fn stable_microphones_keep_a_stale_entry_when_same_name_rebinding_is_ambiguous() {
        let settings = AppSettings {
            capture_microphones: vec![wakenote::settings::CaptureMicrophoneEntry {
                id: "input-4-boya-cm40".to_string(),
                label: "BOYA CM40".to_string(),
                core_audio_uid: Some("uid-stale".to_string()),
            }],
            ..AppSettings::default()
        };
        let devices = stable_microphone_options(
            &settings,
            vec![
                MicrophoneDevice {
                    id: "input-1-boya-cm40".to_string(),
                    label: "BOYA CM40".to_string(),
                    core_audio_uid: Some("uid-a".to_string()),
                    available: true,
                    fallback: false,
                },
                MicrophoneDevice {
                    id: "input-2-boya-cm40".to_string(),
                    label: "BOYA CM40".to_string(),
                    core_audio_uid: Some("uid-b".to_string()),
                    available: true,
                    fallback: false,
                },
            ],
        );

        assert_eq!(devices.len(), 3);
        assert_eq!(devices[2].id, "input-4-boya-cm40");
        assert!(!devices[2].available);
    }
}
